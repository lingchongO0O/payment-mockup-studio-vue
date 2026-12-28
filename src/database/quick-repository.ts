import Dexie, { type Table } from "dexie";
import { builtinAssets } from "../services/builtin-assets";
import { inspectImage } from "../services/assets";
import { budgets } from "../types/design";
import {
  validateQuickDraft,
  createQuickDraft,
  type QuickDraft,
  type TemplateId,
} from "../features/quick-editor/model";

/**
 * V2 的本地持久化层（IndexedDB / Dexie）。
 *
 * Vue 版使用独立数据库 payment-mockup-studio-vue，与旧 React 版本完全隔离，不迁移不覆盖。
 * 三张表：drafts（每个模板一份草稿）、assets（用户本地图片 Blob）、settings（最近模板）。
 */
export interface QuickAsset {
  id: string;
  templateId: TemplateId;
  name: string;
  mime: "image/png" | "image/jpeg" | "image/webp";
  width: number;
  height: number;
  blob: Blob;
}
export class QuickDB extends Dexie {
  drafts!: Table<QuickDraft, TemplateId>;
  assets!: Table<QuickAsset, string>;
  settings!: Table<{ key: string; value: string }, string>;
  constructor(name = "payment-mockup-studio-vue") {
    super(name);
    this.version(1).stores({
      drafts: "templateId,updatedAt",
      assets: "id,templateId",
      settings: "key",
    });
  }
}
/** 乐观锁冲突：保存时 expectedRevision 与库中记录不一致（通常是另一标签页先保存了）。 */
export class QuickConflictError extends Error {
  constructor() {
    super(
      "草稿版本冲突：另一标签页已更新。请先复制需要保留的文本，再重新加载。",
    );
    this.name = "QuickConflictError";
  }
}
function validateStored(record: unknown) {
  try {
    return validateQuickDraft(record);
  } catch (error) {
    throw new Error("本地草稿损坏或版本不兼容，原记录已保留", { cause: error });
  }
}
export class QuickRepository {
  constructor(public db = new QuickDB()) {}
  /** 读取并重新校验草稿；损坏或版本不兼容的记录会拒绝加载而不是原样交给界面。 */
  async loadDraft(templateId: TemplateId) {
    const record = await this.db.drafts.get(templateId);
    return record ? validateStored(record) : undefined;
  }
  async loadRecentTemplateId(): Promise<TemplateId | undefined> {
    const record = await this.db.settings.get("recentTemplateId");
    if (!record) return undefined;
    // 旧模板已下架，按首次启动处理，保留旧草稿和关联素材。
    if (record.value === "generic-payment" || record.value === "blank")
      return undefined;
    // Use the model whitelist rather than accepting arbitrary keys from local storage.
    try {
      return createQuickDraft(record.value as TemplateId).templateId;
    } catch {
      throw new Error("最近编辑记录无效，原记录已保留");
    }
  }
  async loadLocalAsset(id: string): Promise<QuickAsset | undefined> {
    const asset = await this.db.assets.get(id);
    if (!asset) return undefined;
    checkAssetMetadata(asset);
    return asset;
  }
  /**
   * 原子保存一份草稿：
   * - expectedRevision 为 null 表示首次创建，否则必须与库中当前 revision 相等；
   * - pendingAssets 中的图片会与草稿在同一事务里写入；
   * - 校验草稿引用的所有素材存在且归属正确；
   * - 任何一步失败整个事务回滚，同时更新“最近模板”指针。
   */
  async saveDraft(
    value: QuickDraft,
    expectedRevision: number | null,
    pendingAssets: readonly QuickAsset[],
  ) {
    // 在首次异步解码前固定写入批次，校验与事务使用相同的记录。
    const batch = pendingAssets.map((asset) => ({ ...asset }));
    const draft = validateQuickDraft(structuredClone(value));
    // 图片解码是异步操作，必须在进入 IndexedDB 事务前完成，避免异步等待导致事务提前提交/失效。
    for (const asset of batch) {
      checkAssetMetadata(asset);
      if (asset.templateId !== draft.templateId)
        throw new Error("素材归属不匹配");
      const dimensions = await inspectImage(asset.blob);
      if (
        dimensions.width !== asset.width ||
        dimensions.height !== asset.height
      )
        throw new Error("素材解码尺寸与记录不符");
    }
    await this.db.transaction(
      "rw",
      [this.db.drafts, this.db.assets, this.db.settings],
      async () => {
        // 事务内先读当前记录并做乐观锁比较。
        const previous = await this.db.drafts.get(draft.templateId);
        if (previous) validateStored(previous);
        if ((previous?.revision ?? null) !== expectedRevision)
          throw new QuickConflictError();
        if (previous && draft.revision < previous.revision)
          throw new Error("不能写入更旧的草稿版本");
        for (const asset of batch) {
          const old = await this.db.assets.get(asset.id);
          if (old && old.templateId !== draft.templateId)
            throw new Error("素材归属不匹配");
          await this.db.assets.put(asset);
        }
        // 确认草稿引用的每个素材都存在，且本地素材归属当前模板，防止跨模板串用。
        for (const ref of [
          draft.content,
          ...Object.values(draft.content.savedStyles ?? {}),
        ].flatMap((c) => Object.values(c.assets))) {
          if (ref.source === "builtin") {
            if (!builtinAssets[ref.id]) throw new Error("内置素材不存在");
          } else {
            const asset = await this.db.assets.get(ref.id);
            if (!asset || asset.templateId !== draft.templateId)
              throw new Error("本地图片素材缺失或归属不匹配，请检查草稿引用");
            checkAssetMetadata(asset);
          }
        }
        await this.db.drafts.put(draft);
        await this.db.settings.put({
          key: "recentTemplateId",
          value: draft.templateId,
        });
      },
    );
  }
}
/** 校验从内存或 IndexedDB 读出的图片记录：类型、字节大小、解码像素上限等。 */
function checkAssetMetadata(asset: QuickAsset) {
  if (
    !asset ||
    typeof asset.id !== "string" ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(asset.id) ||
    typeof asset.name !== "string" ||
    !(asset.blob instanceof Blob) ||
    asset.mime !== asset.blob.type ||
    !["image/png", "image/jpeg", "image/webp"].includes(asset.mime) ||
    !Number.isInteger(asset.width) ||
    !Number.isInteger(asset.height) ||
    asset.width <= 0 ||
    asset.height <= 0 ||
    asset.width * asset.height > budgets.imagePixels ||
    asset.blob.size > budgets.imageBytes
  )
    throw new Error("本地素材记录无效");
}
export const quickRepository = new QuickRepository();
