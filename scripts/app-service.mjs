#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

/** 项目根目录由脚本位置决定，因此可以从任意当前目录或通过 cmd 快捷入口调用。 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RUNTIME_DIR = path.join(ROOT, ".runtime");
const STATE_FILE = path.join(RUNTIME_DIR, "dev-server.json");
const LOG_FILE = path.join(RUNTIME_DIR, "dev-server.log");
const VITE_CLI = path.join(ROOT, "node_modules", "vite", "bin", "vite.js");
const STARTUP_TIMEOUT_MS = 30_000;
const PROCESS_TIMEOUT_MS = 8_000;
const PORT_RELEASE_TIMEOUT_MS = 5_000;
const IS_WINDOWS = process.platform === "win32";

function readProjectConfig() {
  const packageJson = JSON.parse(
    readFileSync(path.join(ROOT, "package.json"), "utf8"),
  );
  const devScript = packageJson.scripts?.dev;
  if (typeof devScript !== "string" || !devScript.includes("vite")) {
    throw new Error("package.json 缺少使用 Vite 的 dev 脚本");
  }

  const readOption = (name, fallback) => {
    const match = devScript.match(
      new RegExp(`--${name}(?:=|\\s+)(?:"([^"]+)"|\'([^\']+)\'|([^\\s"\']+))`),
    );
    return match?.slice(1).find(Boolean) ?? fallback;
  };
  const host = readOption("host", "127.0.0.1");
  const port = Number(readOption("port", "5190"));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`dev 脚本中的端口无效：${port}`);
  }
  const displayHost = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;
  const urlHost = displayHost.includes(":") ? `[${displayHost}]` : displayHost;
  return { host, port, url: `http://${urlHost}:${port}/` };
}

let config;
try {
  config = readProjectConfig();
} catch (error) {
  console.error(`[PMS] 无法读取项目配置：${error.message}`);
  process.exit(1);
}
const { host: HOST, port: PORT, url: APP_URL } = config;

function say(message) {
  console.log(`[PMS] ${message}`);
}

function sayError(message) {
  console.error(`[PMS] ${message}`);
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function printUsage() {
  console.log(
    [
      "Payment Mockup Studio 启停脚本",
      "",
      "用法：node scripts/app-service.mjs <命令> [选项]",
      "  start [--no-browser]  后台启动 Vite，等待页面就绪后返回（默认打开浏览器）",
      "  stop                  只结束由本脚本启动并校验通过的开发服务器进程树",
      "  status                查看托管服务状态（运行中返回 0，未运行返回 3）",
    ].join("\n"),
  );
}

function nodeVersionIsSupported() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  return (
    (major === 20 && minor >= 19) ||
    (major >= 22 && (major > 22 || minor >= 12))
  );
}

function readState() {
  if (!existsSync(STATE_FILE)) return { state: null, error: null };
  try {
    const state = JSON.parse(readFileSync(STATE_FILE, "utf8"));
    if (
      !state ||
      typeof state !== "object" ||
      !Number.isInteger(state.pid) ||
      state.pid <= 0
    ) {
      throw new Error("缺少有效的 pid");
    }
    return { state, error: null };
  } catch (error) {
    return { state: null, error };
  }
}

function stateIsWellFormed(state) {
  const normalize = (value) => {
    const resolved = path.resolve(value);
    return IS_WINDOWS ? resolved.toLowerCase() : resolved;
  };
  return (
    typeof state.pidStartTime === "string" &&
    state.pidStartTime.length > 0 &&
    typeof state.projectRoot === "string" &&
    normalize(state.projectRoot) === normalize(ROOT) &&
    Number.isInteger(state.port) &&
    state.port >= 1 &&
    state.port <= 65535
  );
}

function saveState(state) {
  mkdirSync(RUNTIME_DIR, { recursive: true });
  const temporaryFile = `${STATE_FILE}.${process.pid}.tmp`;
  writeFileSync(temporaryFile, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  renameSync(temporaryFile, STATE_FILE);
}

function clearState() {
  rmSync(STATE_FILE, { force: true });
}

function reportBrokenState(error) {
  sayError(`无法读取运行状态文件 ${STATE_FILE}：${error.message}`);
  sayError(
    "为安全起见没有启动或结束任何进程。请确认没有由本脚本管理的服务后，手动删除该状态文件并重试。",
  );
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
  } catch (error) {
    return error?.code === "EPERM";
  }
  if (process.platform === "linux") {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const processState = stat
        .slice(stat.lastIndexOf(")") + 2)
        .trim()
        .split(/\s+/)[0];
      if (processState === "Z") return false;
    } catch {
      // kill(pid, 0) 已成功；读不到 stat 时保守地认为进程仍存在。
    }
  }
  return true;
}

/** 记录进程创建标识，结束前再次核对，避免 PID 被系统复用后误结束无关进程。 */
function getProcessStartToken(pid) {
  if (!isProcessAlive(pid)) return null;
  if (IS_WINDOWS) {
    const command = `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime().ToString('o')`;
    const result = spawnSync(
      "powershell.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command],
      { encoding: "utf8", windowsHide: true, timeout: 10_000 },
    );
    if (result.status !== 0) return null;
    return result.stdout.trim() || null;
  }
  if (process.platform === "linux") {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const fields = stat
        .slice(stat.lastIndexOf(")") + 2)
        .trim()
        .split(/\s+/);
      if (fields[0] === "Z") return null;
      return fields[19] ? `linux:${fields[19]}` : null;
    } catch {
      return null;
    }
  }
  const result = spawnSync("ps", ["-p", String(pid), "-o", "lstart="], {
    encoding: "utf8",
    timeout: 5_000,
  });
  const started = result.stdout.trim();
  return result.status === 0 && started ? `ps:${started}` : null;
}

