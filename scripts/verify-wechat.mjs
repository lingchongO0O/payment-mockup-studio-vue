import { chromium } from "@playwright/test";
import { createServer } from "vite";
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
const server = await createServer({
  server: { host: "127.0.0.1", port: 5293, strictPort: true },
  logLevel: "error",
});
await server.listen();
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  page.setDefaultTimeout(12000);
  page.on("pageerror", console.error);
  await mkdir("artifacts/wechat", { recursive: true });
  await page.goto("http://127.0.0.1:5293/");
  const style = async (id) => {
    await page.locator('[data-style="' + id + '"]').click();
    await page
      .locator('[data-style="' + id + '"][aria-pressed=true]')
      .waitFor();
  };
  const scene = page.locator(".quick-scene");
  const input = (id) => page.locator('[id="field-' + id + '"]');
  const set = async (id, v) => {
    await input(id).fill(v);
    await input(id).blur();
  };
  const saved = async () => page.locator("[data-save-state=saved]").waitFor();
  async function capture(name, scale = 1) {
    await page.selectOption("[aria-label=导出倍率]", String(scale));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(200);
    if (name !== "legacy") {
      const typography = await scene
        .locator('[data-group-id="transaction"] > div')
        .evaluateAll((nodes) =>
          Array.from(
            new Set(
              nodes.map((node) => {
                const s = getComputedStyle(node);
                return [
                  s.fontFamily,
                  s.fontSize,
                  s.fontWeight,
                  s.lineHeight,
                ].join("|");
              }),
            ),
          ),
        );
      assert.equal(typography.length, 1);
      assert.match(typography[0], /^PingFang.*\|43px\|400\|60px$/);
    }
    const size = await scene.evaluate((e) => [e.offsetWidth, e.offsetHeight]);
    console.log(
      name,
      size,
      await scene.locator("[data-entry-id=transaction-id]").allInnerTexts(),
    );
    const dl = page.waitForEvent("download", { timeout: 30000 });
    await page.getByText("导出 PNG", { exact: true }).click();
    const file = "artifacts/wechat/" + name + ".png";
    await (await dl).saveAs(file);
    const png = await readFile(file);
    assert.deepEqual(
      [png.readUInt32BE(16), png.readUInt32BE(20)],
      size.map((v) => v * scale),
    );
    if (name !== "legacy") assert.deepEqual(size, [1240, 2772]);
  }
  await page.evaluate(async () => {
    const { getDefinition } =
      await import("/src/features/quick-editor/definitions.ts");
    const { createQuickDraft, validateQuickDraft, switchWechatStyle } =
      await import("/src/features/quick-editor/model.ts");
    const d = createQuickDraft("wechat-details");
    d.content = structuredClone(
      getDefinition("wechat-details", "legacy").defaults,
    );
    d.content.fields["merchant.text"] = "旧版样例";
    const old = validateQuickDraft(d);
    if (old.content.style !== "legacy") throw Error("未识别旧草稿");
    const restored = switchWechatStyle(
      switchWechatStyle(old.content, "qr-bill"),
      "legacy",
    );
    if (restored.fields["merchant.text"] !== "旧版样例")
      throw Error("旧草稿未恢复");
  });
  await style("merchant-payment");
  await capture("merchant");
  await style("qr-detail");
  await set("merchant.text", "飞虎神鹰");
  await capture("detail");
  await set("merchant.text", "闫");
  await set("amount.text", "9.00");
  await capture("short");
  await style("qr-bill");
  assert.equal(await input("merchant.text").inputValue(), "闫");
  await set("merchant.text", "Moonlight.");
  await set("amount.text", "11.90");
  await capture("bill");
  await page.getByLabel("显示 申请电子凭证", { exact: true }).uncheck();
  assert.ok(!(await scene.textContent()).includes("申请电子凭证"));
  await style("merchant-payment");
  assert.ok((await scene.textContent()).includes("申请电子凭证"));
  await style("qr-detail");
  assert.equal(await input("merchant.text").inputValue(), "Moonlight.");
  await page
    .locator("input[type=file]")
    .setInputFiles("public/assets/icons/merchanticon1.png");
  await scene.locator('img[src^="blob:"]').waitFor();
  await style("legacy");
  await capture("legacy");
  await saved();
  await page.reload();
  await style("qr-detail");
  await scene.locator('img[src^="blob:"]').waitFor();
  await capture("uploaded", 2);
  await style("qr-bill");
  assert.equal(await scene.locator('img[src^="blob:"]').count(), 0);
  assert.ok(!(await scene.textContent()).includes("申请电子凭证"));
  await page.getByLabel("显示 申请电子凭证", { exact: true }).check();
  await capture("bill3", 3);
  await set("merchant.text", "夏日小店Moon".repeat(15));
  await set("bill.transaction-id.value", "1234567890".repeat(35));
  assert.ok(await scene.evaluate((e) => e.offsetHeight > 2772));
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  assert.ok(
    (await input("bill.transaction-id.value").inputValue()).length < 100,
  );
  await page.getByRole("button", { name: "重做", exact: true }).click();
  assert.equal(
    (await input("bill.transaction-id.value").inputValue()).length,
    350,
  );
  console.log("PASS");
} finally {
  await browser.close();
  await server.close();
}
