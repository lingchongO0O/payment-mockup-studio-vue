import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import {
  QuickDB,
  QuickRepository,
  QuickConflictError,
} from "../src/database/quick-repository";
import { QuickSession } from "../src/features/quick-editor/session";
import { createPreviewMeasure } from "../src/features/editor/layout";
import { inspectImage } from "../src/services/assets";
import { storageMessage } from "../src/services/storage-health";
import { QuickHistory } from "../src/features/quick-editor/commands";
import { budgets } from "../src/types/design";
vi.mock("../src/services/assets", () => ({
  inspectImage: vi.fn(async () => ({ width: 2, height: 2 })),
}));
const sessions: QuickSession[] = [];
async function setup() {
  const db = new QuickDB("stability-" + crypto.randomUUID()),
    repo = new QuickRepository(db),
    session = new QuickSession(repo);
  sessions.push(session);
  await session.start("wechat-details");
  const stage = () =>
    session.stageImage(
      new File(["test"], "test.png", { type: "image/png" }),
      "merchant-icon.assetId",
    );
  return { db, repo, session, stage };
}
afterEach(async () => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  for (const s of sessions.splice(0)) {
    s.dispose();
    await s.repo.db.delete();
  }
});
function pauseWrite(repo: QuickRepository) {
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const save = repo.saveDraft.bind(repo);
  const spy = vi
    .spyOn(repo, "saveDraft")
    .mockImplementationOnce(async (...args) => {
      await gate;
      await save(...args);
    });
  return { release, spy };
}
it("慢写期间新选图留待下一次保存，后续纯文字保存不重复解码或写入", async () => {
  const { session, db, repo, stage } = await setup();
  const a = await stage();
  const { release, spy } = pauseWrite(repo);
  const first = session.flush();
  const b = await stage();
  release();
  await first;
  expect([...session.pendingAssets.keys()]).toEqual([b.id]);
  expect(await db.assets.count()).toBe(1);
  await session.flush();
  expect(session.pendingAssets.size).toBe(0);
  const count = vi.mocked(inspectImage).mock.calls.length;
  session.change(session.draft!.content);
  await session.flush();
  expect(inspectImage).toHaveBeenCalledTimes(count);
  expect(spy.mock.calls.map((x) => x[2].map((a) => a.id))).toEqual([
    [a.id],
    [b.id],
    [],
  ]);
  expect(await db.assets.count()).toBe(2);
  expect((await session.loadAsset({ source: "local", id: a.id })).size).toBe(4);
});
it("排队中的快照不能提前保存更新版本的图片", async () => {
  const { repo, session, stage } = await setup();
  await stage();
  const { release, spy } = pauseWrite(repo);
  const first = session.flush();
  await stage();
  const second = session.flush();
  const last = await stage();
  release();
  await Promise.all([first, second]);
  expect(spy.mock.calls[1][2]).toHaveLength(1);
  expect(session.pendingAssets.has(last.id)).toBe(true);
});
it("同 ID 后到的对象不会被旧批次释放", async () => {
  const { repo, session, stage } = await setup();
  const a = await stage();
  const { release } = pauseWrite(repo);
  const saving = session.flush();
  const newer = { ...a };
  session.pendingAssets.set(a.id, newer);
  release();
  await saving;
  expect(session.pendingAssets.get(a.id)).toBe(newer);
});
it("配额失败后保留图片，重试成功才释放", async () => {
  const { repo, session, stage } = await setup();
  const a = await stage();
  vi.spyOn(repo, "saveDraft").mockRejectedValueOnce(
    new DOMException("full", "QuotaExceededError"),
  );
  await expect(session.flush()).rejects.toThrow(/配额/);
  expect(session.pendingAssets.has(a.id)).toBe(true);
  await session.retry();
  expect(session.pendingAssets.size).toBe(0);
});
it("冲突保留内存图，拒绝直接重试", async () => {
  const { repo, session, stage } = await setup();
  await stage();
  vi.spyOn(repo, "saveDraft").mockRejectedValueOnce(new QuickConflictError());
  await expect(session.flush()).rejects.toThrow(/冲突/);
  expect(session.conflict).toBe(true);
  expect(session.pendingAssets.size).toBe(1);
});
it("只读诊断识别图片引用丢失和损坏的草稿", async () => {
  const { session, db } = await setup();
  const d = structuredClone(session.draft!);
  d.content.assets["merchant-icon.assetId"] = { source: "local", id: "gone" };
  await db.drafts.put(d);
  await expect(session.checkStorage()).rejects.toThrow(/图片引用缺失/);
  expect(await db.drafts.get(d.templateId)).toEqual(d);
  await db.drafts.put({ ...d, layoutVersion: 999 } as never);
  await expect(session.checkStorage()).rejects.toThrow(/草稿损坏/);
});
it("区分存储权限与嵌套配额错误", () => {
  expect(storageMessage(new DOMException("", "SecurityError"))).toMatch(
    /IndexedDB/,
  );
  expect(storageMessage({ inner: { name: "QuotaExceededError" } })).toMatch(
    /配额/,
  );
});
it("预览缓存区分字重字号字体和文本，字体加载、容量上限令缓存失效", () => {
  const raw = vi.fn(() => 5);
  const { measure, clear } = createPreviewMeasure(raw, 5);
  measure("A", 12, "400");
  measure("A", 12, "400");
  expect(raw).toHaveBeenCalledTimes(1);
  measure("A", 12, "600");
  measure("A", 13, "400");
  measure("A", 12, "400", "Arial");
  measure("B", 12, "400");
  expect(raw).toHaveBeenCalledTimes(5);
  measure("C", 12, "400");
  measure("A", 12, "400");
  expect(raw).toHaveBeenCalledTimes(7);
  clear();
  raw.mockReturnValue(8);
  expect(measure("A", 12, "400")).toBe(8);
});
it("历史容量限制在撤销、重做和分支后保持有效", async () => {
  const { session } = await setup();
  const c = session.draft!.content,
    h = new QuickHistory(c);
  const old = budgets.historyBytes;
  try {
    budgets.historyBytes =
      new TextEncoder().encode(JSON.stringify(c)).length + 32;
    for (let i = 0; i < 4; i++) {
      const next = structuredClone(c);
      next.fields["merchant.text"] = "商家" + i;
      h.commit(next);
    }
    expect(h.past).toHaveLength(1);
    h.undo();
    h.redo();
    h.undo();
    h.commit(c);
    expect(h.future).toHaveLength(0);
    expect(h.past).toHaveLength(1);
  } finally {
    budgets.historyBytes = old;
  }
});
it("仓储在异步解码前冻结批次，调用方修改数组不会改变实际写入", async () => {
  const { session, repo, db, stage } = await setup();
  const a = await stage();
  const batch = [a];
  const saving = repo.saveDraft(
    session.draft!,
    session.persistedRevision,
    batch,
  );
  batch.splice(0, 1, { ...a, id: "unvalidated" });
  await saving;
  expect(await db.assets.toCollection().primaryKeys()).toEqual([a.id]);
});
it("事务末尾失败时图片和草稿一起回滚，暂存可重试", async () => {
  const { session, db, stage } = await setup();
  const a = await stage();
  const previous = session.persistedRevision;
  vi.spyOn(db.settings, "put").mockRejectedValueOnce(
    new DOMException("full", "QuotaExceededError"),
  );
  await expect(session.flush()).rejects.toThrow(/配额/);
  expect(await db.assets.count()).toBe(0);
  expect((await db.drafts.get("wechat-details"))?.revision).toBe(previous);
  expect(session.pendingAssets.get(a.id)).toBe(a);
  await session.retry();
  expect(await db.assets.count()).toBe(1);
  expect(session.pendingAssets.size).toBe(0);
});