function stateMatchesProcess(state) {
  return (
    stateIsWellFormed(state) &&
    isProcessAlive(state.pid) &&
    getProcessStartToken(state.pid) === state.pidStartTime
  );
}

function probePort(host, port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    server.unref();
    server.once("error", (error) => finish({ free: false, error }));
    server.listen({ host, port, exclusive: true }, () => {
      server.close(() => finish({ free: true, error: null }));
    });
  });
}

/** 除 HTTP 状态外还核对页面标记，避免把恰好占用端口的其他服务当成本项目。 */
function isAppReady(timeoutMs = 1_500) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ready) => {
      if (settled) return;
      settled = true;
      resolve(ready);
    };
    const request = http.get(
      APP_URL,
      {
        agent: false,
        timeout: timeoutMs,
        headers: { accept: "text/html", connection: "close" },
      },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
          if (body.length > 131_072) {
            request.destroy();
            finish(false);
          }
        });
        response.on("end", () => {
          finish(
            response.statusCode === 200 &&
              body.includes('id="app"') &&
              body.includes("Payment Mockup Studio"),
          );
        });
        response.on("error", () => finish(false));
      },
    );
    request.on("timeout", () => request.destroy());
    request.on("error", () => finish(false));
  });
}

async function waitForApp(timeoutMs, stillStarting = () => true) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!stillStarting()) return false;
    if (await isAppReady()) return true;
    await sleep(250);
  }
  return false;
}

function readLogTail(maxCharacters = 4_000) {
  try {
    const text = readFileSync(LOG_FILE, "utf8")
      .replace(new RegExp("\\u001b\\[[0-9;]*[A-Za-z]", "g"), "")
      .trimEnd();
    if (!text) return "";
    return text.length > maxCharacters
      ? `…\n${text.slice(-maxCharacters)}`
      : text;
  } catch {
    return "";
  }
}

function printLogTail() {
  const tail = readLogTail();
  sayError(`------ 启动日志（${LOG_FILE}）末尾 ------`);
  console.error(tail || "（日志为空）");
  sayError("------ 日志结束 ------");
}

