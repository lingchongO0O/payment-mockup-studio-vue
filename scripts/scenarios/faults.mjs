import assert from "node:assert/strict";

/** 故障注入：无效输入、磁盘失败、跨标签页冲突、降级确认、超预算与编码失败。 */
export async function runFaults({ page, context, base, report }) {
  await page.goto(base + "/");
  await page.locator('[data-template="wechat-success"]').click();
  await page
    .locator('[data-template="wechat-success"][aria-current=page]')
    .waitFor();
  await page.locator("[data-save-state=saved]").waitFor();
  const amount = page.getByLabel("支付金额 · 内容", { exact: true });
  await amount.fill("12.");
  await page
    .getByRole("button", { name: "微信支付成功 · 夜间", exact: true })
    .click();
  assert.equal(
    await page
      .locator("[data-template=wechat-success]")
      .getAttribute("aria-current"),
    "page",
  );
  assert.ok(await page.locator("[data-save-state=invalid]").count());
  await amount.fill("12.34");
  await amount.blur();
  await page.locator("[data-save-state=saved]").waitFor();
  report.checks.push("非法金额阻止切换且绝不报告已保存");
  await page.evaluate(() => {
    window.originalPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "drafts") throw new Error("injected disk full");
      return window.originalPut.apply(this, args);
    };
  });
  await amount.fill("20.00");
  await amount.blur();
  await page.locator("[data-save-state=error]").waitFor();
  await page.locator("[data-template=wechat-success-night]").click();
  assert.equal(
    await page
      .locator("[data-template=wechat-success]")
      .getAttribute("aria-current"),
    "page",
  );
  assert.equal(await amount.inputValue(), "20.00");
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = window.originalPut;
  });
  await page.getByRole("button", { name: "重试保存", exact: true }).click();
  await page.locator("[data-save-state=saved]").waitFor();
  report.checks.push("写入失败保留编辑并阻止切换；恢复后重试保存成功");
  const second = await context.newPage();
  try {
    await second.goto(base + "/");
    await second.locator("[data-save-state=saved]").waitFor();
    await amount.fill("21.00");
    await amount.blur();
    await page.locator("[data-save-state=saved]").waitFor();
    await second.getByLabel("支付金额 · 内容", { exact: true }).fill("22.00");
    await second.getByLabel("支付金额 · 内容", { exact: true }).blur();
    await second.locator("[data-save-state=error]").waitFor();
    assert.ok(
      (await second.locator(".quick-notice").innerText()).includes("冲突"),
    );
    await second
      .getByRole("button", { name: "重新加载另一标签页版本" })
      .click();
    await second
      .getByRole("button", { name: "确认重新加载", exact: true })
      .click();
    await second.locator("[data-save-state=saved]").waitFor();
    assert.equal(
      await second.getByLabel("支付金额 · 内容", { exact: true }).inputValue(),
      "21.00",
    );
    report.checks.push("跨标签页冲突拒绝覆盖，明确重载后恢复新版本");
  } finally {
    await second.close();
  }
  const technical = await page.evaluate(async () => {
    const { createQuickDraft } =
      await import("/src/features/quick-editor/model.ts");
    const { compileQuickScene } =
      await import("/src/features/quick-editor/scene.ts");
    const { exportQuickPNG } =
      await import("/src/features/export/quick-export.ts");
    const { loadBuiltinAsset } =
      await import("/src/services/builtin-assets.ts");
    const load = async (ref) => (await loadBuiltinAsset(ref.id)).blob;
    const results = [];
    for (const id of [
      "wechat-success",
      "wechat-success-night",
      "wechat-details",
      "alipay-success",
      "alipay-details",
    ]) {
      for (const scale of [2, 3]) {
        const draft = createQuickDraft(id);
        const blob = await exportQuickPNG({
          snapshot: draft,
          scale,
          loadAsset: load,
          confirmDegradation: async () => true,
          onStatus: () => {},
        });
        const view = new DataView(await blob.arrayBuffer());
        results.push({
          id,
          scale,
          width: view.getUint32(16),
          height: view.getUint32(20),
          bytes: blob.size,
        });
      }
    }
    const draft = createQuickDraft("wechat-success");
    let confirmations = 0;
    const cancelled = await exportQuickPNG({
      snapshot: draft,
      scale: 1,
      loadAsset: async () => {
        throw new Error("resource failed");
      },
      confirmDegradation: async () => {
        confirmations++;
        return false;
      },
      onStatus: () => {},
    });
    if (cancelled !== null || !confirmations)
      throw new Error("resource cancel broken");
    const degraded = await exportQuickPNG({
      snapshot: draft,
      scale: 1,
      loadAsset: async () => {
        throw new Error("resource failed");
      },
      confirmDegradation: async () => true,
      onStatus: () => {},
    });
    if (!degraded?.size) throw new Error("degrade broken");
    const long = createQuickDraft("wechat-success-night");
    long.content.customEntries.push({
      id: "long",
      groupId: "basic",
      label: "长文",
      value: "行\n".repeat(200),
      visible: true,
    });
    long.content.listOrder["basic.custom"].push("long");
    if (!compileQuickScene(long).diagnostics.length)
      throw new Error("overflow not located");
    let rejected = false;
    try {
      await exportQuickPNG({
        snapshot: long,
        scale: 1,
        loadAsset: load,
        confirmDegradation: async () => true,
        onStatus: () => {},
      });
    } catch {
      rejected = true;
    }
    if (!rejected) throw new Error("overflow allowed");
    const canvasBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback) {
      callback(null);
    };
    let failed = false;
    try {
      await exportQuickPNG({
        snapshot: createQuickDraft("wechat-success-night"),
        scale: 1,
        loadAsset: load,
        confirmDegradation: async () => true,
        onStatus: () => {},
      });
    } catch {
      failed = true;
    } finally {
      HTMLCanvasElement.prototype.toBlob = canvasBlob;
    }
    if (!failed) throw new Error("encoding failure allowed");
    return {
      results,
      resourceCancel: true,
      resourceDegrade: true,
      overflowBlocked: true,
      encodingFailure: true,
    };
  });
  assert.equal(technical.results.length, 10);
  for (const item of technical.results)
    assert.ok(item.width > 0 && item.height > 0 && item.bytes > 0);
  report.faults = technical;
  report.checks.push("五模板 2x/3x 共 10 张离屏导出读取真实 IHDR 尺寸");
  report.checks.push("资源缺失可取消或确认降级；超长溢出与编码失败均拒绝导出");
}
