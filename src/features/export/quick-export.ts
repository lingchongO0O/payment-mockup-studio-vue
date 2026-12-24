import { createApp, nextTick } from "vue";
import QuickSceneRenderer from "../quick-editor/QuickSceneRenderer.vue";
import { type DesignDocument, type Item } from "../../types/design";
import { decodeImage } from "../../services/assets";
import { builtinAssets } from "../../services/builtin-assets";
import { browserMeasure } from "../editor/layout";
import {
  validateQuickDraft,
  type QuickDraft,
  type AssetRef,
} from "../quick-editor/model";
import { compileQuickScene } from "../quick-editor/scene";
import { checkExportSize, encodePNG } from "./png";

/**
 * V2 导出流程：导出不使用右侧预览 DOM，而是基于草稿快照重新预检资源并离屏渲染，
 * 以保证导出内容与当前快照完全一致（包含尚未保存的输入和待落盘图片）。
 */
export interface ResourceDiagnostic {
  name: string;
  reason: string;
  impact: string;
}

/**
 * 只收集“当前快照里实际会显示出来”的素材 ID 做预检：
 * 隐藏节点、隐藏条目、与当前账单场景不匹配的条目、单图模式中只取第一张，
 * 避免为不可见资源做无谓加载或报错。
 */
export function visibleSceneAssets(scene: DesignDocument): string[] {
  const ids = new Set<string>();
  for (const node of scene.components.filter((node) => node.visible)) {
    const p = node.props;
    for (const key of ["assetId", "currencyAssetId"])
      if (typeof p[key] === "string" && p[key]) ids.add(p[key]);
    let items = ((p.items ?? p.icons ?? []) as Item[]).filter(
      (item) =>
        item.visible &&
        (!item.scenarios ||
          item.scenarios.includes(p.scenario as "payment" | "recharge")),
    );
    if (
      p.displayMode === "single-image" ||
      p.presentation === "wechat-services"
    )
      items = items.slice(0, 1);
    for (const item of items) if (item.assetId) ids.add(item.assetId);
  }
  return [...ids];
}
// 全局导出互斥：同一时刻只允许一个导出任务。
let exporting = false;
/**
 * 导出 PNG 主流程（详见函数内注释）：
 * 校验快照 → 字体预检 → 图片预检 → 必要时降级确认 → 重测布局 → 预算检查 →
 * 离屏渲染 → 等待图片解码 → 编码 PNG → 清理。
 * 返回 null 表示用户取消了降级导出。
 */
export async function exportQuickPNG(input: {
  snapshot: QuickDraft;
  scale: 1 | 2 | 3;
  loadAsset: (ref: AssetRef) => Promise<Blob>;
  confirmDegradation: (diagnostics: ResourceDiagnostic[]) => Promise<boolean>;
  onStatus: (status: string) => void;
}): Promise<Blob | null> {
  if (exporting) throw new Error("已有导出任务正在执行");
  exporting = true;
  const urls: string[] = [],
    host = document.createElement("div");
  let root: ReturnType<typeof createApp> | undefined;
  try {
    const snapshot = validateQuickDraft(structuredClone(input.snapshot));
    const diagnostics: ResourceDiagnostic[] = [],
      assets: Record<string, string> = {},
      fallbackFonts = new Set<string>();
    input.onStatus("准备字体和图片");
    // 先编译一次场景，得到实际可见节点及其字体/素材。
    let scene = compileQuickScene(snapshot, browserMeasure());
    // 用草稿里出现的字符做字体加载样本，尽量让字体验证贴近真实内容。
    const sample = [...new Set([...JSON.stringify(snapshot.content)])].join("");
    const families = new Set(
      scene.document.components
        .filter((node) => node.visible)
        .map((node) => node.props.fontFamily),
    );
    families.add("PingFang");
    for (const family of families) {
      try {
        const faces = await document.fonts.load(`42px "${family}"`, sample);
        if (family !== "Microsoft YaHei" && !faces.length)
          throw new Error("字体未注册或不可用");
      } catch (error) {
        fallbackFonts.add(family);
        diagnostics.push({
          name: family,
          reason: String(error),
          impact: "使用 Microsoft YaHei / sans-serif，重新计算换行",
        });
      }
    }
    // 预检并加载场景中可见的图片，成功则创建 object URL 供离屏渲染使用。
    for (const id of visibleSceneAssets(scene.document)) {
      try {
        const ref =
          Object.values(snapshot.content.assets).find((ref) => ref.id === id) ??
          (builtinAssets[id] ? { source: "builtin" as const, id } : undefined);
        if (!ref) throw new Error("素材引用缺失");
        const blob = await input.loadAsset(ref);
        await decodeImage(blob);
        const url = URL.createObjectURL(blob);
        urls.push(url);
        assets[id] = url;
      } catch (error) {
        diagnostics.push({
          name: builtinAssets[id]?.name ?? id,
          reason: String(error),
          impact: "跳过图片，保留原占位尺寸",
        });
      }
    }
    // 字体或图片缺失时必须让用户明确选择“降级继续”或“取消”，不能静默导出。
    if (diagnostics.length) {
      input.onStatus("等待资源降级确认");
      if (!(await input.confirmDegradation(diagnostics))) {
        input.onStatus("已取消导出");
        return null;
      }
    }
    input.onStatus("计算布局");
    // 带降级字体重新编译布局：字体变化会影响换行与实际高度。
    scene = compileQuickScene(snapshot, browserMeasure(), fallbackFonts);
    if (scene.diagnostics.length)
      throw new Error(
        scene.diagnostics.map((diagnostic) => diagnostic.message).join("；"),
      );
    checkExportSize(scene.width, scene.height, input.scale);
    // 把离屏渲染容器挂在屏幕外，避免影响用户看到预览。
    host.className = "export-host";
    host.style.cssText =
      "position:fixed;left:-100000px;top:0;pointer-events:none;";
    document.body.append(host);
    // Vue 版：挂载离屏根组件并等待下一次 DOM 更新后再读取真实节点。
    root = createApp(QuickSceneRenderer, { scene, assets });
    root.mount(host);
    await nextTick();
    const node = host.firstElementChild as HTMLElement;
    // 等待所有 <img> 解码完成，防止导出缺图。
    await Promise.all(
      [...node.querySelectorAll("img")].map((image) => image.decode()),
    );
    input.onStatus("生成 PNG");
    const blob = await encodePNG(node, scene.width, scene.height, input.scale);
    input.onStatus("导出完成");
    return blob;
  } catch (error) {
    input.onStatus("导出失败");
    throw error;
  } finally {
    // 无论成功失败都要卸载离屏 DOM、释放 object URL 并解除导出互斥。
    root?.unmount();
    host.remove();
    urls.forEach((url) => URL.revokeObjectURL(url));
    exporting = false;
  }
}
