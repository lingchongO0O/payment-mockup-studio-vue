import { toBlob, getFontEmbedCSS } from "html-to-image";
import { budgets } from "../../types/design";

/**
 * PNG 导出底层工具：尺寸预算检查、文件下载、PNG 文件头校验、DOM → PNG 编码。
 * 这里不感知业务，V1/V2 共用。
 */

/** 校验倍率与输出像素是否在预算内，返回最终像素尺寸（CSS 尺寸 × 倍率）。 */
export function checkExportSize(width: number, height: number, scale: number) {
  if (![1, 2, 3].includes(scale)) throw new Error("导出倍率仅支持 1x、2x、3x");
  if (
    ![width, height].every((value) => Number.isSafeInteger(value) && value > 0)
  )
    throw new Error("导出尺寸无效");
  if (
    Math.max(width, height) * scale > budgets.edge ||
    width * height * scale * scale > budgets.pixels
  )
    throw new Error(
      `当前导出超过资源预算（边长 ${budgets.edge} / ${budgets.pixels.toLocaleString()} 像素），请降低倍率或减少长图内容`,
    );
  return { width: width * scale, height: height * scale };
}
/** 触发浏览器下载；文件名中的非法字符会被替换为下划线。 */
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
/**
 * 校验生成结果确实是 PNG 且尺寸符合预期：
 * 检查 8 字节 PNG 签名、IHDR 块长度/类型以及宽高字段，避免下载到损坏或被截断的文件。
 */
export async function validatePNG(
  blob: Blob | null,
  width: number,
  height: number,
): Promise<void> {
  if (!blob || blob.size < 33 || blob.type !== "image/png")
    throw new Error("PNG 生成失败，未生成有效文件");
  const header = new DataView(await blob.slice(0, 24).arrayBuffer());
  if (
    header.getUint32(0) !== 0x89504e47 ||
    header.getUint32(4) !== 0x0d0a1a0a ||
    header.getUint32(8) !== 13 ||
    header.getUint32(12) !== 0x49484452 ||
    header.getUint32(16) !== width ||
    header.getUint32(20) !== height
  )
    throw new Error("PNG 文件无效或尺寸不匹配，已停止下载");
}
/** 把已渲染好的 DOM 节点内嵌字体并以指定倍率编码为 PNG，最后做文件头校验。 */
export async function encodePNG(
  node: HTMLElement,
  width: number,
  height: number,
  scale: number,
): Promise<Blob> {
  const output = checkExportSize(width, height, scale);
  const fontEmbedCSS = await getFontEmbedCSS(node);
  const blob = await toBlob(node, {
    pixelRatio: scale,
    width,
    height,
    skipAutoScale: true,
    fontEmbedCSS,
    cacheBust: false,
  });
  await validatePNG(blob, output.width, output.height);
  return blob!;
}
