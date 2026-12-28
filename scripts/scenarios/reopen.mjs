import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, firefox } from "@playwright/test";

/** 独立的持久浏览器配置：关闭所有页面与进程，再打开时验证最近模板、多行内容及隐藏状态。 */
export async function runReopen({ channel, base, artifacts, report }) {
  const engine = channel === "firefox" ? firefox : chromium;
  const profile = resolve(
    process.cwd(),
    ".runtime",
    "v2-reopen-" + channel + "-" + Date.now(),
  );
  const options = {
    headless: true,
    viewport: { width: 1440, height: 950 },
    ...(channel === "firefox" ? {} : { channel }),
  };
  let context;
  try {
    await mkdir(resolve(process.cwd(), ".runtime"), { recursive: true });
    context = await engine.launchPersistentContext(profile, options);
    let page = await context.newPage();
    await page.goto(base + "/");
    await page.locator("[data-save-state=saved]").waitFor();
    await page.locator("[data-template=wechat-success-night]").click();
    await page
      .locator("[data-template=wechat-success-night][aria-current=page]")
      .waitFor();
    const group = page.locator("[data-group=transaction]");
    await group.getByRole("button", { name: "＋ 添加信息" }).click();
    await group.getByLabel("信息名称", { exact: true }).fill("进程恢复");
    await group
      .getByLabel("信息内容", { exact: true })
      .fill("已成功落盘\n多行内容");
    await group.getByLabel("信息内容", { exact: true }).blur();
    await group.getByLabel("显示此信息").uncheck();
    await page.locator("[data-save-state=saved]").waitFor();
    await context.close();
    context = undefined;
    context = await engine.launchPersistentContext(profile, options);
    page = await context.newPage();
    await page.goto(base + "/");
    await page.locator("[data-save-state=saved]").waitFor();
    await page
      .locator("[data-template=wechat-success-night][aria-current=page]")
      .waitFor();
    assert.equal(
      await page.getByLabel("信息名称", { exact: true }).inputValue(),
      "进程恢复",
    );
    assert.equal(
      await page.getByLabel("信息内容", { exact: true }).inputValue(),
      "已成功落盘\n多行内容",
    );
    assert.equal(await page.getByLabel("显示此信息").isChecked(), false);
    report.reopen = { profileClosedAndReopened: true };
    report.checks.push(
      "关闭整个浏览器进程并用同一独立配置重启，最近模板、多行持久内容与隐藏状态全部恢复",
    );
  } finally {
    await context?.close().catch(() => {});
    await rm(profile, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 150,
    }).catch(() => {});
    await writeFile(
      resolve(artifacts, "reopen-" + channel + ".json"),
      JSON.stringify(
        {
          browser: channel,
          status: report.reopen ? "passed" : "failed",
          checks: report.reopen ? ["进程恢复通过"] : [],
        },
        null,
        2,
      ),
    );
  }
}
