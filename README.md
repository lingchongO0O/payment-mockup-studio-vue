# Payment Mockup Studio V2 · Vue 3

一个**本地优先、纯前端的支付页面样机编辑器**。它把可编辑的文本、金额、显隐性、条目顺序与内置视觉素材组合成支付界面预览，并导出为 PNG。本项目是旧 React 项目的独立 Vue 3 重写，保持现有 V2 功能范围与视觉结果，不是后端支付系统。

![编辑器浅色主题：实时预览、模板库和编辑面板](Docs/screenshots/editor.png)

> 仅供界面原型、排版演示和测试数据制作。生成的图片不代表真实交易或支付凭证；项目没有支付能力，也不应被用于伪造交易记录。

## GitHub Pages 部署

仓库包含 GitHub Actions 工作流 `.github/workflows/deploy-pages.yml`。将代码推送到 `chore/initial-vue-project` 分支后会自动运行；也可以在 GitHub 仓库的 **Actions → Deploy to GitHub Pages → Run workflow** 手动触发。

首次部署前，在 GitHub 仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。构建成功后，可从该工作流的部署任务或 **Settings → Pages** 获取站点地址。项目站点通常为 `https://<用户名>.github.io/<仓库名>/`；如果仓库名是 `<用户名>.github.io`，地址则为 `https://<用户名>.github.io/`。

工作流使用 Node.js 22 执行 `npm ci` 和 `npm run build`，再发布 `dist/`，无需把构建产物提交到仓库。当前 Vite 使用相对资源路径，适用于 Pages 项目子目录。

线上站点的草稿和主题偏好保存在访问者当前浏览器的 IndexedDB / localStorage 中，按站点 origin 隔离；它们不会与 `http://127.0.0.1:5190/` 的本地开发数据共享，也不会自动同步到其他设备或浏览器。

## 快速开始

环境：Windows / macOS / Linux，推荐 Node.js 22 LTS。本机实测 Node.js `22.22.3`；Vite 8 要求 Node.js `>=22.12`（或 `^20.19`），不要使用更老的 Node。

```powershell
npm ci
npm run dev
# 打开 http://127.0.0.1:5190/
```

没有改过依赖可用 `npm install`。首次启动会创建独立本地数据库；旧项目目录和旧数据库均不受影响。

### 一键启停脚本（Windows）

项目根目录提供三个可直接双击或在终端运行的入口：`start.cmd`（启动）、`stop.cmd`（结束）、`status.cmd`（查看状态）。等价的 npm 命令是 `npm start`、`npm stop`、`npm run app:status`。

```powershell
npm ci                         # 首次使用先安装依赖
npm start                      # 后台启动并在就绪后打开浏览器
npm start -- --no-browser      # 后台启动，但不打开浏览器
npm run app:status             # 运行中退出码 0；未运行退出码 3
npm stop                       # 结束本脚本托管的开发服务器
```

- **启动**：`start.cmd [--no-browser]` 在后台启动 Vite，轮询到本项目页面真正可用后返回，默认打开 `http://127.0.0.1:5190/`。重复启动只报告已有实例，不会产生第二个服务。
- **结束**：`stop.cmd` 先核对运行记录和进程创建标识，再结束托管进程树并等待端口释放。重复结束是无害的；只结束由本脚本启动并校验通过的实例，不会结束前台 `npm run dev` 或其他占用 5190 的程序，该情况会给出提示。
- **状态与排错**：`status.cmd` 返回 `0`（运行中）、`3`（未运行）或 `1`（异常/记录损坏）。运行状态在 `.runtime/dev-server.json`，Vite 日志在 `.runtime/dev-server.log`（均被 Git 忽略）；启动失败时终端会显示日志末尾。记录损坏时命令会拒绝操作，不猜测、不误杀。
- **数据**：停服务不会清理浏览器数据。草稿和素材保存在该固定地址对应的 IndexedDB；请继续使用 `127.0.0.1:5190`，不要为了“重新开始”随意更改端口。
- **依赖**：需要 Node.js `20.19+`（20.x）或 `22.12+`，以及已安装的 `node_modules`。脚本直接调用项目内的 Vite CLI，使用与 `npm run dev` 相同的 host/端口，并强制 `--strictPort`，端口冲突时明确失败而不会悄悄换端口。

