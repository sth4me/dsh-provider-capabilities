# 验证记录 — DSH 模型发现增强

本文件区分**自动化测试**、**真实 DSH 集成检查**与验证边界。记录只描述可复现的受测环境类型和结果，不包含任何用户实例的 provider 名称、地址、模型清单或配置状态。

## v0.3.3 升级复验：DSH `0.4.0-alpha.2`（原生 UI + 真实 Host）

**升级面核对**：运行时 `Runtime.getVersion` 返回 `0.4.0-alpha.2`。查阅该安装自带的 `docs/upgrade-guide/README.md` 中 `v0.4.0-alpha.2` 一节；列出的变更涉及 `ctx.agents`、自定义 Web 组合的命令定义顺序、Conversation 滚动标记、`std:timer` 服务键、CUA helper 构建、Workspace Files 坐标、forge 子服务、输入触发器、PTC 运行时、会话搜索、fork 事件、团队默认值与会话停止请求。本插件使用的 `configEditor`、`credentials`、`settings`、`configForms`、`plugins.bundle.config` / `plugins.row.config` 与原生 `llm-pi-ai` 供应商/模型配置均未被这些条目改名或移除；定时器是进程内 `setTimeout` / `setInterval`，不注入 `timer`，不调用 `ctx.timer`。因此不需要迁移代码；仍以黑盒实测确认。

**运行实例只读检查**：升级后的桌面实例中，插件安装版本为 `dsh-provider-capabilities@0.3.2`、`enabled: true`、bundle 无 error；Host `Config.listConfigs` 返回该插件 `status: "schema"`；Client `Slots.listSubTree({root:"plugins.bundle.config"})` 的 occupants 中存在 `key: "dsh-provider-capabilities"`、`active: true`。没有改动用户正式 profile 的设置值。

**受测对象**：使用 v0.3.2 发布提交 `7abb440` 的最终 `npm pack` 产物（15 个文件，含 `client.js` 与锁定范围的 `package.json`），以及 npm 公开的 `@deepseek-ai/dsh@0.4.0-alpha.2`。通过 alpha2 自己的 CLI 安装到新的隔离 `DSH_HOME/profiles/web`，等待进程退出 0；`dsh.profile.bundles` 自动包含 `dsh-provider-capabilities`，隔离 profile 安装版本为 `0.3.2`，`client.js` 存在。v0.3.3 只更新版本号、验证文档与市场条目，运行代码和默认值不变。

**原生配置 UI 实测**：启动该 alpha2 安装的真实 Web Host，用独立无界面 Chromium 内核浏览器操作临时 profile：

- 原生插件页点开 **DSH 模型发现增强** 卡片，不点击额外标签或组件行，默认详情页即直接出现配置卡片；界面显示插件版本 `0.3.2`，组件为运行中。该次实际页面不包含真实供应商或密钥。
- 初始策略 `add`，三个选项为 `add` / `fill` / `mirror`；周期 `type=number`、`min=5`、`max=30`、`step=1`，值 `30`，Save 禁用。
- 周期输入 `4`：Save 保持禁用并显示 5–30 整数提示，没有提交非法值。
- 选择 `fill` / 周期 `15` 并保存：回执「已保存。DSH 正在应用新配置」，控件更新为 `fill/15` 且 Save 再次禁用；隔离 profile 的原生 `cordis.patch.yml` 确认写入 `strategy: fill`、`intervalMinutes: 15`。
- 恢复 `add/30` 保存成功，同样收到接受回执；页面 console error / page error 为空，无真实上游请求。

**真实 Host 自动发现实测**：在同一 alpha2 隔离 profile 中，用原生 `llm-pi-ai` 的 `providers` 配置加入只指向本地受控合成目录的探测供应商，模型初始值为手填 `name: Manual Name`、`reasoningEfforts: false`、`maxTokens: 4321`。重启该版本真实 Host 后：

