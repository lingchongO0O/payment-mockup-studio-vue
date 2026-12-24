import manifest from "../templates/asset-manifest.json";
import type { Asset } from "../types/design";

/**
 * 内置素材（模板自带的背景图、图标、头像等）的清单与加载工具。
 * 所有内置图片都必须在 asset-manifest.json 中登记，未登记的路径会直接报错。
 */
export const builtinAssets = manifest as Record<
  string,
  {
    id: string;
    path: string;
    name: string;
    mime: string;
    width: number;
    height: number;
    bytes: number;
    sha256: string;
  }
>;
// 生成“素材 ID → 实际 URL”的映射，URL 前缀遵循 Vite 的 base 配置。
export const builtinURLs = Object.fromEntries(
  Object.values(builtinAssets).map((a) => [
    a.id,
    `${import.meta.env.BASE_URL}${a.path}`,
  ]),
);
/** 通过相对路径（如 "icons/favicon.png"）反查素材 ID；未登记视为错误。 */
export function builtinId(path: string): string {
  const a = Object.values(builtinAssets).find(
    (a) => a.path === `assets/${path}`,
  );
  if (!a) throw new Error(`未登记的内置素材：${path}`);
  return a.id;
}
/** 通过 fetch 把内置素材加载为 Blob，供统一渲染与导出流程使用。 */
export async function loadBuiltinAsset(id: string): Promise<Asset | undefined> {
  const a = builtinAssets[id];
  if (!a) return undefined;
  const response = await fetch(builtinURLs[id]);
  if (!response.ok)
    throw new Error(`内置素材加载失败：${a.name} (${response.status})`);
  const blob = new Blob([await response.arrayBuffer()], { type: a.mime });
  return {
    id,
    name: a.name,
    mime: a.mime,
    width: a.width,
    height: a.height,
    blob,
    ownerType: "template",
    ownerId: "builtin",
  };
}
