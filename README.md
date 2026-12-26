# DSH 模型发现增强（dsh-provider-capabilities）

**增强 DSH 自身模型发现能力的插件。** 你在 DSH 原生「模型」设置里添加自定义模型供应商后，它在原生发现的基础上读取该供应商公布的模型目录，按**原生插件配置**自动新增新模型、完整镜像或只补字段，并补齐思考等级、输入类型、上下文窗口与显示名。

**没有独立的模型页、没有自己的供应商入口、不代理请求。** 你继续用 DSH 原生的模型选择器、思考等级下拉、模型编辑器和请求链路；策略与周期在 DSH 原生的插件配置里修改。

- 适用：DSH **`>=0.3.0-rc.1 <0.5.0-0`**。下界 **`0.3.0-rc.1`** 已用 v0.3.2 的最终打包产物分别完成真实原生 UI 验收（直接显示、校验、保存、恢复）和真实 Host 自动发现写回（合成上游仅 1 次 GET，新增模型、补字段、保留已有值和 `maxTokens`）；`0.4.0-alpha.1` 与最新升级的 **`0.4.0-alpha.2`** 也已操作验证原生表单并完成真实 Host 验证。范围内其他版本未逐版实测，`0.5+` 未声明支持。`llm-pi-ai` 自定义供应商；OpenAI Chat / OpenAI Responses / Anthropic / Gemini 四种协议。
- 不适用：代理、OAuth/账号池/额度、非 `llm-pi-ai` 的专属 Provider、按模型名字猜能力、自动写 `maxTokens`。