- 合成 HTTP 服务只收到 **1 次** GET（`/v1/models`），插件没有重复轮询请求。
- 原生 profile 中既有模型保留全部手填值（名称仍是 `Manual Name`，`reasoningEfforts: false`、`maxTokens: 4321` 未被覆盖）；缺失的 `contextWindow` 补为 `222222`，`input` 补为 `[text,image]`。
- 追加目录新增的模型，名称 `Probe New`、`contextWindow: 123456`、`input:[text,image]`、`reasoningEfforts:{low:low, high:high, max:max}`；该新模型块**没有 `maxTokens`**。
- 已有名称未被上游 `display_name` 覆盖，原生配置写入成功；未连接任何真实模型上游。验证后临时目录与进程清理。

**测试**：v0.3.3 `npm test` → **31 项通过、0 失败**。结论：在当前 `0.4.0-alpha.2` 升级上，原生设置 UI 与 Host 自动发现两项功能均正常。

## v0.3.2 最低支持版本实测：`0.3.0-rc.1`（UI + Host）

**为什么收紧范围**：此前范围沿用 v0.2.x 的旧版 Host 写回结果，而 v0.3.x 才增加原生配置 UI。公开 npm 版本列表中 `0.3.0` 的最低 RC 是 `0.3.0-rc.1`；按完整功能把它作为最低要求，不再把仅有 Host 结果的更早版本当作当前下界。

**受测对象与方法**：v0.3.2 最终候选包（`npm pack`，含 `client.js`，声明 `engines.dsh = >=0.3.0-rc.1 <0.5.0-0`）经 npm 公开的 `@deepseek-ai/dsh@0.3.0-rc.1` 自带 CLI，安装到该版本独立的隔离 `DSH_HOME/profiles/web`，退出 0，bundle 自动进入 `dsh.profile.bundles`，确认安装版本为 `dsh-provider-capabilities@0.3.2`。启动该版本真实 Web Host，使用独立无界面 Chromium 内核浏览器操作原生页面；上游仅为本地受控合成目录，不连接真实模型服务。

**原生 UI 验收结果**：

- `0.3.0-rc.1` 的已安装插件列表以可点击的卡片标题呈现本插件（可访问名「查看 DSH 模型发现增强」）。打开卡片后**不点击任何额外标签或组件行**，原生详情页就直接出现配置卡片与全部控件，确认插件级 `plugins.bundle.config` 贡献在该旧版已真实生效。
- 初始策略 `add`、三个选项 `add/fill/mirror`；周期数字输入 `30`，属性 `type=number`、`min=5`、`max=30`、`step=1`，Save 禁用。
- 周期改成 `4`：Save 仍禁用、出现「请输入 5 到 30 的整数」，不提交非法值。
- 策略 `fill`、周期 `15` 保存：回执「已保存。DSH 正在应用新配置」，控件更新为 `fill/15`；读隔离 profile 确认原生配置写入 `strategy: fill`、`intervalMinutes: 15`。
- 恢复 `add/30` 保存成功；console error / page error 为空。

**真实 Host 自动发现结果**：

- 在同一 `0.3.0-rc.1` 隔离 profile 中，用该版本原生 `llm-pi-ai` 的配置结构加入一个只指向本地受控目录的探测供应商；目录返回已有 `probe-existing` 的补充能力，以及原生配置没有的 `probe-new`。
- 真实 Host 启动后插件只发出 **1 次**目录 GET。原生 `cordis.patch.yml` 中 `probe-existing` 的手填名称保持 `Manual Name`、`reasoningEfforts: false` 保持、`maxTokens: 4321` 保持；缺失的 `contextWindow` 补为 `222222`，`input` 补为 `[text,image]`。
- 新模型 `probe-new` 被追加：名称 `Probe New`、`contextWindow: 123456`、`input:[text,image]`、`reasoningEfforts:{low:low, high:high, max:max}`；**没有写 `maxTokens`**。Host 运行无报错，未访问任何真实上游。

