import { budgets, id, type Asset } from "../types/design";

/**
 * 图片素材工具：格式/字节/像素校验、解码、与 base64 的互转。
 * 校验原则是“不信任文件扩展名或 MIME”，必须检查真实字节魔数并实际解码。
 */

/** 用浏览器实际解码图片，返回真实宽高；无法解码则抛错。 */
export async function decodeImage(blob: Blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { width: img.naturalWidth, height: img.naturalHeight };
  } catch {
    throw new Error("图片无法解码");
  } finally {
    URL.revokeObjectURL(url);
  }
}
/**
 * 完整检查一张图片：允许的类型、字节预算、文件头魔数是否与 MIME 一致、解码尺寸预算。
 * 返回解码得到的真实宽高。
 */
export async function inspectImage(blob: Blob) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(blob.type))
    throw new Error("仅支持 PNG、JPEG、WebP");
  if (blob.size > budgets.imageBytes)
    throw new Error("图片超过当前单图字节预算");
  // 读取前 16 字节做真实格式判断（PNG/JPEG 魔数，WebP 是 RIFF....WEBP）。
  const bytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const valid =
    blob.type === "image/png"
      ? bytes[0] === 137 &&
        bytes[1] === 80 &&
        bytes[2] === 78 &&
        bytes[3] === 71
      : blob.type === "image/jpeg"
        ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
        : String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
          String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  if (!valid) throw new Error("图片字节格式与 MIME 不符");
  const dimensions = await decodeImage(blob);
  if (dimensions.width * dimensions.height > budgets.imagePixels)
    throw new Error("图片解码像素超过预算");
  return dimensions;
}
/** V1 使用的上传入口：校验后包装成 Asset 记录。 */
export async function uploadImage(file: File, ownerId: string): Promise<Asset> {
  const dimensions = await inspectImage(file);
  return {
    id: id(),
    name: file.name,
    mime: file.type,
    ...dimensions,
    blob: file,
    ownerType: "project",
    ownerId,
  };
}
/** 分块把 Blob 转成 base64，避免超大二进制一次性展开导致调用栈溢出。 */
export async function blobBase64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
/** base64 转 Blob；先校验长度与字符集，再逐字节还原。 */
export function base64Blob(base64: string, mime: string) {
  // Avoid a repeated grouped regex: large valid images can exhaust the regexp stack.
  const body = base64.replace(/={1,2}$/, "");
  if (base64.length % 4 !== 0 || /[^A-Za-z0-9+/]/.test(body))
    throw new Error("素材 base64 无效");
  const binary = atob(base64),
    bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}