function openBrowser(url) {
  if (IS_WINDOWS) {
    // 同步等待“发出打开请求”并检查结果，避免启动命令退出后丢失错误。
    const command = `Start-Process '${url.replaceAll("'", "''")}'`;
    const result = spawnSync(
      "powershell.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command],
      { encoding: "utf8", windowsHide: true, timeout: 15_000 },
    );
    if (result.error || result.status !== 0) {
      const detail =
        result.error?.message ||
        result.stderr?.trim() ||
        `PowerShell 退出码 ${result.status}`;
      sayError(`无法自动打开浏览器（${detail}），请手动访问 ${url}`);
    }
    return;
  }
  const command = process.platform === "darwin" ? "open" : "xdg-open";
  try {
    const child = spawn(command, [url], {
      detached: true,
      stdio: "ignore",
    });
    child.once("error", (error) => {
      sayError(`无法自动打开浏览器（${error.message}），请手动访问 ${url}`);
    });
    child.unref();
  } catch (error) {
    sayError(`无法自动打开浏览器（${error.message}），请手动访问 ${url}`);
  }
}

function spawnServer() {
  mkdirSync(RUNTIME_DIR, { recursive: true });
  const logDescriptor = openSync(LOG_FILE, "w");
  try {
    // 直接启动 Vite，使用与 npm run dev 相同的 host/port。
    // 经 npm/cmd 间接启动时，其输出不会写入继承的日志文件；直启可保留就绪与错误日志，
    // 并且记录的 PID 就是实际服务器进程，便于可靠地结束整个进程树。
    const child = spawn(
      process.execPath,
      [VITE_CLI, "--host", HOST, "--port", String(PORT), "--strictPort"],
      {
        cwd: ROOT,
        detached: true,
        env: { ...process.env, FORCE_COLOR: "0" },
        stdio: ["ignore", logDescriptor, logDescriptor],
        windowsHide: true,
      },
    );
    // 让 dev server 独立于启动命令；否则父 Node 进程即使已设置退出码也会继续等待子进程。
    child.unref();
    return child;
  } finally {
    closeSync(logDescriptor);
  }
}

function signalProcessTree(pid, signal) {
  try {
    process.kill(-pid, signal);
  } catch (error) {
    if (error?.code === "ESRCH") return;
    try {
      process.kill(pid, signal);
    } catch {
      // 进程可能刚刚自行退出；由调用方通过存活检查确认。
    }
  }
}

async function waitUntilGone(pid, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true;
    await sleep(150);
  }
  return !isProcessAlive(pid);
}

async function terminateProcessTree(pid) {
  if (IS_WINDOWS) {
    spawnSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 15_000,
    });
    return waitUntilGone(pid, PROCESS_TIMEOUT_MS);
  }
  signalProcessTree(pid, "SIGTERM");
  if (await waitUntilGone(pid, PROCESS_TIMEOUT_MS)) return true;
  signalProcessTree(pid, "SIGKILL");
  return waitUntilGone(pid, 3_000);
}

async function waitForPortRelease(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const probe = await probePort(HOST, port);
    if (probe.free) return true;
    if (probe.error?.code !== "EADDRINUSE") return false;
    await sleep(200);
  }
  return false;
}

async function reportUnmanagedPort(port = PORT) {
  const probe = await probePort(HOST, port);
  if (probe.free) return;
  if (probe.error?.code !== "EADDRINUSE") {
    sayError(`无法检查端口 ${port}：${probe.error?.message}`);
    return;
  }
  if (port === PORT && (await isAppReady())) {
    say(
      `注意：${APP_URL} 仍有服务在响应，但它不是由启停脚本托管的实例（例如前台运行 npm run dev）；结束脚本不会结束它。`,
    );
  } else {
    say(
      `注意：端口 ${port} 当前仍被其他程序占用；结束脚本不会结束非托管进程。`,
    );
  }
}