**当时其他验证点**：`0.4.0-alpha.1` 上 v0.3.0 / v0.3.1 已完成同一原生表单与真实 Host 验证；v0.3.2 只调整版本/范围与文档，页面及 Host 运行代码相同，并在当时运行实例重载确认 active 与 `plugins.bundle.config` 注册。其余中间版本没有逐版实测；之后升级到 `0.4.0-alpha.2` 的复验见本文件最上方 v0.3.3 一节。v0.3.2 的 31 项自动化测试全部通过。

**边界**：`0.2.3-alpha.4`、`0.3.0-rc.4` 等旧数据是 v0.2.x 时期的 Host 写回实验，不是当前下界的完整功能验收；更早版本现已不在声明范围内。临时目录（旧版安装、隔离 profile、合成服务器、浏览器）验证后清理。

## v0.3.1 原生配置 UI 验收（DSH `0.4.0-alpha.1`；v0.3.2 沿用同一实现）

**为什么需要这轮验证**：v0.2.x 只检查了 `Config.listConfigs → status:"schema"`。这只能证明 Loader 读到了 schema，不能证明 settings 暴露或页面渲染。真实隔离 UI 验证发现两个缺失环节并已修复：

1. DSH `dsh-settings` 的 `volatileForm()` 只投影带 `.volatile()` 元数据的字段。v0.2.x 的字段只有 `.default()`，因此 `settings.describe()` 的 namespace 列表没有该插件，`configForms.get()` 的 snapshot 一直停在 `loading`，页面无控件可改。
2. 原生 Plugins 页只渲染已注册的 `plugins.row.config` / `plugins.bundle.config` 贡献；仅有 Host `Config` 不会自动画表单。v0.3.0 新增 `client.js` 修复了这一点，但只注册组件级 row 槽位，用户打开插件「设置」主页仍然看不到控件。
3. **v0.3.1 把同一卡片直接注册到插件级 `plugins.bundle.config`**（key=包名），并保留 row 入口。插件级使用 `ctx.configForms.get('provider-capabilities')` + `useSyncExternalStore` 订阅原生 `ConfigPageForm`。

**修复后的实际验收环境与方法**：把最终 `npm pack` 包用受测版本自带 CLI 安装到全新的隔离 `DSH_HOME` 的临时 profile；启动受测版本真实 Web Host；使用独立无界面 Chromium 浏览器（不连接用户正在使用的桌面窗口或配置），打开原生 Plugins 页。验证对象全部是临时 profile，测试完清理。

**界面操作结果**：

- Plugins 已安装列表显示 **DSH 模型发现增强**；打开插件卡片后，**不点击任何额外标签或组件行**，默认「设置」标签里就已经出现配置卡片，位置在「包含的组件」列表上方；没有新侧栏或独立设置页。随后才点进组件详情的路径也保留。
- 初始值：策略下拉 `add`，三个选项为 `fill` / `add` / `mirror`；周期数字输入 `30`，DOM 属性 `type=number`、`min=5`、`max=30`、`step=1`；未修改时 Save 禁用。
- 把周期改成 `4`：Save 保持禁用，卡片内显示「请输入 5 到 30 的整数」；没有向 Host 提交非法值。
- 选择 `fill`、周期 `15`：Save 启用；点击后返回「已保存。DSH 正在应用新配置」，控件显示已保存的 `fill` / `15`，Save 再次禁用；读取隔离 profile 原生 `cordis.patch.yml` 确认写入该组件 `config: { strategy: fill, intervalMinutes: 15 }`。
- 再改回 `add` / `30` 并保存：同样成功，profile 中配置随之更新；页面无 console error / page error。
- 浏览器验证了真实可编辑、保存、回执和个人 profile 落盘；没有向任何真实模型上游发送请求，也没有改动用户正式 profile 的设置。

