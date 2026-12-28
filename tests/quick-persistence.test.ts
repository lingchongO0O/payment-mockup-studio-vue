import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuickDB, QuickRepository } from "../src/database/quick-repository";
import { createQuickDraft } from "../src/features/quick-editor/model";
import { SaveCoordinator } from "../src/services/persistence/coordinator";

const databases: QuickDB[] = [];
function setup() {
  const db = new QuickDB(`quick-test-${crypto.randomUUID()}`);
  databases.push(db);
  return { db, repo: new QuickRepository(db) };
}
afterEach(async () => {
  for (const db of databases.splice(0)) await db.delete();
  vi.useRealTimers();
});
describe("V2 atomic drafts", () => {
  it("persists independent template drafts and last successful template", async () => {
    const { repo } = setup();
    const a = createQuickDraft("wechat-success");
    const b = createQuickDraft("wechat-success-night");
    await repo.saveDraft(a, null, []);
    await repo.saveDraft(b, null, []);
    expect(await repo.loadDraft(a.templateId)).toEqual(a);
    expect(await repo.loadRecentTemplateId()).toBe("wechat-success-night");
  });
  it("refuses stale writes without changing the persisted draft or recent pointer", async () => {
    const { repo } = setup();
    const a = createQuickDraft("wechat-success");
    await repo.saveDraft(a, null, []);
    await repo.saveDraft({ ...a, revision: 1 }, a.revision, []);
    await expect(
      repo.saveDraft({ ...a, revision: 2 }, a.revision, []),
    ).rejects.toThrow(/冲突/);
    expect((await repo.loadDraft(a.templateId))?.revision).toBe(1);
  });
  it("preserves invalid records and refuses to overwrite them", async () => {
    const { repo, db } = setup();
    const a = createQuickDraft("wechat-success-night");
    await db.drafts.put({ ...a, layoutVersion: 999 } as never);
    await expect(repo.loadDraft("wechat-success-night")).rejects.toThrow();
    await expect(repo.saveDraft(a, null, [])).rejects.toThrow();
    expect((await db.drafts.get("wechat-success-night"))?.layoutVersion).toBe(999);
  });
  it("does not reference assets in V1 or another template", async () => {
    const { repo, db } = setup();
    const a = createQuickDraft("wechat-details");
    const field = Object.keys(a.content.assets)[0];
    expect(field).toBeTruthy();
    a.content.assets[field] = { source: "local", id: "missing" };
    await expect(repo.saveDraft(a, null, [])).rejects.toThrow(/素材/);
    expect(await db.drafts.count()).toBe(0);
    expect(await db.settings.count()).toBe(0);
  });
});
describe("generic sequential saving", () => {
  it("retains newer edits during a slow write and marks only the newest version saved", async () => {
    const states: string[] = [],
      writes: number[] = [];
    let release!: () => void;
    const c = new SaveCoordinator<{ revision: number; text: string }>(
      async (s) => {
        writes.push(s.revision);
        if (s.revision === 1)
          await new Promise<void>((r) => {
            release = r;
          });
      },
      (state) => states.push(state),
    );
    const first = c.request({ revision: 1, text: "a" });
    c.changed({ revision: 2, text: "b" });
    const next = c.request({ revision: 2, text: "b" });
    release();
    await Promise.all([first, next]);
    expect(writes).toEqual([1, 2]);
    expect(states.at(-1)).toBe("saved");
    c.dispose();
  });
  it("retains the latest snapshot for explicit retry after failure", async () => {
    let fail = true;
    const writes: number[] = [];
    const c = new SaveCoordinator<{ revision: number }>(
      async (s) => {
        if (fail) throw new Error("disk full");
        writes.push(s.revision);
      },
      () => {},
    );
    await expect(c.request({ revision: 1 })).rejects.toThrow("disk full");
    c.changed({ revision: 2 });
    fail = false;
    await c.retry();
    expect(writes).toEqual([2]);
    c.dispose();
  });
});