async function start({ noBrowser }) {
  if (!nodeVersionIsSupported()) {
    sayError(
      `当前 Node.js ${process.versions.node} 不受支持。请使用 Node.js 20.19+ 或 22.12+（推荐 22 LTS）。`,
    );
    return 1;
  }
  if (!existsSync(VITE_CLI)) {
    sayError(
      "未找到项目依赖。请先在项目根目录执行 npm ci，再重新运行启动脚本。",
    );
    return 1;
  }

  const loaded = readState();
  if (loaded.error) {
    reportBrokenState(loaded.error);
    return 1;
  }
  if (loaded.state) {
    const previous = loaded.state;
    if (!stateIsWellFormed(previous)) {
      reportBrokenState(new Error("状态字段缺失或不属于当前项目"));
      return 1;
    }
    if (stateMatchesProcess(previous)) {
      if (await isAppReady()) {
        say(`开发服务器已在运行：${APP_URL}（PID ${previous.pid}）`);
        say(`日志文件：${LOG_FILE}`);
        if (!noBrowser) openBrowser(APP_URL);
        return 0;
      }
      if (previous.status === "starting" && (await waitForApp(10_000))) {
        say(`开发服务器已在运行：${APP_URL}（PID ${previous.pid}）`);
        if (!noBrowser) openBrowser(APP_URL);
        return 0;
      }
      sayError(
        `记录的进程 PID ${previous.pid} 仍在，但 ${APP_URL} 未返回本项目页面。`,
      );
      sayError(
        "请先运行结束脚本，再重新启动；不会重复启动或结束未经确认的进程。",
      );
      return 1;
    }
    say("发现已失效的运行记录，正在清理后继续。");
    clearState();
  }

  const portProbe = await probePort(HOST, PORT);
  if (!portProbe.free) {
    if (portProbe.error?.code === "EADDRINUSE") {
      if (await isAppReady()) {
        sayError(
          `端口 ${PORT} 上已有本项目页面，但它不是由启停脚本启动的（可能正在前台运行 npm run dev）。`,
        );
        sayError(
          "请在该终端按 Ctrl+C 结束它，或直接使用该地址；启动脚本不会结束或重复托管它。",
        );
      } else {
        sayError(
          `端口 ${PORT} 已被其他程序占用。请先释放端口，再重新运行启动脚本。`,
        );
      }
    } else {
      sayError(`无法检查 ${HOST}:${PORT}：${portProbe.error?.message}`);
    }
    return 1;
  }

  let child;
  try {
    child = spawnServer();
  } catch (error) {
    sayError(`无法启动开发服务器：${error.message}`);
    return 1;
  }
  const exitInfo = { exited: false, code: null, signal: null, error: null };
  child.once("exit", (code, signal) => {
    exitInfo.exited = true;
    exitInfo.code = code;
    exitInfo.signal = signal;
  });
  child.once("error", (error) => {
    exitInfo.error = error;
  });
  await new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    child.once("spawn", done);
    child.once("error", done);
  });
  if (exitInfo.error || !child.pid) {
    sayError(
      `无法启动开发服务器：${exitInfo.error?.message || "子进程没有 PID"}`,
    );
    if (exitInfo.error) printLogTail();
    return 1;
  }
  const pid = child.pid;
  let pidStartTime = null;
  for (let attempt = 0; attempt < 5 && !pidStartTime; attempt += 1) {
    pidStartTime = getProcessStartToken(pid);
    if (!pidStartTime) await sleep(100);
  }
  const state = {
    version: 1,
    pid,
    pidStartTime,
    projectRoot: ROOT,
    host: HOST,
    port: PORT,
    url: APP_URL,
    status: "starting",
    startedAt: new Date().toISOString(),
    readyAt: null,
    logFile: ".runtime/dev-server.log",
  };
  if (!pidStartTime) {
    await terminateProcessTree(pid);
    sayError("无法记录新进程的创建标识，已放弃启动并清理子进程。");
    printLogTail();
    return 1;
  }
  try {
    saveState(state);
  } catch (error) {
    await terminateProcessTree(pid);
    sayError(`无法写入运行状态文件：${error.message}`);
    return 1;
  }

  const ready = await waitForApp(
    STARTUP_TIMEOUT_MS,
    () => !exitInfo.exited && !exitInfo.error,
  );
  if (!ready) {
    await terminateProcessTree(pid);
    clearState();
    if (exitInfo.error) {
      sayError(`开发服务器启动失败：${exitInfo.error.message}`);
    } else if (exitInfo.exited) {
      const detail = exitInfo.signal
        ? `signal ${exitInfo.signal}`
        : `exit code ${exitInfo.code}`;
      sayError(`开发服务器提前退出（${detail}），尚未就绪。`);
    } else {
      sayError(
        `启动超时：${STARTUP_TIMEOUT_MS / 1000} 秒内 ${APP_URL} 未就绪，已结束本次启动的进程树。`,
      );
    }
    printLogTail();
    return 1;
  }
  state.status = "running";
  state.readyAt = new Date().toISOString();
  try {
    saveState(state);
  } catch (error) {
    await terminateProcessTree(pid);
    clearState();
    sayError(`无法保存运行状态：${error.message}，已结束刚启动的进程树。`);
    return 1;
  }
  say(`开发服务器已启动：${APP_URL}`);
  say(`PID ${pid}；日志文件：${LOG_FILE}`);
  say("再次运行启动脚本不会重复启动；需要关闭时请运行结束脚本。");
  if (!noBrowser) openBrowser(APP_URL);
  return 0;
}