**边界**：以上是 `0.4.0-alpha.1` 的 UI 会话；最低 RC 的原生 UI 与 Host 已在上面 v0.3.2 一节的 `0.3.0-rc.1` 补充实测。更早的 v0.2.x 历史矩阵仍只代表 Host 写回，不再作为当前范围依据。

## 自动化测试（v0.3.3）

命令：`npm test`（即 `node --test test/capabilities.test.mjs test/plugin.test.mjs`）→ **31 项通过、0 失败**（Node v24.18.0；唯一运行时依赖 `@deepseek-ai/schemastery@3.20.2-alpha.3` 同时供测试加载 `Config`）。

- `test/capabilities.test.mjs`（**21 项，纯函数，全部使用合成夹具**）：通用/兼容网关、OpenRouter 风格、Gemini 的字段方言；显式否定；对象式能力表；精确输入 token；安全整数；重复 id 并集；`{models:{id:{...}}}` 映射仅接受对象条目；目录地址与认证头；指纹；只补缺失且不修改输入对象。
  - `syncCapabilities` 的 `fill`：不新增/不删；已有 `name`、`reasoningEfforts:false`、`maxTokens` 保留。
  - `add`：追加目录新 id，保留手动模型与已有值；新模型只有目录字段，不含 `maxTokens`；重复运行幂等。
  - `mirror`：成功非空目录下新增并删除上游不存在项（含手填项）；空目录不删除；异常标量/null/数字/数组条目被忽略，不产生伪模型。
- `test/plugin.test.mjs`（**10 项运行时/集成，真实 Web `Response`/`ReadableStream`、真实 `AsyncLocalStorage`，其余为内存编辑器/时钟/网络替身**）：
  1. HMR 继承上下文清除后经配置编辑器写回；凭据只进请求头；配置与日志不含密钥；不写 `maxTokens`。
  2. `fill` 补齐后跨缓存期不再联网；原生重拉清空仍用缓存补回；模型 id 变化才重新发现；删除供应商后缓存/失败记录清空。
  3. 非法、缺失、未配置、解析异常的凭据与非法自定义 header 不联网、不写配置；含密钥的原始 fetch 异常不回显。
  4. 响应上限按实际字节流计数：少报/巨大 `Content-Length`、超限立即 `cancel()`、边界及 UTF-8 多字节计数。
  5. fetch 在途或等待配置编辑时取消：不写回、不记成功日志。
  6. 真实定时器 + 继承 `AsyncLocalStorage(true)`：`apply(ctx)` 默认 `add/30` 完成首查、清 HMR 上下文、dispose 后停止。
  7. 原生 `Config` schema：两字段均为 volatile 活引用并用 `.get()` 取值；空配置为 `{strategy:"add",intervalMinutes:30}`；`fill/add/mirror` 接受；5/6/29/30 接受；4、31、0、-5、5.5、字符串、NaN、非法策略被拒绝；同一个活引用在值变化后返回新策略/周期，证明每轮读取不会冻结旧值。
  8. `add` 周期：首查追加新模型并补全，新模型无 `maxTokens`；日志报告数量；写回后缓存重键且立即再跑不重复 fetch；到期前不查、到期查第二次且幂等；不同 `intervalMinutes` 改变到期时间。
  9. `mirror` 运行时：首查新增并删除手填项，已有名称/`reasoningEfforts:false`/`maxTokens` 保留；到期返回空目录只告警不删除并冷却重试；HTTP 失败保留原列表；恢复为仅含部分模型的成功非空目录后按契约收敛；异常 HTTP 200 `{models:{"error":"…"}}` 不编辑、不删除、不追加伪模型。独立 `add` 场景同样不写配置并告警“模型目录为空”。
  10. UI 贡献回归：manifest 暴露 `./client`、`client.js` 打进包、`dsh.client` 声明 web/immediate；执行浏览器入口源码验证它注入 `slots` 与 `configForms`，请求 `provider-capabilities` namespace，并同时注册 `plugins.bundle.config`（key=`dsh-provider-capabilities`）和 `plugins.row.config`（key=`dsh-provider-capabilities#provider-capabilities`），两处共用同一组件；四个控件标记 `strategy`、`intervalMinutes`、`save`、`reset` 均存在。实际渲染与保存由上面真实浏览器验收覆盖，本项只防打包/注册回归。

