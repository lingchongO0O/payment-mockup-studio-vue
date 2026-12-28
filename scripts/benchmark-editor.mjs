import { chromium } from "@playwright/test";
import { createServer } from "vite";
import { mkdir, writeFile } from "node:fs/promises";
const label = process.argv[2] ?? "current";
if (!/^[a-z0-9-]+$/i.test(label)) throw Error("Invalid report name");
const server = await createServer({
  server: { host: "127.0.0.1", port: 5296, strictPort: true },
  logLevel: "error",
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    channel: "chrome",
    args: ["--enable-precise-memory-info"],
  });
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:5296/");
  await page.locator("[data-save-state=saved]").waitFor();
  const results = await page.evaluate(async () => {
    const { createQuickDraft, validateQuickDraft } =
      await import("/src/features/quick-editor/model.ts");
    const { QuickHistory } =
      await import("/src/features/quick-editor/commands.ts");
    const { compileQuickScene } =
      await import("/src/features/quick-editor/scene.ts");
    const layout = await import("/src/features/editor/layout.ts");
    const { SaveCoordinator } =
      await import("/src/services/persistence/coordinator.ts");
    await document.fonts.load("42px PingFang", "交易测试");
    await document.fonts.ready;
    const stats = {};
    let calls = 0,
      encoded = 0,
      measureMs = 0;
    const native = CanvasRenderingContext2D.prototype.measureText,
      encode = TextEncoder.prototype.encode;
    CanvasRenderingContext2D.prototype.measureText = function (t) {
      calls++;
      const start = performance.now();
      const r = native.call(this, t);
      measureMs += performance.now() - start;
      return r;
    };
    TextEncoder.prototype.encode = function (t) {
      const r = encode.call(this, t);
      encoded += r.byteLength;
      return r;
    };
    for (const [name, count, length] of [
      ["typing", 1, 12],
      ["rows", 80, 36],
      ["long", 1, 6000],
    ]) {
      const d = createQuickDraft("alipay-details");
      for (let i = 0; i < count; i++) {
        const id = "entry-" + i;
        d.content.customEntries.push({
          id,
          groupId: "transaction",
          visible: true,
          label: "交易信息" + i,
          value: "测试账单内容".repeat(length / 6),
        });
        d.content.listOrder["transaction.custom"].push(id);
      }
      validateQuickDraft(d);
      const samples = {},
        heap = () => performance.memory.usedJSHeapSize;
      let startHeap, peak, shape;
      function time(key, fn) {
        const t = performance.now(),
          v = fn();
        (samples[key] ??= []).push(performance.now() - t);
        return v;
      }
      const history = new QuickHistory(structuredClone(d.content)),
        save = new SaveCoordinator(
          async () => {},
          () => {},
        );
      const preview = layout.createPreviewMeasure?.();
      for (let i = 0; i < 100; i++) {
        if (i === 30) {
          for (const k in samples) samples[k] = [];
          calls = encoded = measureMs = 0;
          startHeap = peak = heap();
        }
        const content = time("clone", () => structuredClone(d.content));
        content.customEntries[0].value += "字";
        const draft = time("validate", () =>
          validateQuickDraft({ ...d, content, revision: i + 1 }),
        );
        time("schedule", () => save.changed(draft));
        const scene = time("compile", () =>
          compileQuickScene(draft, preview?.measure ?? layout.browserMeasure()),
        );
        shape = [scene.width, scene.height, scene.diagnostics.length];
        // 历史单独施压，每次都提交，不代表真实按键频率。
        time("history", () => history.commit(draft.content));
        d.content = draft.content;
        if (i >= 30) peak = Math.max(peak, heap());
      }
      save.dispose();
      const timings = {};
      for (const [key, list] of Object.entries(samples)) {
        list.sort((a, b) => a - b);
        timings[key] = [0.5, 0.95].map(
          (p) => +list[Math.ceil(p * list.length) - 1].toFixed(3),
        );
      }
      stats[name] = {
        timings,
        calls,
        measureMs: +measureMs.toFixed(2),
        encoded,
        peakHeapDelta: peak - startHeap,
        shape,
      };
    }
    return stats;
  });
  const report = {
    chrome: browser.version(),
    warmup: 30,
    samples: 70,
    results,
  };
  await mkdir("artifacts/perf", { recursive: true });
  await writeFile(
    "artifacts/perf/" + label + ".json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report));
} finally {
  await browser?.close();
  await server.close();
}