async function stop() {
  const loaded = readState();
  if (loaded.error) {
    reportBrokenState(loaded.error);
    return 1;
  }
  if (!loaded.state) {
    say("开发服务器未运行（没有找到脚本启动的实例）。");
    await reportUnmanagedPort();
    return 0;
  }
  const state = loaded.state;
  if (!stateIsWellFormed(state)) {
    reportBrokenState(new Error("状态字段缺失或不属于当前项目"));
    return 1;
  }
  if (!isProcessAlive(state.pid)) {
    clearState();
    say("开发服务器未运行；已清理失效的运行记录。");
    await reportUnmanagedPort(state.port);
    return 0;
  }
  if (getProcessStartToken(state.pid) !== state.pidStartTime) {
    clearState();
    say("记录中的 PID 已被其他进程复用；已清理失效记录，没有结束任何进程。");
    await reportUnmanagedPort(state.port);
    return 0;
  }

  say(`正在结束开发服务器进程树（PID ${state.pid}）…`);
  const terminated = await terminateProcessTree(state.pid);
  if (!terminated && isProcessAlive(state.pid)) {
    sayError(`未能结束 PID ${state.pid}。运行状态已保留，请检查权限后重试。`);
    return 1;
  }
  const portReleased = await waitForPortRelease(
    state.port,
    PORT_RELEASE_TIMEOUT_MS,
  );
  clearState();
  if (!portReleased) {
    sayError(
      `已结束托管的进程 PID ${state.pid}，但端口 ${state.port} 仍未释放；可能有不属于本脚本的其他进程占用该端口。`,
    );
    return 1;
  }
  say(`开发服务器已结束（PID ${state.pid}），端口 ${state.port} 已释放。`);
  say(`日志保留在：${LOG_FILE}`);
  return 0;
}

async function status() {
  const loaded = readState();
  if (loaded.error) {
    reportBrokenState(loaded.error);
    return 1;
  }
  if (!loaded.state) {
    say("状态：未运行（没有托管的开发服务器）。");
    await reportUnmanagedPort();
    return 3;
  }
  const state = loaded.state;
  if (!stateIsWellFormed(state)) {
    reportBrokenState(new Error("状态字段缺失或不属于当前项目"));
    return 1;
  }
  if (!stateMatchesProcess(state)) {
    say("状态：未运行（发现已失效的运行记录；下次启动或结束时会清理）。");
    await reportUnmanagedPort(state.port);
    return 3;
  }
  if (await isAppReady()) {
    say(`状态：运行中；地址：${state.url}；PID ${state.pid}`);
    say(`日志文件：${LOG_FILE}`);
    return 0;
  }
  sayError(
    `状态：进程 PID ${state.pid} 存在，但 ${APP_URL} 未返回本项目页面。`,
  );
  sayError("请运行结束脚本后再重新启动。");
  return 1;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (
    !command ||
    command === "--help" ||
    command === "-h" ||
    command === "help"
  ) {
    printUsage();
    return command ? 0 : 1;
  }
  if (command === "start") {
    const unknown = args.filter((argument) => argument !== "--no-browser");
    if (unknown.length > 0) {
      sayError(`start 不支持参数：${unknown.join(" ")}`);
      printUsage();
      return 1;
    }
    return start({ noBrowser: args.includes("--no-browser") });
  }
  if (command === "stop" || command === "status") {
    if (args.length > 0) {
      sayError(`${command} 不接受参数：${args.join(" ")}`);
      printUsage();
      return 1;
    }
    return command === "stop" ? stop() : status();
  }
  sayError(`未知命令：${command}`);
  printUsage();
  return 1;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    sayError(`执行失败：${error?.stack || error}`);
    process.exitCode = 1;
  });