describe("V2 saved session", () => {
  it("keeps memory and active template when switching fails, then retries", async () => {
    const { QuickSession } =
      await import("../src/features/quick-editor/session");
    const { repo } = setup();
    const session = new QuickSession(repo);
    await session.start("wechat-success-night");
    const first = structuredClone(session.draft!.content);
    first.customEntries.push({
      id: "new",
      groupId: "basic",
      label: "保留",
      value: "内容",
      visible: true,
    });
    first.listOrder["basic.custom"].push("new");
    session.change(first);
    const original = repo.saveDraft.bind(repo);
    repo.saveDraft = async () => {
      throw new Error("空间不足");
    };
    await expect(session.switchTemplate("wechat-success")).rejects.toThrow(
      "空间不足",
    );
    expect(session.draft?.templateId).toBe("wechat-success-night");
    expect(session.draft?.content.customEntries[0].value).toBe("内容");
    expect(session.saveState).toBe("error");
    repo.saveDraft = original;
    await session.retry();
    expect(session.saveState).toBe("saved");
    expect((await repo.loadDraft("wechat-success-night"))?.content).toEqual(first);
    session.dispose();
  });
  it("requires explicit reload after conflict and retains losing tab memory", async () => {
    const { QuickSession } =
      await import("../src/features/quick-editor/session");
    const { repo } = setup();
    const a = new QuickSession(repo),
      b = new QuickSession(repo);
    await a.start("wechat-success-night");
    await b.start("wechat-success-night");
    const ca = structuredClone(a.draft!.content),
      cb = structuredClone(b.draft!.content);
    ca.customEntries.push({
      id: "a",
      groupId: "basic",
      label: "标签A",
      value: "A",
      visible: true,
    });
    ca.listOrder["basic.custom"].push("a");
    cb.customEntries.push({
      id: "b",
      groupId: "other",
      label: "标签B",
      value: "B",
      visible: true,
    });
    cb.listOrder["other.custom"].push("b");
    a.change(ca);
    b.change(cb);
    await a.flush();
    await expect(b.flush()).rejects.toThrow(/冲突/);
    expect(b.conflict).toBe(true);
    expect(b.draft!.content.customEntries[0].value).toBe("B");
    await expect(b.retry()).rejects.toThrow(/冲突/);
    expect(
      (await repo.loadDraft("wechat-success-night"))?.content.customEntries[0].value,
    ).toBe("A");
    await b.reloadConflict();
    expect(b.conflict).toBe(false);
    expect(b.draft?.content.customEntries[0].value).toBe("A");
    a.dispose();
    b.dispose();
  });
  it("restores latest saved template without replacing same-template edits", async () => {
    const { QuickSession } =
      await import("../src/features/quick-editor/session");
    const { repo } = setup();
    const a = new QuickSession(repo);
    await a.start("wechat-success-night");
    await a.switchTemplate("wechat-success");
    await a.switchTemplate("wechat-success-night");
    const content = structuredClone(a.draft!.content);
    content.customEntries.push({
      id: "latest",
      groupId: "transaction",
      label: "最近",
      value: "草稿",
      visible: false,
    });
    content.listOrder["transaction.custom"].push("latest");
    a.change(content);
    await a.continueRecent();
    expect(a.draft?.content).toEqual(content);
    a.dispose();
    const b = new QuickSession(repo);
    await b.start();
    expect(b.draft?.templateId).toBe("wechat-success-night");
    expect(b.draft?.content).toEqual(content);
    b.dispose();
  });
});
it.each(["blank", "generic-payment"])("下架模板 %s 不阻塞启动，保留历史草稿", async (id) => {
  const { QuickSession } = await import("../src/features/quick-editor/session");
  const { repo, db } = setup();
  const old = { ...createQuickDraft("wechat-success"), templateId: id };
  await db.drafts.put(old as never);
  await db.settings.put({ key: "recentTemplateId", value: id });
  const session = new QuickSession(repo);
  await session.start();
  expect(session.draft?.templateId).toBe("wechat-success");
  expect(await db.drafts.get(id as never)).toEqual(old);
  session.dispose();
});
