import type { Project } from "../../types/design";

/** 保存状态机：dirty 未保存 → saving 保存中 → saved 已保存 / error 失败。 */
export type SaveState = "dirty" | "saving" | "saved" | "error";

/**
 * 通用保存调度器（V1/V2 共用）。
 *
 * - changed()：输入时调用，做 800ms 防抖；同时设置 5 秒最长等待定时器，
 *   保证持续编辑时也会周期性落盘；
 * - request()：立即保存并返回 Promise，可被 flush/切换模板等待；
 * - drain()：串行执行写入，写入期间只保留最新快照（自动合并中间状态），
 *   成功/失败后按 revision 通知所有等待者并更新状态。
 */
export class SaveCoordinator<T extends { revision: number } = Project> {
  /** 等待写入的最新快照（排队中的）。 */
  private pending?: T;
  /** 已知的最新快照，用于重试和判断保存后是否仍有更新。 */
  private latest?: T;
  private running = false;
  private debounce?: ReturnType<typeof setTimeout>;
  private maximum?: ReturnType<typeof setTimeout>;
  /** 等待某次写入完成的调用方，按 revision 归属。 */
  private waiters: {
    revision: number;
    resolve: () => void;
    reject: (e: unknown) => void;
  }[] = [];
  constructor(
    private write: (snapshot: T) => Promise<void>,
    private status: (state: SaveState, error?: string) => void,
  ) {}
  /** 内容变化：标记 dirty，重置 800ms 防抖并确保 5 秒内至少写一次。 */
  changed(snapshot: T) {
    // 忽略比已知最新版本更旧的快照。
    if (this.latest && snapshot.revision < this.latest.revision) return;
    this.latest = structuredClone(snapshot);
    this.status("dirty");
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => {
      void this.request(this.latest!).catch(() => {});
    }, 800);
    this.maximum ??= setTimeout(() => {
      void this.request(this.latest!).catch(() => {});
    }, 5000);
  }
  /** 立即请求保存；Promise 在任何 revision ≤ snapshot.revision 的快照写入后完成。 */
  request(snapshot: T): Promise<void> {
    if (!this.latest || snapshot.revision >= this.latest.revision)
      this.latest = structuredClone(snapshot);
    this.pending = this.latest;
    clearTimeout(this.debounce);
    clearTimeout(this.maximum);
    this.debounce = undefined;
    this.maximum = undefined;
    const result = new Promise<void>((resolve, reject) =>
      this.waiters.push({ revision: snapshot.revision, resolve, reject }),
    );
    void this.drain();
    return result;
  }
  /** 串行消费 pending 快照；同一时刻只有一个 write 在执行。 */
  private async drain() {
    if (this.running) return;
    this.running = true;
    while (this.pending) {
      const snapshot = this.pending;
      this.pending = undefined;
      this.status("saving");
      try {
        await this.write(snapshot);
        // 本次写入覆盖了所有 revision ≤ snapshot.revision 的等待者。
        const done = this.waiters.filter(
          (w) => w.revision <= snapshot.revision,
        );
        this.waiters = this.waiters.filter(
          (w) => w.revision > snapshot.revision,
        );
        done.forEach((w) => w.resolve());
        // 如果写入期间又有更新（latest 更新），保持 dirty 以便继续写。
        this.status(
          this.latest?.revision === snapshot.revision ? "saved" : "dirty",
        );
      } catch (error) {
        this.status(
          "error",
          error instanceof Error ? error.message : String(error),
        );
        this.waiters.splice(0).forEach((w) => w.reject(error));
        this.pending = undefined;
        break;
      }
    }
    this.running = false;
  }
  /** 用户点击“重试保存”时调用。 */
  retry() {
    return this.latest ? this.request(this.latest) : Promise.resolve();
  }
  dispose() {
    clearTimeout(this.debounce);
    clearTimeout(this.maximum);
  }
}
