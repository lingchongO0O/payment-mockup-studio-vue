import {
  QuickRepository,
  quickRepository,
  QuickConflictError,
  type QuickAsset,
} from "../../database/quick-repository";
import {
  SaveCoordinator,
  type SaveState,
} from "../../services/persistence/coordinator";
import { storageMessage } from "../../services/storage-health";
import { inspectImage } from "../../services/assets";
import { loadBuiltinAsset } from "../../services/builtin-assets";
import {
  createQuickDraft,
  validateQuickDraft,
  type QuickContent,
  type QuickDraft,
  type TemplateId,
  type AssetRef,
} from "./model";

/**
 * 一次模板编辑会话的业务逻辑层（不依赖 React）。
 * 负责：加载/创建草稿、变更并触发保存、模板切换、保存失败重试、
 * 多标签页版本冲突处理、本地图片暂存与读取。
 * UI 的输入缓冲和撤销快照由 QuickEditor 维护，不在本类中。
 */
export class QuickSession {
  draft?: QuickDraft;
  /** 最近一次成功写入 IndexedDB 的 revision；用于判断是否仍有未落盘修改。 */
  persistedRevision: number | null = null;
  saveState: SaveState = "dirty";
  saveError?: string;
  transitioning = false;
  conflict = false;
  /** 已选中但因保存尚未落盘、暂时只在内存中的图片。 */
  pendingAssets = new Map<string, QuickAsset>();
  private readonly stagedAt = new WeakMap<QuickAsset, number>();
  private coordinator?: SaveCoordinator<QuickDraft>;
  /** 每次打开模板递增；异步回调发现代际不一致时丢弃结果，避免旧模板污染新模板。 */
  private generation = 0;
  private disposed = false;
  constructor(
    public repo: QuickRepository = quickRepository,
    private notify: () => void = () => {},
  ) {}
  private emit() {
    if (!this.disposed) this.notify();
  }
  /** 首次启动：优先打开“最近编辑模板”，没有记录时默认微信支付成功。 */
  async start(templateId?: TemplateId) {
    if (this.draft || this.transitioning) return;
    this.transitioning = true;
    this.emit();
    try {
      const id =
        templateId ??
        (await this.repo.loadRecentTemplateId()) ??
        "wechat-success";
      await this.open(id);
    } catch (error) {
      this.fail(error);
      throw error;
    } finally {
      this.transitioning = false;
      this.emit();
    }
  }
  /**
   * 打开指定模板：读草稿，不存在就创建并落盘；
   * 已存在也做一次同版本写入以刷新“最近模板”指针，然后重建保存协调器。
   */
  private async open(id: TemplateId) {
    let draft = await this.repo.loadDraft(id);
    if (!draft) {
      draft = createQuickDraft(id);
      await this.repo.saveDraft(draft, null, []);
    } else {
      await this.repo.saveDraft(draft, draft.revision, []);
    }
    if (this.disposed) return;
    this.coordinator?.dispose();
    const generation = ++this.generation;
    this.draft = draft;
    this.persistedRevision = draft.revision;
    this.pendingAssets = new Map();
    this.conflict = false;
    this.saveError = undefined;
    this.saveState = "saved";
    // 写入函数：携带当前已落盘 revision 做乐观锁比较，成功后推进 persistedRevision。
    this.coordinator = new SaveCoordinator<QuickDraft>(
      async (snapshot) => {
        if (this.conflict) throw new QuickConflictError();
        try {
          // 排队中的旧快照不能带走后续编辑暂存的图片。
          const batch = [...this.pendingAssets.values()].filter(
            (asset) => (this.stagedAt.get(asset) ?? 0) <= snapshot.revision,
          );
          await this.repo.saveDraft(snapshot, this.persistedRevision, batch);
          if (generation === this.generation && !this.disposed) {
            this.persistedRevision = snapshot.revision;
            for (const asset of batch) {
              if (this.pendingAssets.get(asset.id) === asset)
                this.pendingAssets.delete(asset.id);
            }
          }
        } catch (error) {
          // 版本冲突：进入冲突态，之后不再自动写库，等待用户明确重新加载。
          if (
            error instanceof QuickConflictError &&
            generation === this.generation
          )
            this.conflict = true;
          if (error instanceof QuickConflictError) throw error;
          throw new Error(storageMessage(error), { cause: error });
        }
      },
      (state, error) => {
        // 忽略旧代际或已销毁会话的状态回调。
        if (generation !== this.generation || this.disposed) return;
        this.saveState = state;
        this.saveError = error;
        this.emit();
      },
    );
    this.emit();
  }
  /** 内容发生变化：校验并递增 revision，然后交给协调器防抖保存。 */
  change(content: QuickContent) {
    if (!this.draft || this.transitioning || this.disposed)
      throw new Error("草稿尚未就绪");
    const draft = validateQuickDraft({
      ...this.draft,
      content,
      revision: this.draft.revision + 1,
      updatedAt: new Date().toISOString(),
    });
    this.draft = draft;
    if (!this.conflict) this.coordinator!.changed(draft);
    else {
      this.saveState = "error";
      this.emit();
    }
  }
  /** 立即把当前草稿写入存储并等待完成（切换模板、导出前等场景使用）。 */
  async flush() {
    if (!this.draft) throw new Error("草稿尚未就绪");
    if (this.conflict) throw new QuickConflictError();
    if (this.persistedRevision === this.draft.revision) return;
    await this.coordinator!.request(this.draft);
  }
  async retry() {
    if (this.conflict) throw new QuickConflictError();
    await this.flush();
  }
  /**
   * 切换模板：先 flush 当前模板，保存失败就抛错并留在当前模板，不切换；
   * 成功后才打开目标模板。每个模板各自独立保存一份草稿。
   */
  async switchTemplate(id: TemplateId) {
    if (this.transitioning || this.disposed) return;
    this.transitioning = true;
    this.emit();
    try {
      await this.flush();
      if (this.draft?.templateId !== id) await this.open(id);
    } catch (error) {
      this.fail(error);
      throw error;
    } finally {
      this.transitioning = false;
      this.emit();
    }
  }
  async continueRecent() {
    // Read the pointer before flushing: a successful flush updates the pointer.
    const id = await this.repo.loadRecentTemplateId();
    if (id) await this.switchTemplate(id);
    else await this.flush();
  }
  /** Called only after the user explicitly chooses to discard this tab's edits. */
  async reloadConflict() {
    if (!this.draft || this.transitioning) return;
    this.transitioning = true;
    this.emit();
    try {
      await this.open(this.draft.templateId);
    } catch (error) {
      this.fail(error);
      throw error;
    } finally {
      this.transitioning = false;
      this.emit();
    }
  }
  /**
   * 选定一张本地图片作为某个图片字段的值：
   * 先校验真实格式与尺寸 → 生成 QuickAsset 暂存到 pendingAssets →
   * 更新草稿中的 assets 引用（等待下次保存时一并写入 IndexedDB）。
   */
  async stageImage(file: File, fieldId: string) {
    if (!this.draft || this.transitioning) throw new Error("草稿尚未就绪");
    const templateId = this.draft.templateId,
      generation = this.generation;
    const dimensions = await inspectImage(file);
    // 解码是异步的，期间可能已切换模板，需要再次确认代际。
    if (generation !== this.generation || this.transitioning || this.disposed)
      throw new Error("模板已切换，请重新选择图片");
    const id = crypto.randomUUID();
    const asset: QuickAsset = {
      id,
      templateId,
      name: file.name,
      mime: file.type as QuickAsset["mime"],
      ...dimensions,
      blob: file,
    };
    const content = structuredClone(this.draft.content);
    content.assets[fieldId] = { source: "local", id };
    // Validate the field whitelist before retaining or mutating any state.
    validateQuickDraft({ ...this.draft, content });
    this.stagedAt.set(asset, this.draft.revision + 1);
    this.pendingAssets.set(id, asset);
    this.change(content);
    return asset;
  }
  /** 按引用加载图片 Blob：本地图片优先取内存 pending，再查库；内置图片走网络资源。 */
  async loadAsset(ref: AssetRef): Promise<Blob> {
    const asset =
      ref.source === "local"
        ? (this.pendingAssets.get(ref.id) ??
          (await this.repo.loadLocalAsset(ref.id)))
        : await loadBuiltinAsset(ref.id);
    if (!asset) throw new Error("本地素材缺失");
    if (
      ref.source === "local" &&
      "templateId" in asset &&
      asset.templateId !== this.draft?.templateId
    )
      throw new Error("素材归属不匹配");
    return asset.blob;
  }
  /** 只读核对已落盘的当前模板及其他样式的本地图片引用。 */
  async checkStorage() {
    const id =
      this.draft?.templateId ?? (await this.repo.loadRecentTemplateId());
    if (!id) throw new Error("没有可检查的本地草稿");
    const draft = await this.repo.loadDraft(id);
    if (!draft) throw new Error("本地草稿缺失，未执行写入");
    const ids = new Set(
      [draft.content, ...Object.values(draft.content.savedStyles ?? {})]
        .flatMap((c) => Object.values(c.assets))
        .filter((ref) => ref.source === "local")
        .map((ref) => ref.id),
    );
    for (const assetId of ids) {
      const asset = await this.repo.loadLocalAsset(assetId);
      if (asset?.templateId !== id)
        throw new Error("本地图片引用缺失或归属不匹配，请重新选择图片");
    }
  }
  private fail(error: unknown) {
    this.saveState = "error";
    this.saveError = storageMessage(error);
    this.emit();
  }
  /** 组件卸载时调用：停止定时器并让所有在途异步回调作废。 */
  dispose() {
    this.disposed = true;
    ++this.generation;
    this.coordinator?.dispose();
  }
}