这些测试验证插件自身逻辑与边界，不等同于对真实计费上游的端到端验收。

## 真实 DSH 集成检查

- 当时的运行实例中，`cordis_inspect` 调用 Host `Runtime.getVersion` 返回 `{"version":"0.4.0-alpha.1"}`。
- 受测 profile 通过 DSH 插件管理器重载包后：插件行 `moduleName=dsh-provider-capabilities`、`enabled=true`、`fiberPhase=active`；`set_bundle` 返回 `application:"applied"`、无警告。
- 通过只读 `cordis_inspect → Config.listConfigs` 读取该插件条目：`status:"schema"`，证明原生 `Config` 被 Host 加载，不仅是离线导入。
- 无显式配置时按默认 `add/30` 启动并完成首查；当受测目录没有配置外的新 id 时，多次观察后配置保持稳定、无多余写入。此结果只说明该次幂等场景，不代表真实环境发生过自动新增或删除。
- 上游实际增删模型的情况由上面的运行时替身测试覆盖，未声称在真实受测 profile 中演示过上架/下架。

### 历史 Host 探测（v0.2.x 时期；非当前版本下界）

**方法**：从 npm 将公开历史版本分别安装到新的隔离目录；每个待测版本使用独立临时 `DSH_HOME`、自己的 CLI 安装同一份临时探测包（仅将测试清单的 `engines.dsh` 改为 `*` 以允许旧版加载，插件运行代码相同）。启动该版本真实的 `web` Host，只连接受控的合成模型目录端点；它返回一个虚构模型并明确给出名称、上下文、`reasoning_levels` 与 `modalities.input`。随后读取该版本自己的 profile 配置，确认是否实际出现插件可写的字段。每个成功样本启动一次、只发出一次目录 GET；未向任何真实模型上游发请求。

**真实端到端结果**：

| DSH 版本（公开 npm 包） | Host 启动 | 加载插件/请求目录 | 原生配置写回 | 结论 |
| --- | --- | --- | --- | --- |
| `0.4.0-alpha.1` | 是 | 是 | 是；另在正常使用 profile 中由原生 `Config.listConfigs` 读到 `schema` | 通过，当时基线 |
| `0.3.0-rc.4` | 是 | 是（隔离实验 1 次 GET） | 是：写回 `name`、`contextWindow`、`input:[text,image]`、`reasoningEfforts:{low,high,max}` | 通过 |
| `0.2.3-alpha.4` | 是 | 是（隔离实验 1 次 GET） | 是：同一组合成字段全部由旧版配置编辑器写回 | 通过，最早验证成功的样本 |
| `0.2.2-alpha.2` | 是 | 请求目录 | 否，配置保持原始手填模型 | 该版本未通过 |
| `0.2.1-rc.1` | 是 | 请求目录 | 否 | 该版本未通过 |
| `0.2.1-alpha.5` | 是 | 是 | 否；临时诊断记录到原生 `configEditor.edit()` → `recompose` 抛 `profile reload requires the root Include entry`，重试仍同错 | 该版本未通过 |
| `0.2.2-rc.3` | 是 | 未观察到插件请求 | 未见配置变化 | 隔离运行不可判定，不据此断言支持或不支持 |
| `0.2.3-alpha.1` | CLI 无法启动 | 未进入 Host | 不适用 | 隔离安装解析到的 `@deepseek-ai/cordis-plugin-loader@1.1.0` 不提供该包导入的 `EntryValidationError`；属于旧发布包运行环境问题，不能据此判定插件兼容性 |

