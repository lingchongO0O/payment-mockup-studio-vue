import assert from "node:assert/strict";
import { resolve } from "node:path";

/** 五个模板的真实增改、排序、撤销/重做、折叠、刷新持久化和 PNG 下载。 */
export async function runCore({ page, channel, base, artifacts, report }) {
  await page.goto(base + "/");
  await page.locator("[data-save-state=saved]").waitFor();
  assert.equal(await page.locator("[data-template]").count(), 5);
  for (const id of [
    "wechat-success",
    "wechat-success-night",
    "wechat-details",
    "alipay-success",
    "alipay-details",
  ]) {
    await page.locator('[data-template="' + id + '"]').click();
    await page
      .locator('[data-template="' + id + '"][aria-current=page]')
      .waitFor();
    const baseline = await page
      .locator(".quick-scene")
      .evaluate((e) => e.offsetHeight);
    for (const group of ["basic", "transaction", "other"]) {
      const section = page.locator('[data-group="' + group + '"]');
      await section
        .getByRole("button", { name: "＋ 添加信息", exact: true })
        .click();
      const row = section.locator(".quick-entry").last();
      await row.getByLabel("信息名称", { exact: true }).fill(group + "补充");
      await row
        .getByLabel("信息内容", { exact: true })
        .fill("第一行\n第二行 <b>纯文本</b>");
      await row.getByLabel("信息内容", { exact: true }).blur();
      assert.ok(
        (await page.locator(".quick-scene").textContent()).includes(
          group + "补充",
        ),
      );
      await row.getByLabel("显示此信息").uncheck();
      assert.equal(
        (await page.locator(".quick-scene").textContent()).includes(
          group + "补充",
        ),
        false,
      );
      await row.getByLabel("显示此信息").check();
      await section
        .getByRole("button", { name: "＋ 添加信息", exact: true })
        .click();
      const second = section.locator(".quick-entry").last();
      await second.getByLabel("信息名称", { exact: true }).fill("排序");
      await second.getByRole("button", { name: "上移", exact: true }).click();
      assert.equal(
        await section
          .locator(".quick-entry")
          .first()
          .getByLabel("信息名称", { exact: true })
          .inputValue(),
        "排序",
      );
      await section
        .locator(".quick-entry")
        .first()
        .getByRole("button", { name: "删除", exact: true })
        .click();
      await page.getByRole("button", { name: "撤销", exact: true }).click();
      assert.equal(await section.locator(".quick-entry").count(), 2);
      await page.getByRole("button", { name: "重做", exact: true }).click();
      const heading = {
        basic: "基本信息",
        transaction: "交易信息",
        other: "其他条目",
      }[group];
      const toggle = section.getByRole("button", {
        name: new RegExp("^" + heading),
      });
      await toggle.click();
      assert.ok(
        (await page.locator(".quick-scene").textContent()).includes(
          group + "补充",
        ),
      );
      await toggle.click();
    }
    await page.locator("[data-save-state=saved]").waitFor();
    await page.reload();
    await page
      .locator('[data-template="' + id + '"][aria-current=page]')
      .waitFor();
    assert.equal(await page.locator(".quick-entry").count(), 3);
    const entry = {
      id,
      baseline,
      height: await page
        .locator(".quick-scene")
        .evaluate((e) => e.offsetHeight),
      diagnostics: await page.locator(".quick-overflow").allTextContents(),
    };
    // 删除自定义条目，恢复模板默认状态后检查实际下载文件，而不是页面上的 data URL。
    for (const group of ["basic", "transaction", "other"]) {
      const section = page.locator('[data-group="' + group + '"]');
      await section
        .locator(".quick-entry")
        .getByRole("button", { name: "删除", exact: true })
        .click();
    }
    await page.locator("[data-save-state=saved]").waitFor();
    assert.deepEqual(
      await page.locator(".quick-overflow").allTextContents(),
      [],
      id + " default overflow",
    );
    const task = page.waitForEvent("download", { timeout: 120000 });
    await page.getByRole("button", { name: "导出 PNG", exact: true }).click();
    const file = await task;
    const pngPath = resolve(artifacts, channel + "-" + id + "-1x.png");
    await file.saveAs(pngPath);
    const stream = await file.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const png = Buffer.concat(chunks);
    assert.deepEqual(
      [...png.subarray(0, 8)],
      [137, 80, 78, 71, 13, 10, 26, 10],
    );
    assert.equal(png.subarray(12, 16).toString("ascii"), "IHDR");
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    assert.equal(
      width,
      ["alipay-details", "wechat-details"].includes(id)
        ? 1240
        : id === "alipay-success"
          ? 1170
          : 1290,
    );
    assert.ok(height > 0);
    entry.png = {
      file: "artifacts/v2/" + channel + "-" + id + "-1x.png",
      width,
      height,
      bytes: png.length,
    };
    (report.templates ??= []).push(entry);
  }
  report.checks.push(
    "五模板：三组自定义信息增改/显示隐藏/排序/删除/撤销重做/折叠/刷新持久化",
  );
  report.checks.push("五张真实下载 PNG：签名、IHDR、模板固定宽度与像素尺寸");
  const invalid = await page.evaluate(async () => {
    const { createQuickDraft, validateQuickDraft } =
      await import("/src/features/quick-editor/model.ts");
    const draft = createQuickDraft("wechat-success-night");
    draft.geometry = { x: 1 };
    try {
      validateQuickDraft(draft);
      return false;
    } catch {
      return true;
    }
  });
  assert.equal(invalid, true);
  report.checks.push("恢复草稿校验拒绝未知 geometry");
  await page.screenshot({ path: resolve(artifacts, channel + "-editor.png") });
  report.templates = report.templates || [];
}