### 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 启动 Vite 开发服务器，端口 5190 |
| `npm start` / `npm stop` | 后台启动 / 安全结束脚本托管的开发服务器 |
| `npm run app:status` | 查看托管服务是否运行 |
| `npm run typecheck` | `vue-tsc --noEmit` 全量检查 `.ts` 与 `.vue` |
| `npm test` | Vitest 纯逻辑单测，9 个文件、49 条用例 |
| `npm run test:browser` | Playwright 端到端验收，默认 Chrome、Edge、Firefox 顺序执行 |
| `npm run build` | 类型检查后生成生产包到 `dist/` |
| `npm run format` | Prettier 写入格式化 |
| `npm run format:check` | 只检查格式 |

浏览器验收首次使用 Firefox 时需要安装 Playwright 对应运行时：

```powershell
npx playwright install firefox
```

Chrome 与 Edge 默认通过 Playwright 的 `channel: chrome / msedge` 调用已安装桌面浏览器。只跑某一个内核：

```powershell
$env:PMS_BROWSER="chrome"; npm run test:browser
$env:PMS_BROWSER="firefox"; npm run test:browser
$env:PMS_BROWSER="chrome,msedge"; npm run test:browser
```

脚本默认自行启动/关闭 `127.0.0.1:5190`；设置 `PMS_BASE_URL` 可复用已有服务。逐内核 JSON、截图、真实下载的 PNG 位于 `artifacts/v2/`（运行产物，不进版本控制）。完整实测结果见 [验收记录](Docs/VALIDATION.md)。

## 已有功能

- **7 套模板**：微信支付成功、微信支付成功夜间版、微信账单详情、支付宝支付成功、支付宝账单详情、通用支付界面、空白演示模板。
- **所见即所得实时预览**：中间画布随编辑即时更新；可缩放、适应窗口、点击预览中的商家头像切换内置头像；浅色/深色主题切换，记住偏好。
- **字段编辑**：状态栏配置、基本信息、交易信息和其他条目。支持文本、多行内容、数字、金额、日期时间、下拉选项、开关等控件；自带内置图片选择器，当前 V2 范围只支持内置头像/插图替换，不提供本地文件上传入口。
- **自定义信息**：基本信息、交易信息和其他条目三组都可添加、改名、编辑多行纯文本、显示/隐藏、上下移动或拖动排序、删除；支持撤销/重做、折叠分组、恢复预置显示顺序。
- **即时校验**：金额、时间、日期、数字上下界、内容长度等有 Zod/业务规则校验；错误输入显示未保存状态并阻止切换模板或导出。
- **本地草稿**：每个模板各保存一份草稿，刷新或关闭后重新打开可恢复最近编辑模板、内容、顺序、显隐状态。保存状态明确区分已保存、未保存、保存中、保存失败和输入无效。
- **可靠性**：保存失败保留编辑并可重试；多标签页版本冲突不覆盖，只允许用户确认后重载新版本；离开页面前有未落盘修改时触发浏览器提示。
- **PNG 导出**：1x / 2x / 3x；使用当前编辑快照离屏渲染，不依赖右侧预览 DOM；拥有资源预检、降级确认、尺寸预算、编码后校验；保存失败时仍可导出当前内存快照。

支付宝账单详情是内容自适应高度模板；其余固定尺寸模板保持设计画布。导出的真实尺寸由场景和倍率决定，例如微信支付成功 1x 为 `1290×2796`，支付宝支付成功 1x 为 `1170×2532`，支付宝账单详情 1x 为 `1240×3452`（默认内容）。

### 范围边界

本项目忠实移植旧项目的 **V2 快速编辑器**，没有移植旧 V1 自由画布设计器和 V1 数据迁移。底层设计文档类型、节点 schema、场景编译和布局常量被 V2 继续使用；V1 的页面、拖拽编排状态库和旧数据表不进入新应用。新旧项目可以并行开发、运行和打开各自的本地数据。

## 技术栈

