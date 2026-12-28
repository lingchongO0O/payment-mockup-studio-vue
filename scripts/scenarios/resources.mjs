import assert from "node:assert/strict";

/** 资源与竞态：真实 IndexedDB 连续保存不能丢失最新版本；字体失败必须确认并导出回退结果。 */
export async function runResources({ page, report }) {
  const result = await page.evaluate(async () => {
    const { createQuickDraft } =
      await import("/src/features/quick-editor/model.ts");
    const { QuickDB, QuickRepository } =
      await import("/src/database/quick-repository.ts");
    const { QuickSession } =
      await import("/src/features/quick-editor/session.ts");
    const { exportQuickPNG } =
      await import("/src/features/export/quick-export.ts");
    const { loadBuiltinAsset } =
      await import("/src/services/builtin-assets.ts");
    const repo = new QuickRepository(
      new QuickDB("v2-resource-" + crypto.randomUUID()),
    );
    const states = [];
    const session = new QuickSession(repo, () =>
      states.push(session.saveState),
    );
    await session.start("wechat-success-night");
    const original = repo.saveDraft.bind(repo);
    let release;
    let gate = true;
    repo.saveDraft = async (...args) => {
      if (gate) {
        gate = false;
        await new Promise((resolve) => {
          release = resolve;
        });
      }
      return original(...args);
    };
    const content = structuredClone(session.draft.content);
    content.customEntries.push({
      id: "slow",
      groupId: "basic",
      label: "慢保存",
      value: "第一版",
      visible: true,
    });
    content.listOrder["basic.custom"].push("slow");
    session.change(content);
    const first = session.flush();
    const next = structuredClone(content);
    next.customEntries[0].value = "第二版";
    session.change(next);
    if (session.saveState === "saved") throw new Error("stale saved state");
    const second = session.flush();
    release();
    await Promise.all([first, second]);
    const persisted = await repo.loadDraft("wechat-success-night");
    if (persisted.content.customEntries[0].value !== "第二版")
      throw new Error("latest lost");
    const revision = session.draft.revision;
    session.dispose();
    repo.db.close();
    const snapshot = createQuickDraft("wechat-success");
    const before = JSON.stringify(snapshot);
    const fontLoad = document.fonts.load.bind(document.fonts);
    document.fonts.load = async function (font, text) {
      if (font.includes("PingFang"))
        throw new Error("injected font unavailable");
      return fontLoad(font, text);
    };
    let diagnostics = [];
    try {
      const blob = await exportQuickPNG({
        snapshot,
        scale: 1,
        loadAsset: async (ref) => (await loadBuiltinAsset(ref.id)).blob,
        confirmDegradation: async (items) => {
          diagnostics = items;
          return true;
        },
        onStatus: () => {},
      });
      if (
        !blob?.size ||
        !diagnostics.some((entry) => entry.name === "PingFang")
      )
        throw new Error("font fallback not confirmed");
      if (JSON.stringify(snapshot) !== before)
        throw new Error("fallback mutated draft");
      return {
        revision,
        states: [...new Set(states)],
        slowSave: true,
        fontFallback: true,
        fontDiagnostics: diagnostics,
        bytes: blob.size,
      };
    } finally {
      document.fonts.load = fontLoad;
    }
  });
  assert.equal(result.slowSave, true);
  assert.equal(result.fontFallback, true);
  report.resources = result;
  report.checks.push(
    "真实 IndexedDB 慢保存合并后保留最新 revision；字体缺失需确认，导出回退 PNG 且不修改草稿快照",
  );
}