**历史声明**：v0.2.x 时期曾声明 `engines.dsh = >=0.2.3-alpha.4 <0.5.0-0`，依据上表最早 Host 写回成功的 `0.2.3-alpha.4`。自 v0.3.2 起当前声明已收紧为 `>=0.3.0-rc.1 <0.5.0-0`；上表仅保留为历史实验记录，不再作为当前下界依据。

**当前 DSH 判定函数核验**：直接调用原生 `evaluatePluginCompatibility(manifest, {}, runtimeVersion)`（manifest 为 v0.3.2，`engines.dsh = >=0.3.0-rc.1 <0.5.0-0`）。`0.3.0-rc.1`、`0.3.0-rc.2`、`0.3.0-rc.4`、`0.3.0-rc.5`、`0.3.0`、`0.4.0-alpha.1`、`0.4.0`、`0.4.1` 均返回无兼容性告警；`0.3.0-alpha.1` 与 `0.5.0-alpha.1` 返回 `engines.dsh` 不满足。接受是 SemVer 判定，不代表所有被接受版本均逐版实测。

**最低 RC 安装器核验**：v0.3.2 最终声明（`engines.dsh: >=0.3.0-rc.1 <0.5.0-0`）由 `0.3.0-rc.1` CLI 在隔离 `DSH_HOME` 安装：退出 0，bundle 自动进入 `dsh.profile.bundles`，安装出的版本与文件确认 0.3.2 / `client.js`。v0.2.3 旧版安装器核验属于已退役范围的历史记录。

以上旧版实验全部在临时目录进行，测试结束后不作为用户配置交付；临时探测包、profile 与注入的诊断标记不进入发布包。

## 安装与打包检查

- `npm pack --dry-run` 清单只包含 `package.json` 声明的运行时文件、文档、locale、图标和测试；无临时诊断文件。
- 在隔离临时 DSH profile 中执行 `dsh plugin --profile <temp> add <package>`：命令退出 0；依赖版本正确；bundle 自动被选入 `dsh.profile.bundles`；运行时依赖由 pnpm 正常安装。
- 从隔离 profile 独立导入已安装 `index.js`：导出 `name/inject/Config/apply`；`Config({}) → {"strategy":"add","intervalMinutes":30}`；`mirror/5` 接受，4 与 31 被拒绝。
- 公开 GitHub tag `v0.2.0` 的 CLI 安装也曾在隔离临时 profile 中验证；临时 profile、tarball 与日志在验证后清理。

## 发布前审查

- 独立只读审查覆盖配置 schema、三策略数据安全、周期/缓存、并发/取消、打包和文档一致性；发现的问题均在发布前关闭。
- `v0.3.3` 在 DSH `0.4.0-alpha.2` 上复验原生配置 UI、真实 Host 自动发现写回，并依据当前市场规范提交条目；运行代码、默认值、依赖与 `engines.dsh` 范围不变。
- `v0.3.2` 把 `engines.dsh` 收紧为 `>=0.3.0-rc.1 <0.5.0-0`，并在该最低 RC 上对最终候选包完成原生 UI 与真实 Host 自动发现联合验收；运行逻辑、默认值、网络边界不变。
- `v0.3.1` 把同一原生表单提升注册到 `plugins.bundle.config`，打开插件设置主页即可直接操作；真实 UI 按该路径复验，Host 运行逻辑、`engines.dsh` 范围、默认值、网络边界不变。
- `v0.3.0` 修复原生配置的 `.volatile()` 声明和组件级 `client.js` 表单；Host 运行逻辑、`engines.dsh` 范围、默认值、网络边界不变。
- `v0.2.3` 只按旧版端到端结果修正 `engines.dsh` 与相关文档；运行逻辑、默认值、权限范围不变。
