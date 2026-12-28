import assert from "node:assert/strict";
import { resolve } from "node:path";

/** 边界：内置头像与失败保存期间的内存快照导出、缩放/滚动/窄屏、数据库隔离、导出预算。 */
export async function runBoundaries({
  page,
  channel,
  base,
  artifacts,
  report,
}) {
  // 在真实旧库名中预置哨兵；新应用只能读写 payment-mockup-studio-vue。
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("payment-mockup-studio", 1);
      request.onupgradeneeded = () => {
        const opened = request.result;
        if (!opened.objectStoreNames.contains("settings"))
          opened.createObjectStore("settings", { keyPath: "key" });
        if (!opened.objectStoreNames.contains("assets"))
          opened.createObjectStore("assets", { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("legacy guard open blocked"));
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction(["settings", "assets"], "readwrite");
      tx.objectStore("settings").put({ key: "v2-guard", value: "unchanged" });
      tx.objectStore("assets").put({
        id: "guard",
        marker: "legacy-material",
        bytes: [1, 2, 3],
      });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    window.readLegacy = async () => {
      const opened = await new Promise((resolve, reject) => {
        const request = indexedDB.open("payment-mockup-studio");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const tx = opened.transaction(["settings", "assets"], "readonly");
      const read = (name) =>
        new Promise((resolve, reject) => {
          const request = tx.objectStore(name).getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const result = JSON.stringify({
        settings: await read("settings"),
        assets: await read("assets"),
      });
      opened.close();
      return result;
    };
  });
  const legacy = await page.evaluate(() => window.readLegacy());
  assert.ok(legacy.includes("unchanged") && legacy.includes("legacy-material"));
  await page.goto(base + "/");
  // page.goto 会重新创建 JS 执行环境，哨兵读取函数需在导航后重新安装。
  await page.evaluate(() => {
    window.readLegacy = async () => {
      const opened = await new Promise((resolve, reject) => {
        const request = indexedDB.open("payment-mockup-studio");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const tx = opened.transaction(["settings", "assets"], "readonly");
      const read = (name) =>
        new Promise((resolve, reject) => {
          const request = tx.objectStore(name).getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const result = JSON.stringify({
        settings: await read("settings"),
        assets: await read("assets"),
      });
      opened.close();
      return result;
    };
  });
  await page.locator("[data-template=wechat-details]").click();
  await page
    .locator("[data-template=wechat-details][aria-current=page]")
    .waitFor();
  await page.locator('[data-style="legacy"]').click();
  await page.locator('[data-style="legacy"][aria-pressed=true]').waitFor();
  assert.equal(await page.locator('input[type="file"]').count(), 1);
  const avatars = page
    .getByRole("group", { name: "商家头像", exact: true })
    .getByRole("button");
  assert.equal(await avatars.count(), 5);
  await page.evaluate(() => {
    window.originalPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "drafts") throw new Error("pending-image-save-failure");
      return window.originalPut.apply(this, args);
    };
  });
  await avatars.nth(1).click();
  await page.locator("[data-save-state=error]").waitFor();
  const download = page.waitForEvent("download", { timeout: 120000 });
  await page.getByRole("button", { name: "导出 PNG", exact: true }).click();
  const file = await download;
  const pendingPath = resolve(artifacts, channel + "-pending-image.png");
  await file.saveAs(pendingPath);
  report.boundaries = {
    pendingImage: "artifacts/v2/" + channel + "-pending-image.png",
  };
  await page.screenshot({
    path: resolve(artifacts, channel + "-pending-save.png"),
  });
  report.checks.push(
    "原版支持上传和内置头像；持久化失败时仍能用当前内存头像快照完成导出",
  );
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = window.originalPut;
  });
  await page.getByRole("button", { name: "重试保存", exact: true }).click();
  await page.locator("[data-save-state=saved]").waitFor();
  await page.locator("[data-template=alipay-details]").click();
  await page
    .locator("[data-template=alipay-details][aria-current=page]")
    .waitFor();
  const group = page.locator("[data-group=basic]");
  await group.getByRole("button", { name: "＋ 添加信息" }).click();
  const row = group.locator(".quick-entry").last();
  await row.getByLabel("信息内容", { exact: true }).fill("快照\n".repeat(10));
  await row.getByLabel("信息内容", { exact: true }).blur();
  const oldZoom = await page.locator(".quick-zoom span").innerText();
  await page.getByRole("button", { name: "放大", exact: true }).click();
  assert.notEqual(await page.locator(".quick-zoom span").innerText(), oldZoom);
  await page.locator("[data-template=wechat-details]").click();
  await page
    .locator("[data-template=wechat-details][aria-current=page]")
    .waitFor();
  await page.getByRole("button", { name: "放大", exact: true }).click();
  await page.getByRole("button", { name: "放大", exact: true }).click();
  const scroll = await page.evaluate(() => {
    const form = document.querySelector(".quick-form");
    const preview = document.querySelector(".quick-preview-scroll");
    form.scrollTop = 300;
    const formScroll = form.scrollTop;
    preview.scrollTop = 300;
    return {
      form: formScroll,
      preview: preview.scrollTop,
      top: document.querySelector(".quick-topbar").getBoundingClientRect().top,
    };
  });
  assert.equal(scroll.top, 0);
  assert.ok(scroll.form > 0 && scroll.preview > 0);
  report.boundaries.scroll = scroll;
  await page.setViewportSize({ width: 700, height: 800 });
  await page.locator("[data-template=alipay-details]").click();
  const nav = await page.locator(".quick-tabs").evaluate((element) => ({
    scroll: element.scrollLeft,
    width: element.clientWidth,
    total: element.scrollWidth,
  }));
  assert.ok(nav.total > nav.width);
  report.boundaries.navigation = nav;
  await page.screenshot({ path: resolve(artifacts, channel + "-narrow.png") });
  report.checks.push(
    "缩放只影响屏幕显示；滚动容器独立；窄屏下模板导航可横向滚动",
  );
  const long = await page.evaluate(async () => {
    const { createQuickDraft } =
      await import("/src/features/quick-editor/model.ts");
    const { compileQuickScene } =
      await import("/src/features/quick-editor/scene.ts");
    const { checkExportSize } = await import("/src/features/export/png.ts");
    const draft = createQuickDraft("alipay-details");
    draft.content.customEntries.push({
      id: "budget",
      groupId: "transaction",
      label: "长图",
      value: "行\n".repeat(65),
      visible: true,
    });
    draft.content.listOrder["transaction.custom"].push("budget");
    const scene = compileQuickScene(draft);
    let rejected = false;
    try {
      checkExportSize(scene.width, scene.height, 3);
    } catch {
      rejected = true;
    }
    return { height: scene.height, rejected };
  });
  assert.equal(long.rejected, true);
  report.boundaries.oversize = long;
  report.checks.push("长图 3x 导出超过像素预算时被阻止");
  assert.equal(await page.evaluate(() => window.readLegacy()), legacy);
  const databases = await page.evaluate(async () =>
    (await indexedDB.databases()).map((entry) => entry.name).filter(Boolean),
  );
  assert.ok(databases.includes("payment-mockup-studio-vue"));
  assert.ok(databases.includes("payment-mockup-studio"));
  report.boundaries.databases = databases;
  report.checks.push(
    "新库 payment-mockup-studio-vue 已落盘；旧库 payment-mockup-studio 哨兵记录保持原样",
  );
}
