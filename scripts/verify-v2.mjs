import { chromium, firefox } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createServer } from "vite";
import { runCore } from "./scenarios/core.mjs";
import { runFaults } from "./scenarios/faults.mjs";
import { runBoundaries } from "./scenarios/boundaries.mjs";
import { runResources } from "./scenarios/resources.mjs";
import { runReopen } from "./scenarios/reopen.mjs";

/**
 * Vue 版浏览器验收入口。默认依次在 Chrome、Edge、Firefox 上执行五个场景：
 * core（编辑/重存/真实导出）、faults（校验/冲突/降级/预算）、
 * boundaries（快照/窄屏/隔离）、resources（保存竞态/字体降级）、reopen（结束进程后恢复）。
 * 可用 PMS_BROWSER=chrome|msedge|firefox 或逗号列表只跑指定内核。
 * 默认自行启动 5190 端口的 Vite；设置 PMS_BASE_URL 可复用已启动的同一服务。
 */
const root = process.cwd();
const artifacts = resolve(root, "artifacts/v2");
const requested = (process.env.PMS_BROWSER || "all").toLowerCase();
const channels =
  requested === "all"
    ? ["chrome", "msedge", "firefox"]
    : requested
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
if (!channels.length) throw new Error("PMS_BROWSER 未指定浏览器");
await mkdir(artifacts, { recursive: true });

let server;
let base = process.env.PMS_BASE_URL?.replace(/\/$/, "");
if (!base) {
  server = await createServer({
    root,
    logLevel: "error",
    server: { host: "127.0.0.1", port: 5190, strictPort: true },
  });
  await server.listen();
  base = "http://127.0.0.1:5190";
}
const summary = {
  status: "running",
  base,
  startedAt: new Date().toISOString(),
  engines: [],
};
let failed = false;

function launch(channel) {
  return channel === "firefox"
    ? firefox.launch({ headless: true })
    : chromium.launch({ channel, headless: true });
}

try {
  for (const channel of channels) {
    const report = {
      browser: channel,
      status: "running",
      checks: [],
      errors: [],
      consoleErrors: [],
      remoteRequests: [],
      startedAt: new Date().toISOString(),
    };
    let browser;
    let context;
    try {
      browser = await launch(channel);
      report.version = browser.version();
      context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        acceptDownloads: true,
      });
      context.on("request", (request) => {
        const url = request.url();
        if (/^https?:/i.test(url) && !url.startsWith(base + "/"))
          report.remoteRequests.push(url);
      });
      const page = await context.newPage();
      page.on("pageerror", (error) => report.errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error")
          report.consoleErrors.push(message.text());
      });
      const env = { page, context, channel, base, artifacts, report };
      await runCore(env);
      await runFaults(env);
      await runBoundaries(env);
      await runResources(env);
      await context.close();
      context = undefined;
      await browser.close();
      browser = undefined;
      await runReopen({ channel, base, artifacts, report, launch });
      if (report.errors.length)
        throw new Error("页面未捕获异常：" + report.errors.join(" | "));
      if (report.consoleErrors.length)
        throw new Error(
          "浏览器控制台存在错误：" + report.consoleErrors.join(" | "),
        );
      if (report.remoteRequests.length)
        throw new Error(
          "出现外部网络请求：" + report.remoteRequests.join(", "),
        );
      report.status = "passed";
    } catch (error) {
      failed = true;
      report.status = "failed";
      report.error =
        error instanceof Error ? (error.stack ?? error.message) : String(error);
      await context
        ?.newPage()
        .then((page) =>
          page.screenshot({
            path: resolve(artifacts, channel + "-runner-failure.png"),
          }),
        )
        .catch(() => {});
      process.exitCode = 1;
    } finally {
      await context?.close().catch(() => {});
      await browser?.close().catch(() => {});
      report.finishedAt = new Date().toISOString();
      summary.engines.push({
        browser: channel,
        status: report.status,
        error: report.error,
      });
      await writeFile(
        resolve(artifacts, channel + ".json"),
        JSON.stringify(report, null, 2),
      );
      process.stdout.write(
        channel +
          ": " +
          report.status +
          (report.error ? " " + report.error.split("\n")[0] : "") +
          "\n",
      );
    }
  }
} finally {
  summary.status = failed ? "failed" : "passed";
  summary.finishedAt = new Date().toISOString();
  await writeFile(
    resolve(artifacts, "summary.json"),
    JSON.stringify(summary, null, 2),
  );
  await server?.close();
}
if (failed)
  throw new Error("浏览器验收存在失败项，请查看 artifacts/v2 下的逐内核报告。");