> 普通用户看「[效果](#效果)」「[立即安装](#立即安装)」「[插件配置](#插件配置dsh-原生)」即可；想贡献代码看「[开发与测试](#开发与测试)」。实现与安全边界详见 [docs/DETAIL.md](docs/DETAIL.md)，实测见 [EVIDENCE.md](EVIDENCE.md)，版本变更见 [CHANGELOG.md](CHANGELOG.md)。

## 效果

在 DSH 原生「设置 → 模型 → 添加 → 自定义模型 API」里填好供应商地址、密钥和模型后，插件即可开始工作。**默认策略 `add`**：启动后立即查询一次，之后默认每 **30 分钟**查询一次上游目录。

- **自动新增**：上游目录里有、DSH 配置里还没有的模型 id 会自动追加到该供应商；只带目录明确给出的能力字段；
- **不自动删除**（默认 `add`）：你手动添加的模型、暂时不在上游目录里的模型都会保留；在 `add` 下被手动移除但上游仍列出的模型，下次发现会再次加入；
- 对已有模型：上游明确公布正档（`minimal / low / medium / high / xhigh / max`）时，原生思考等级下拉自动出现对应选项并保留 **`Default`**；
- 上游明确公布图像输入时，原生模型编辑器自动启用 `text` + `image`；
- 缺失的上下文窗口、显示名自动补齐；**不自动写 `maxTokens`**：DSH 会把它当成每次真实请求的默认输出上限，而不只是说明性元数据；
- 你手改过的任何字段一律保留，**只补空白**；上游没有明确公布的字段不猜，不写 `none/off`；
- 可选策略 `fill`（旧版只补字段）和 `mirror`（按上游目录新增并删除，风险最高，详见下文）。

对已有模型的补全结果取决于上游实际返回。例如上游明确给出 `reasoning_levels: ["none","low","high","max"]` 与图像输入时，DSH 原生解析结果会类似：

```text
某个上游模型
  inputModalities: ["text", "image"]
  context.contextWindow: 1000000
  reasoning.efforts: [low, high, max]
  reasoning.defaultEffort: 未设置  ← 原生选择器保留 Default
某个只声明 reasoning: true 的模型
  reasoning: 未提供               ← 上游没有正档清单，不猜测
```

## 立即安装

发布版本：**v0.3.3**。要求 DSH 满足 `>=0.3.0-rc.1 <0.5.0-0`；最低 `0.3.0-rc.1`、`0.4.0-alpha.1` 与新升级的 `0.4.0-alpha.2` 已实测原生 UI 与 Host，其他中间版本未逐版复测。v0.3.3 只同步 alpha2 验证记录与文档，运行代码、默认值和依赖不变。唯一运行时依赖是官方小包 `@deepseek-ai/schemastery`（`~3.20.2-alpha.3`，用于原生 `Config` schema，由 pnpm 自动安装），无需用户另装依赖，无安装脚本。

### 给人：DSH 原生界面（推荐）

1. 打开 DSH，进入 **Plugins / 插件** 页面，点 **Add plugin / 添加插件**；
2. 填入下面的 Git 地址并安装：
   ```text
   github:sth4me/dsh-provider-capabilities#v0.3.3
   ```
3. 安装完成后插件应显示为已启用。要改策略或周期：打开 **Plugins / 插件 → DSH 模型发现增强**；页面默认的 **设置** 标签里就直接显示原生配置卡片（策略下拉、周期数字输入、保存/还原），**不用再点「包含的组件」**。保存后 DSH 校验并立即应用；插件默认 `add`、30 分钟。
4. 打开 **设置 → 模型**，已有自定义供应商会在下一次自动发现后新增/补全，也可重新拉取并保存。无需另开设置页面，不要手改 profile 配置。

> 想去掉版本锁定、跟 `main` 最新版：用 `github:sth4me/dsh-provider-capabilities`（不加 `#v0.3.3`）。

### 给人：命令行

已经装了 `dsh` CLI（`dsh` 在 `PATH` 中）且 `pnpm` 可用时，复制执行：

```powershell
dsh plugin --profile desktop add "github:sth4me/dsh-provider-capabilities#v0.3.3"
```

- 把 `desktop` 换成你要安装的 profile 名（桌面版通常就是 `desktop`）；
- **桌面版必须在完全退出 DSH 后运行**（官方 CLI 的要求，先初始化过一次 profile）；装完重新打开 DSH；
- 成功后插件会自动被选入该 profile 并启用；卸载用 `dsh plugin --profile desktop remove dsh-provider-capabilities`（同样在退出 DSH 后）。
- 本仓库是 bundle，**不要**用 `npm install` 装到别的目录，也不需要手工编辑 `package.json` 或 `cordis.patch.yml`。

### 给 AI agent：直接复制下面这段发给它

```text
请帮我安装 DSH 插件 dsh-provider-capabilities，仓库是 https://github.com/sth4me/dsh-provider-capabilities 。先阅读仓库 README 的「给 AI agent 的安装说明」，用 DSH 官方安装机制把它装进我当前的 DSH profile 并确认插件行真正处于 active；不要手工写 profile 配置，也不要擅自改我的策略。安装后验证默认策略 add 能自动加入上游新增模型并补齐 reasoningEfforts/input 等字段、Default 仍保留、已有值和 maxTokens 未被覆盖或新增。遇到不兼容、权限或需要重启的情况先停下来告诉我。
```

#### 给 AI agent 的安装说明

如果你就是收到上述请求的 agent：

1. **先确认环境**：DSH 版本应满足 `engines.dsh = >=0.3.0-rc.1 <0.5.0-0`（最低 `0.3.0-rc.1`、`0.4.0-alpha.1`、`0.4.0-alpha.2` 已实测，其他中间版本未逐版实测）；需要改的是用户**当前使用的那个 profile**。不要从本仓库运行安装脚本或 `npm install`。不要手工编辑 profile 的 `package.json`、`pnpm-lock.yaml`、`cordis.patch.yml`；安装和配置写入都走 DSH 自己的机制。
2. **首选：DSH 的 `plugin_manager` 工具**（若会话有该工具且权限允许改变 profile，且版本满足上述范围）：
   - 调用：
     ```json
     { "action": "install_bundle", "target": "github:sth4me/dsh-provider-capabilities#v0.3.3" }
     ```
   - 读取 `application` / `enabled` / `warnings` / `stage`。成功应为已启用并已应用；若要求重启或失败，不要谎报成功。本包无安装脚本、无待批准的构建脚本；唯一依赖 `@deepseek-ai/schemastery` 由 DSH 的 pnpm 正常安装。
   - 用 `list_plugins` 确认存在 `moduleName = "dsh-provider-capabilities"`、`enabled = true`、`fiberPhase = "active"`。仅“安装命令退出 0”不等于运行中。
    - 若会话有 `cordis_inspect`，可读 `Config.listConfigs`（`name: dsh-provider-capabilities`）：状态应为 `schema`，默认 `strategy: "add"`、`intervalMinutes: 30`，范围 5–30。**注意：这只证明 Host 能解析 schema，不等于 UI 已显示配置项。** 在已实测的 `0.3.0-rc.1` / `0.4.0-alpha.1` / `0.4.0-alpha.2` 上还应确认包内有 `client.js`，并确认原生 `plugins.bundle.config` 槽位中出现 key=`dsh-provider-capabilities` 的 active 贡献；最终 UI 验收路径见下面的「插件配置」一节。**不要修改用户的配置值**，只报告。
3. **备选：命令行 agent**，只在确有 `dsh` CLI 且能安全操作目标 profile 时：
   ```powershell
   dsh plugin --profile <profile> add "github:sth4me/dsh-provider-capabilities#v0.3.3"
   ```
   对 `desktop` profile：DSH 必须已完全退出（不要擅自结束用户进程；用户不配合就让他在 Plugins → Add plugin 界面粘贴 Git 地址）。命令成功后重新打开 DSH。
4. **验收（插件 active 后，首查约 1–2 秒 + 上游目录响应时间）**：
   - 若 profile 中还没有 `api + baseURL + models` 齐全的自定义供应商，配置不会变化，这是正常的。
   - 默认 `add`：若上游目录有配置里没有的模型 id，应在该供应商的 `models` 看到新条目（追加在末尾），带目录明确给出的 `name`、`contextWindow`、`input`、`reasoningEfforts`；原有模型顺序/对象不应被改，除非它们缺失能力字段。成功日志会说明策略与新增/移除/补全数量。
   - 用户原来的 `maxTokens`、`name`、`contextWindow`、`reasoningEfforts`（包括 `false`）、`input` 等已有值不得被覆盖；插件不得给已有或新增模型自动写 `maxTokens`。
   - 若用户明确选了 `fill`：只补缺失字段，不新增/删除，补齐后不再定时联网；若选了 `mirror`：仅在成功、格式有效且非空的上游目录后删除配置里不在目录中的模型（包括手填项），失败/空目录必须保留原列表。不要为了测试而擅自切到 `mirror` 或发送真实计费模型请求。
   - 能在运行中的 DSH 读到模型解析结果时，确认 `reasoning.efforts` 含上游支持的档位且 `reasoning.defaultEffort` 未设置（保留 Default）。
   - 若目录暂时不可达，插件保留原配置并退避重试；报告“已安装但目录拉取失败”，不要说成成功同步。
5. **安全**：只向用户原生配置里的模型目录地址发 GET，用原生 `apiKeyEnv` 经 DSH 凭据服务解析密钥并沿用原生 `headers`；不写密钥到磁盘、无遥测、无代理。不要把用户密钥贴进聊天、issue 或测试文件。
6. 详细行为、字段别名、配置与边界以 [docs/DETAIL.md](docs/DETAIL.md) 为准；改代码后先 `npm install`（安装唯一运行时依赖，也供本地测试），再运行 `npm test`。

## 插件配置（DSH 原生）

插件导出标准 `Config = Schema.object(...)`，两个字段都按 DSH 原生热配置要求声明为 `.volatile()`；DSH 的 settings 服务才会把它们投影成可写的原生配置。包内一个很小的 `client.js` 把同一张配置卡片注册到原生 **插件级 `plugins.bundle.config` 槽位**（打开插件页的「设置」即见），同时保留组件级 `plugins.row.config` 入口。控件使用 DSH 提供的 `ConfigForm` 提交修改——**没有独立设置页，也不直接写 profile 文件**。

**在 `0.4.0-alpha.1` / `0.4.0-alpha.2` 中怎么找到：** 侧栏 **Plugins / 插件 → DSH 模型发现增强**，就在页面默认 **设置** 标签里、组件列表上方。会直接看到「策略 / Strategy」下拉框、「检查周期 / Refresh interval」数字输入（min 5、max 30、step 1）及保存/还原按钮；无需展开「包含的组件」。保存时 DSH 校验 schema 并原子写入原生配置；`strategy` 或 `intervalMinutes` 变化无需重启。配置值省略时用默认：

```json
{ "strategy": "add", "intervalMinutes": 30 }
```

| `strategy` | 是否定时查目录 | 上游有、配置没有的新 id | 上游没有但配置里有的模型（含手填） |
| --- | --- | --- | --- |
| `fill` | 否；仅当模型仍有缺失字段时联网，确认无可补后停止 | 不新增 | 不删除 |
| `add`（默认） | 是；启动先查一次，之后每 `intervalMinutes` 分钟 | 自动追加 | 不删除 |
| `mirror`（显式启用） | 是；同上 | 自动追加 | **成功、格式有效且非空**的目录中不存在就自动删除；失败/空响应一律保留 |

- `intervalMinutes`：**整数 5–30**，默认 **30**；由 DSH Config schema 校验，4、31、小数、字符串都会被拒绝。
- `intervalMinutes` 只控制 `add` / `mirror` 的周期目录刷新。`fill` 保持 v0.1.0 的按需行为，不因周期拿凭据反复联网。
- `mirror` 是明确的破坏性 opt-in：它不只删除插件加过的模型，也会删除你手动添加且上游目录不返回的模型；仅在上游目录**成功返回且非空**时执行，错误/超时/无效 JSON/空目录都不删。默认 `add` 不会删除任何模型。
- `add` / `mirror` 下你手动移除某个模型，但上游仍列出它时，后续发现会再次加回；不想它再回来可临时/长期切回 `fill`。
- 升级自 v0.1.0 的用户注意：**默认策略从“只补字段”变为 `add`**，因此上游新增模型会自动出现；想保持旧行为请在配置里选 `fill`。
- **已实测的界面行为（v0.3.2 实测；v0.3.3 同步记录）**：最低 `0.3.0-rc.1`、`0.4.0-alpha.1` 与升级后的 `0.4.0-alpha.2` 都已操作原生配置卡片。`0.3.0-rc.1` 的旧版插件列表用标题按钮打开卡片（可访问名「查看 DSH 模型发现增强」），打开后**不点组件行**即可在原生页看到同一表单；这些版本均确认初始 `add` / `30`，输入 `4` 时 Save 禁用并显示 5–30 整数提示，切到 `fill` / `15` 保存成功且控件更新、profile 记录 `strategy: fill` / `intervalMinutes: 15`，恢复 `add` / `30` 成功，页面无错误。`Config.listConfigs` 返回 schema 只是必要前提，不能替代真实 UI 与落盘验证。

## 工作原理

```text
原生「模型」设置添加/拉取自定义供应商（api + http(s) baseURL + 非空 models）
        │
        ▼
DSH 原生 llm-pi-ai 配置（内存 + profile）
        │  插件每 2 秒只读一次内存（不直接改文件）
        ▼
手写自定义路由 → 首次/到期 GET 该供应商的模型目录（协议路径 + 原生凭据/headers）
        │  只解析上游明确给出的能力字段
        ▼
按策略预计算：fill 只补缺；add 追加新 id；mirror 追加并移除上游不存在的 id
        │  确实有变化才调用 configEditor.edit()
        ▼
DSH 校验并热重载 → 原生模型列表、思考下拉（Default 保留）、输入标记全部仍归 DSH
```

- 后台补全由 DSH 原生配置编辑器落盘，不直接重写 YAML；写入后在配置编辑器最新状态上再次核对指纹，避免覆盖并发修改；
- **`add` / `mirror` 周期**：首次观察立即查询（约 1.2 秒后），成功后 `expiresAt = 抓取完成时刻 + intervalMinutes`；每 2 秒的本地观察只判断是否到期，不额外联网；到期刷新即使模型 id 未变也会重新 GET，才能发现上游上新；
- 插件自己新增/删除模型会改变配置指纹，写入后会把同一份目录缓存移到新指纹并保留原到期时间，不会因自身写入马上多打一次请求；
- **`fill`**：有缺失字段才联网；成功目录缓存 5 分钟用于写入重试；一旦补齐或确认上游无可补字段就停止该指纹的定时联网；原生重拉清空后可用缓存补回；配置指纹变化（协议、地址、密钥引用、headers、模型 id 列表）重新发现；
- 失败（网络/认证/HTTP 非 2xx/无效 JSON/响应过大/超时/自动模式下空目录）不修改配置，30 秒冷却后重试；失败告警去重，离开配置的供应商/旧指纹缓存与失败记录被清理。

## 自动补全哪些字段

| 模型字段 | 上游证据（示例） | 写入规则 |
| --- | --- | --- |
| `reasoningEfforts` | 兼容网关的 `reasoning_levels`；OpenRouter 风格 `supported_parameters` 仅表示支持推理参数时**不写**，需明确档位列表 | 只写明确支持的正档，键值同名；不写 `off/none` |
| `input` | `modalities.input`、`architecture.input_modalities`、`input_modalities`、`capabilities.vision` 等 | 只写 DSH 支持的 `text` / `image` |
| `contextWindow` | `context_window`、`context_length`、`max_input_tokens`、`inputTokenLimit`、`limit.context` 等 | 正的**安全整数**；小数不截断、跳过 |
| `name` | `display_name`、`displayName`、`title` 等 | 缺失或空时 |

支持兼容网关自定义方言（如 `reasoning_levels`、`modalities`）、OpenRouter 风格聚合网关、Anthropic `/v1/models`、Gemini `models` 等及 `{models:{id:{...}}}` 映射；映射只接受对象值，标量/null/数组等异常条目忽略（例如 `{models:{"error":"quota exceeded"}}` 会被视为空目录，`add`/`mirror` 不写配置、不删模型）。新追加的模型只由目录的 `id` 与上述字段构成，**不包含 `maxTokens`**。

**明确不做**：只有 `reasoning: true` 没有清单时不造档；上游标了 `supported/enabled/available: false` 不写；不按模型名猜视觉；不写 `audio/video/pdf`、`off`、`maxTokens`；同一 id 重复出现时标量取首条、`input`/正档取并集。

## 安全与隐私

- 只处理原生 `llm-pi-ai` 配置中同时显式写了 `api`、http(s) `baseURL`、非空 `models` 的手写路由；未显式声明这些字段的内置目录不碰。若用户自行给内置 provider id 写完整手写覆盖，也按手写路由规则处理；不扫描其他文件。
- 凭据仅通过 DSH `credentials.resolve(apiKeyEnv)` 解析到内存；按 DSH `normalizeApiKey`（trim 外层空白、非空、可打印 ASCII）校验；已声明 `apiKeyEnv` 却未配置/为空/解析失败/非法字符时本轮不发请求，只报安全分类。密钥不写入模型配置、缓存键明文、日志或本仓库。
- **错误日志脱敏**：`fetch`/请求头原始 `TypeError` 可能内嵌非法密钥值，插件绝不转发原始异常文本；未知异常只报类名。
- 操作员在 `add` / `mirror` 下设的周期会让插件按计划向配置的上游目录重复发送其凭据；这是自动发现所必需。选 `fill` 可停止无意义的周期请求。目录请求不跟随重定向、不带 Cookie、无代理、15 秒超时。
- **真正流式限量**：按实际（解压后）响应体字节累计，超 8 MiB 立即 `reader.cancel()`；不信任可虚报的 `Content-Length`，不先无限 `text()`。
- **卸载/重载即停**：销毁时中止在途 fetch；每个 `await` 后及写入回调内检查取消标记，过期结果不写配置、不记成功日志。
- 无遥测、无外部回调、无请求转发。自定义 `headers` 沿用原生配置（当前原生模型页没有编辑入口，需在 profile 配置预先写好）；静态密钥类 header 建议用 `apiKeyEnv`。

## 已知边界与故障排查

- **首次发现预览**仍是 DSH 原生的，只显示官方原本支持的字段；本插件不修改 `app.asar`。默认 `add` 是保存/已存在供应商后的自动维护，不是给原生添加弹窗替换预览。
- **新增模型的范围**是上游目录返回的全部可解析 id；不按模型名猜“是否聊天模型”。若目录混入 embedding/语音等条目而你不想要，选 `fill` 或切走。
- **`mirror` 删除范围**是配置里所有不在成功非空目录中的 id，包括手动项。上游可能分页、按套餐/区域返回不完整清单；不确定时用 `add`（默认）。
- **只补缺失、不更新已填字段**：上游后来修改已填值不会覆盖；新模型或被原生重拉清空后可补。`add`/`mirror` 只新增目录没有的 id；若模型已存在但目录缺你想要的字段，不会改写已有值。
- **自定义配置何时生效**：DSH 校验 schema 并重载插件后，新策略/周期立即采用；不合法值被 schema 拒绝并保留原配置。`fill` 不使用周期。
- **为什么没自动新增/补字段**：确认供应商同时有显式 `api`、http(s) `baseURL`、非空 `models`，目录 GET 可达，需要认证时 `apiKeyEnv` 有效；看 DSH Host 日志里的安全分类（HTTP 状态、超时、模型目录为空等）。
- **DSH 版本范围**：`engines.dsh` 为 **`>=0.3.0-rc.1 <0.5.0-0`**。v0.3.2 起，下界按包含原生配置 UI 的完整实测收紧到 `0.3.0-rc.1`：最终候选包经该版本自己的 CLI 在隔离 profile 安装，真实 Web UI 保存/恢复通过，同一版本的真实 Host 又用合成目录完成自动写回（只 1 次 GET；已有名称、`reasoningEfforts:false`、`maxTokens` 保留，缺失字段补齐，新 id 追加且未写 `maxTokens`）。`0.4.0-alpha.1` 也验证了同一 UI 与 Host；v0.3.3 在升级后的 `0.4.0-alpha.2` 上复跑 UI 与真实 Host 自动发现均通过（同为 1 次 GET，保留已有值并补齐/追加，新模型不写 `maxTokens`）。其他中间版本未逐版复测。较早的 `0.2.3-alpha.4`、`0.3.0-rc.4` 仅有 v0.2.x Host 写回实验、没有当时新增 Client 表单的 UI 验证，不再作为当前下界依据；更早版本已超出声明范围。`0.5+` 未验证、不声明支持。DSH 原生 `evaluatePluginCompatibility()` 已核对：接受 `0.3.0-rc.1`、后续 `0.3.0` 预发布/正式线及 `0.4.x`，拒绝 `0.3.0-alpha.1` 与 `0.5.0-alpha.1`。
- **未来版本失效时**：插件依赖原生配置编辑器、凭据与模型 schema，并对 HMR 私有字段 `executing` 做特性检测。后续 `0.4` 版本若改动这些内部实现，配置写入会安全失败并告警、不会改坏原配置；此时请升级插件或提 issue，不要手工乱改 profile。
- 不支持：代理、OAuth/账号池/额度、非 `llm-pi-ai` Provider、自动 `maxTokens`、按模型名猜能力。

## 开发与测试

```powershell
npm install   # 安装唯一运行时依赖（也供测试）: DSH 同款 @deepseek-ai/schemastery
npm test      # node --test test/capabilities.test.mjs test/plugin.test.mjs
```

**31 项测试（21 项纯函数 + 10 项插件运行时/配置/生命周期/UI 贡献）**：

- 核心：字段方言、显式否定、精确 token、安全整数、重复 id、map 目录（含标量/null/数组异常条目忽略）、目录 URL/认证头、缓存指纹；**`syncCapabilities` 的 fill/add/mirror**（只补不覆盖、新模型追加、不写 maxTokens、输入不变、add 永不删、mirror 含手填项删除、空目录绝不删除、未知策略回退）。
- 运行时：真实 `AsyncLocalStorage` 下定时写入、`fill` 稳定后停止联网/原生重拉用缓存补回/离场清理；**原生 Config schema 默认值与 5–30 整数校验、非法策略拒绝**；**add 首查自动追加 + 自身写回重键不重复 fetch + 周期到期重查 + 不同周期生效**；**mirror 成功非空才增删、空/HTTP 错误保留原列表、冷却重试、恢复后按新目录收敛**；异常 HTTP 200 `{models:{"error":"…"}}` 不会新增伪模型或触发 mirror 删除；非法凭据/自定义头不联网不泄密、fetch 异常不回显、流式 8 MiB、取消不回写、真实定时器默认 `add/30` 启动与 dispose 停止。

```text
dsh-provider-capabilities/
├─ index.js                     # Host 插件：原生 Config、观察 → 限额拉目录 → configEditor.edit
├─ lib/capabilities.js          # 纯函数：解析、归一、syncCapabilities(fill/add/mirror)、密钥校验、指纹
├─ test/capabilities.test.mjs   # 21 项纯函数测试
├─ test/plugin.test.mjs         # 9 项插件运行时/配置/安全/生命周期测试
├─ package.json / package-lock.json / cordis.patch.yml
├─ locale/{zh,en}.json / icon.svg
├─ docs/DETAIL.md               # 实现、策略/周期/缓存、字段表、HMR 与安全边界
├─ EVIDENCE.md                  # 含 DSH 0.4.0-alpha.2 升级复验、原生 UI 与 Host 自动发现实测记录
└─ CHANGELOG.md
```

欢迎提 issue 或 PR。提交前请保证测试通过，并说明针对的 DSH 版本与脱敏后的供应商响应样例。License: [MIT](LICENSE)。