| 技术 | 在项目中的职责 |
| --- | --- |
| [Vue 3.5](https://vuejs.org/) | 视图框架；单文件组件 SFC、`<script setup lang="ts">`、Composition API。模板只负责声明界面与事件绑定。 |
| [TypeScript 5.9](https://www.typescriptlang.org/) 严格模式 | 模型、字段白名单、业务函数和 `defineProps` 类型；`vue-tsc` 同时检查 SFC 模板类型。 |
| [Vite 8](https://vite.dev/) + `@vitejs/plugin-vue` | 开发服务器、Vue SFC 编译、模块预构建和生产打包；导出模块拆成按需加载的独立 chunk。 |
| 手写 CSS | `src/styles/base.css` 是基础排版，`src/styles/quick-editor.css` 是编辑器布局/主题/响应式；未使用 Tailwind 或 CSS-in-JS。 |
| [Dexie 4](https://dexie.org/) / IndexedDB | 浏览器本地数据库 `payment-mockup-studio-vue`：`drafts`、`assets`、`settings` 三张表；带事务、乐观锁 revision 和本地图片 Blob 存储能力。 |
| [Zod 4](https://zod.dev/) | 草稿、设计文档、节点/属性 schema 与字段白名单的结构校验；数据库读入、命令结果与导出快照均先验证。 |
| [html-to-image 1.11](https://github.com/bubkoo/html-to-image) | 把离屏 Vue 场景 DOM 与内嵌字体编码成 PNG。导出流程先编译场景、加载/降级资源，再生成并校验 PNG。 |
| [Noto Sans SC Variable](https://fontsource.org/fonts/noto-sans-sc)（Fontsource） | 本地打包可选中文字重字体，不依赖外部字体 CDN。 |
| 原生 HTML5 Drag and Drop / Pointer 事件 | 自定义条目、预置行与状态栏图标排序；不引入 `@dnd-kit`。 |
| [Vitest 5](https://vitest.dev/) + `fake-indexeddb` | 纯逻辑、保存竞态、持久化与导出预检测试；默认 Node 环境。另安装 `@vue/test-utils` 供后续组件测试使用。 |
| [Playwright 1.66](https://playwright.dev/) | Chrome、Edge、Firefox 真实浏览器验收、下载、故障注入与进程重启恢复。 |
| Prettier | 统一格式化。 |

**没有使用**：React / React DOM、zustand、@dnd-kit、Tailwind CSS、Pinia、Vue Router。这个应用是单页面，现有 `QuickSession` 业务对象和小型 composable 足以管理状态；不为了“全家桶完整”引入额外状态库或路由。

## 架构与数据流

```text
                       ┌─────────────────────────────────────────────┐
                       │  Vue 视图层                                  │
                       │  App.vue → QuickEditor.vue                   │
                       │          ├─ ContentInput.vue                 │
                       │          ├─ StatusIcons.vue                  │
                       │          └─ QuickSceneRenderer.vue           │
                       │               └─ NodeContent.vue / views/*.vue│
                       └───────────────┬─────────────────────────────┘
                                       │ refs / computed / 事件
                       ┌───────────────▼─────────────────────────────┐
                       │  useQuickEditor.ts（Vue 适配与界面编排）      │
                       └───────┬───────────────────────┬─────────────┘
                               │                       │
              ┌────────────────▼──────────┐   ┌────────▼────────────────┐
              │ 纯 TypeScript 业务核心     │   │ 导出适配                 │
              │ definitions / commands    │   │ quick-export.ts（Vue 离屏） │
              │ QuickHistory / model      │   │ → png.ts                │
              │ scene.ts + editor/layout  │   │ → html-to-image         │
              │ QuickSession              │   └─────────────────────────┘
              └──────┬────────────────────┘
                     │ validate + 乐观锁
              ┌──────▼──────────────────────────┐
              │ SaveCoordinator 800ms / 5s      │
              │ QuickRepository → Dexie → IDB   │
              └─────────────────────────────────┘
```

1. **依赖方向**：视图 → composable → 业务纯模块 → 数据层。`model.ts`、`definitions.ts`、`commands.ts`、`scene.ts`、`session.ts`、`QuickRepository` 不含 Vue 运行时依赖，方便单测与复用。
2. **编辑链路**：表单事件 → composable 维护输入缓冲/焦点与历史 → `QuickSession.change` → `model.ts` Zod 校验 → revision + 1 → `SaveCoordinator.changed`。保存回调在 Dexie 事务中比较 `expectedRevision` 与库内记录，再一起写草稿、素材和最近模板指针。
3. **渲染链路**：草稿内容 + 模板定义 → `compileDocument` 回填固定模板 → `compileQuickScene` 得到节点几何、字体/换行与版面诊断 → `computed(scene)` 驱动 Vue 模板声明式渲染。屏幕预览的缩放只改变外层 CSS `transform`，不改变导出布局。
4. **导出链路**：先用当前内存快照独立编译场景；字体和可见素材预检；有缺失时弹出确认，允许取消或降级；用降级字体重新计算换行与高度；检查诊断、像素预算；Vue `createApp` 挂载离屏 `QuickSceneRenderer` → `nextTick` + 等待图片解码 → `html-to-image` 编码 → 校验 PNG 签名/IHDR → 下载；最后卸载并释放 URL。导出模块动态 import，不阻塞编辑器首屏。

## 目录

```text
payment-mockup-studio-vue/
├─ src/
│  ├─ main.ts / App.vue                 应用入口
│  ├─ composables/useQuickEditor.ts      Vue 表单状态、事件编排、导出交互
│  ├─ features/quick-editor/
│  │  ├─ QuickEditor.vue                编辑器主界面
│  │  ├─ ContentInput.vue / StatusIcons.vue
│  │  ├─ QuickSceneRenderer.vue / SceneTextRow.vue / NodeContent.vue
│  │  ├─ model.ts / definitions.ts       草稿模型、字段/模板白名单元数据
│  │  ├─ commands.ts / session.ts        命令历史、会话、保存重试与冲突
│  │  └─ scene.ts                        草稿 → 可渲染场景与诊断
│  ├─ features/component-registry/      节点样式/内容组件与 views/*.vue
│  ├─ features/editor/layout.ts         文本测量、换行/布局基线
│  ├─ features/export/                  quick-export.ts 与 png.ts
│  ├─ templates/builtins.ts             7 套内置设计模板
│  ├─ database/quick-repository.ts      Dexie 三表与事务保存
│  ├─ services/                         内置/本地素材加载、保存协调器
│  ├─ types/design.ts                   Zod 设计文档 schema 与预算常量
│  └─ styles/                           基础样式与编辑器主题样式
├─ public/assets/                       本地图标、插图与 favicon（随构建发布）
├─ tests/                               9 个 Vitest 单测文件
├─ scripts/verify-v2.mjs                浏览器验收入口
├─ scripts/scenarios/                   5 个场景模块：core/faults/boundaries/resources/reopen
├─ Docs/                                配套文档、验收记录与截图
├─ index.html / vite.config.ts / vitest.config.ts / tsconfig.json
└─ package.json / package-lock.json
```

`src/templates/builtins.ts`、`src/types/design.ts` 等底层模块继承自旧项目并经 Vue 版验证；不是 React 组件，因此可以按需复用或改造。

## 数据与隐私

- 草稿和素材只写入当前站点的浏览器 IndexedDB。新库名为 `payment-mockup-studio-vue`；旧项目默认使用 `payment-mockup-studio`，本项目不读取、不迁移、不覆盖旧库。
- 主题偏好存于 `localStorage` 的 `pms.quick.theme`。
- 应用不包含账号系统、遥测、上传接口或业务后端；字体与素材来自同源静态文件。验收也检查了除 Vite 本地服务外没有外部 HTTP(S) 请求。
- 清理站点数据、使用无痕窗口或更换浏览器/端口/主机名会看到不同的本地数据。当前 V2 只提供内置图片选择；底层本地图片存储能力保留，但界面没有上传入口。
- 本地存储不是备份：清除浏览器数据或存储空间被回收后无法从本应用恢复。重要样机请及时导出 PNG。

## 深入阅读

- [Vue 3 上手指南（面向只会 React 或前端初学者）](Docs/VUE_GUIDE.md)：SFC、ref/computed/watch、React → Vue 对照、真实代码阅读路径与迁移陷阱。
- [优化方案与新项目实现记录](Docs/OPTIMIZATION.md)：旧项目诊断、Vue 重写取舍、实际产物体积、代码组织及后续候选优化。
- [验收记录](Docs/VALIDATION.md)：单测、类型检查、生产构建、三浏览器测试、与旧版像素对照、已知限制。

## 常见问题

**为什么不是 Pinia？** 单页面、单编辑器实例，不需要跨路由全局仓库；表单 UI 编排在 composable，持久化、命令、历史与冲突状态在可单测的 `QuickSession` 和纯类中。若未来加入路由、多页面共享状态，再评估 Pinia。

**为什么导出倍率变大后可能不能导出？** 这是有意资源保护：边长上限 16384 px、总像素上限 40,000,000，另对长图、超长自定义内容做诊断阻止。可降低倍率、缩短内容或减少自定义信息，而不是静默输出坏文件。具体规则在 `src/features/export/png.ts`、`src/types/design.ts` 和 `scene.ts`。

**为什么保存失败时还能导出？** 保存和导出是两条链路。导出明确采用当前内存快照并做资源预检，不把“磁盘失败”当作“当前内容不可用”；界面仍会持续显示保存失败并允许重试，不会错误报告已保存。

**改坏了本地草稿怎么办？** 应用对读入记录做 Zod 校验，损坏记录会拒绝加载并保留原记录；不提供自动重置数据库入口。开发者可在浏览器 DevTools → Application → IndexedDB 检查 `payment-mockup-studio-vue`，或使用无痕窗口隔离测试；不要手动删除仍需保留的浏览器数据。

**这是 React 版换皮吗？** 不是。依赖中没有 React；视图是 `.vue` 单文件组件，生命周期/响应式/模板/离屏导出都使用 Vue API。业务规则和模板数据有意保持框架无关，这是可验证性资产，而不是框架残留。
