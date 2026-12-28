import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { createServer } from "vite";
const server = await createServer({
  server: { host: "127.0.0.1", port: 5294, strictPort: true },
  logLevel: "error",
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
  });
  page.setDefaultTimeout(6000);
  await mkdir("artifacts", { recursive: true });
  await page.goto("http://127.0.0.1:5294/");
  const find = (s) => page.locator(s);
  const input = (id) => find('[id="field-' + id + '"]');
  const target = (id) =>
    find('.quick-scaled [data-field="' + id + '"]').first();
  const button = (name) => page.getByRole("button", { name, exact: true });
  async function locate(id) {
    await target(id).click();
    assert.equal(
      await page.evaluate(() => document.activeElement.id),
      "field-" + id,
    );
    assert.ok(
      await target(id).evaluate((n) => n.classList.contains("field-active")),
    );
  }
  await find("[data-template=wechat-success][aria-current]").waitFor();
  await page.evaluate(() => document.fonts.ready);
  await button("存储检查").click();
  await page.getByText(/可见内置图片加载正常/).waitFor();
  await button("关闭检查结果").click();
  // 在隔离页面只拦截检查期间的静态素材请求。
  await page.evaluate(() => {
    window.savedFetch = window.fetch;
    window.fetch = (url, ...args) =>
      String(url).includes("assets/")
        ? Promise.resolve(new Response(null, { status: 404 }))
        : window.savedFetch(url, ...args);
  });
  await button("存储检查").click();
  await page.getByText(/静态资源加载失败/).waitFor();
  await page.evaluate(() => {
    window.fetch = window.savedFetch;
    delete window.savedFetch;
  });
  await button("关闭检查结果").click();
  await find("[data-group=basic] [aria-expanded]").click();
  await locate("amount.text");
  const amount = input("amount.text");
  await amount.fill("47");
  await button("补齐两位小数").click();
  assert.equal(await amount.inputValue(), "47.00");
  await button("撤销").click();
  assert.equal(await amount.inputValue(), "47");
  await button("重做").click();
  assert.equal(await amount.inputValue(), "47.00");
  await button("恢复基本信息默认值").click();
  assert.notEqual(await amount.inputValue(), "47.00");
  await button("撤销").click();
  assert.equal(await amount.inputValue(), "47.00");
  async function png() {
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 30000 }),
      find(".quick-primary").evaluate((e) => e.click()),
    ]);
    return (await readFile(await download.path())).toString("base64");
  }
  await page.mouse.move(1, 1);
  const before = await png();
  await amount.focus();
  await find(".field-active").first().waitFor();
  const after = await png();
  assert.ok(
    await page.evaluate(
      async (images) => {
        const pixels = await Promise.all(
          images.map(async (data) => {
            const img = new Image();
            img.src = "data:image/png;base64," + data;
            await img.decode();
            const c = document.createElement("canvas");
            c.width = img.width;
            c.height = img.height;
            const ctx = c.getContext("2d");
            ctx.drawImage(img, 0, 0);
            return ctx.getImageData(0, 0, c.width, c.height).data;
          }),
        );
        return (
          pixels[0].length === pixels[1].length &&
          pixels[0].every((v, i) => pixels[1][i] === v)
        );
      },
      [before, after],
    ),
  );
  console.log("PNG pixel comparison passed");
  await find("[data-style=qr-detail]").click();
  await find("[data-style=qr-detail][aria-pressed=true]").waitFor();
  const avatar = find('[data-node-id="merchant-icon"] img');
  const original = await avatar.getAttribute("src");
  await avatar.click();
  assert.notEqual(await avatar.getAttribute("src"), original);
  await find('[data-input="merchant-icon.assetId"] .image-reset').click();
  assert.equal(await avatar.getAttribute("src"), original);
  await find('[aria-label="显示状态栏"]').check();
  await locate("statusbar.time");
  await input("statusbar.time").fill("23:59");
  await find('[data-input="statusbar.time"]').getByText("+1 分钟").click();
  assert.equal(await input("statusbar.time").inputValue(), "00:00");
  await locate("statusbar.battery");
  const previous = await input("statusbar.battery").inputValue();
  const slider = find("input[type=range]");
  await slider.press(previous === "0" ? "End" : "Home");
  assert.notEqual(await input("statusbar.battery").inputValue(), previous);
  await button("撤销").click();
  assert.equal(await input("statusbar.battery").inputValue(), previous);
  await locate("merchant.text");
  const merchant = input("merchant.text");
  const oldName = await merchant.inputValue();
  await find('[data-input="merchant.text"]').getByText("清空").click();
  assert.equal(await merchant.inputValue(), "");
  await button("撤销").click();
  assert.equal(await merchant.inputValue(), oldName);
  await page.screenshot({ path: "artifacts/workbench-light.png" });
  await locate("bill.time.value");
  await locate("amount.text");
  await find("[data-group=basic] button")
    .filter({ hasText: "添加信息" })
    .click();
  const custom = find(".quick-entry textarea").last();
  await custom.fill("自定义");
  await custom.blur();
  await locate((await custom.getAttribute("id")).slice(6));
  await find(".quick-themes button").last().click();
  assert.equal(
    await page.evaluate(() => localStorage.getItem("pms.quick.theme")),
    "dark",
  );
  await page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => a instanceof CSSTransition)
        .map((a) => a.finished),
    );
  });
  await page.screenshot({ path: "artifacts/workbench-dark.png" });
  for (const el of await find("[data-template],[data-style]").all()) {
    await el.click();
    await page.waitForFunction(
      (e) =>
        e.hasAttribute("aria-current") ||
        e.getAttribute("aria-pressed") === "true",
      await el.elementHandle(),
      { timeout: 6000 },
    );
    const missing = await find(".quick-scaled [data-field]").evaluateAll(
      (nodes) =>
        nodes
          .filter((n) => !document.getElementById("field-" + n.dataset.field))
          .map((n) => n.dataset.field),
    );
    assert.deepEqual(
      missing,
      [],
      (await el.textContent()) + JSON.stringify(missing),
    );
  }
  console.log("Workbench PASS");
} finally {
  await browser?.close();
  await server.close();
}
