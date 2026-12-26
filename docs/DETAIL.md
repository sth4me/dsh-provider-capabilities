# 实现说明

## 为什么是原生增强

DSH `0.4.0-alpha.1` 的原生模型设置页负责添加/删除供应商、协议、Base URL、API Key、模型列表与模型编辑；升级后的 `0.4.0-alpha.2` 已实测同一配置 UI、原生 `llm-pi-ai` 写回与发现行为仍正常。`llm-pi-ai` 支持 `models[].reasoningEfforts`、`input`、`contextWindow`、`maxTokens` 与 `compat`，但官方发现器不会把上游公布的完整能力写入每个手写自定义路由。

本插件只补这一层：读取上游模型目录，按 DSH 原生插件配置维护模型列表（默认自动新增），只补缺失的元数据字段。没有自己的模型页面、供应商表单、请求代理或模型路由。`maxTokens` 永不自动填写，因为它会改变真实请求的默认输出上限，不只是说明性元数据。

## DSH 原生插件配置

`index.js` 默认导出形式是 `apply(ctx, config)`，并导出 `Config = Schema.object(...)`。唯一运行时依赖是官方小包 `@deepseek-ai/schemastery`（`~3.20.2-alpha.3`，由 pnpm 安装）；只声明 peer 在全新 profile 不会自动落到根 `node_modules`，独立导入会找不到，因此按官方插件做法列为普通 dependency。`cordis_inspect → Config.listConfigs` 只能证明 Loader 读到了 schema；要出现在原生设置和可写表单中，还缺下面两个必需环节。

```js
export const Config = Schema.object({
  strategy: Schema.union([
    Schema.const('fill'),
    Schema.const('add'),
    Schema.const('mirror'),
  ]).default('add').volatile(),
  intervalMinutes: Schema.natural().min(5).max(30).default(30).volatile(),
})
```

- `strategy` 只接受 `fill` / `add` / `mirror`，默认 **`add`**；其他字符串由 schema 拒绝。
- `intervalMinutes` 只接受 **5–30 的整数**，默认 **30**；4、31、小数、字符串、NaN 都被拒绝（运行时核验错误信息如 `expected number >= 5`、`expected number multiple of 1`）。
- **`.volatile()` 是设置页可见的必要条件**：DSH `dsh-settings` 的 `volatileForm()` 只保留最近祖先带 volatile 元数据的字段；没有 `.volatile()` 时即使 `Config.listConfigs` 显示 `status:"schema"`，`settings.describe()` 也不会返回该 namespace，`configForms.get()` 永远停在 `loading`。此前 v0.2.x 的原生配置实际不可在 UI 编辑，v0.3.0 修复。
- **读取当前值**：Cordis 把 volatile 字段包装为带 `.get()` 的活引用。`normalizeOptions()` 同时兼容普通值（单元/直接调用）与 `.get()` 活引用；`apply()` 不再冻结启动时的值，而是每轮 `reconcile` 前重新读取当前策略与周期。保存后即使不重新加载插件也能按新值执行；DSH 重载后新激活同样读取新值。
- **原生 UI 贡献（v0.3.1 修正层级）**：`client.js` 在浏览器通过 `window.__ModuleLoader__` 加载，只依赖 React 与 `slots`/`configForms`。同一张卡片注册两处：**`plugins.bundle.config` 以包名 `dsh-provider-capabilities` 为 key**，直接显示在原生插件详情默认「设置」标签、组件列表上方；另保留 `plugins.row.config` 的 `dsh-provider-capabilities#provider-capabilities`，进入组件详情仍可用。v0.3.0 只有组件级入口，用户必须在「包含的组件」里再点一次才看到控件，不符合“打开插件设置即可配置”的预期。
- **使用 DSH 的 ConfigForm**：插件级入口从 `ctx.configForms.get('provider-capabilities')` 取得宿主 `ConfigPageForm`，用 `React.useSyncExternalStore(subscribe, getSnapshot)` 订阅 `state`（`status`/`value`/`writable`/`revision`）；组件级入口共用同一实现。控件只做两个字段、禁用非法数值和调用 `mutate([{op:'set', path:[name], value}], expectedRevision)`。写入队列、schema 校验、revision 冲突保护、profile 落盘、热更新均由 DSH 负责；组件失败不影响 Host 自动维护。
- 单元测试直接调 `apply(ctx)` 时可用普通对象配置或带 `.get()` 的活引用；正常 DSH 激活时 `config` 由 schema 解析为 volatile 引用。`Config({})` 的原生解析结果必须用 `.get()` 读取默认值。
- **真实 UI 验证**：在隔离 `DSH_HOME` 用真实当前版本 Web Host 安装本包，用独立无界面浏览器打开原生 Plugins 页、点开插件卡片后**不点额外标签或组件行**，确认表单直接在默认设置页与组件列表上方出现；再操作控件/保存。不以 `Config.listConfigs` 代替 UI 验收。详细记录见 [EVIDENCE.md](../EVIDENCE.md)。

## 三种策略

核心纯函数 `syncCapabilities(profile, catalog, strategy)` 不修改输入对象，`mergeCapabilities` 保留为只补字段的兼容入口。

### `fill`：只补缺失字段（v0.1.0 行为）

只在已有 `profile.models` 里找目录证据并填缺失字段；不新增、不删除。适合想保持精确手选列表、只让缺失的档位/模态/上下文/名称自动补齐的用户。运行时为**按需联网**：只有模型仍有缺失字段才 GET 目录；目录已确认无可补字段后该指纹 settled，不周期带凭据请求。

### `add`（默认）：只增不删

1. 先执行 `fill` 的合并规则补齐已有模型缺失字段；
2. 遍历上游目录，按小写 id 去重，把配置里没有的 id 追加到 `models` 末尾；
3. 新条目只由目录明确给出的字段构造：`id`、可用时的 `name`、`contextWindow`（正安全整数）、`input`（只 text/image）、`reasoningEfforts`（只正档）；**没有 `maxTokens`**；
4. 现有模型（包括手动添加但目录没有的模型）原样保留；已有字段包括 `false`、手填名称、`maxTokens` 永不覆盖；
5. 永不自动删除。若用户手动删除了一个上游仍列出的模型，下一轮成功发现会重新追加它。

`add` 是周期模式：首次观察立即 GET，之后每 `intervalMinutes` 分钟再次 GET，即使配置指纹未变，否则无法发现上游上新。

### `mirror`：显式启用完整镜像（破坏性 opt-in）

在 `add` 全部行为之上：当且仅当目录 **非空**，删除配置里所有不在目录中的模型 id（含用户手填项、包括 `maxTokens` 等自定义设置的条目）；然后只保留上游目录列出的模型及上游新追加项。已有上游模型仍只补缺失字段、不覆盖已有值，新模型不写 `maxTokens`。

- 空目录（`catalog.size === 0`）、超时、网络/认证错误、非 2xx、无效 JSON、响应过大均**不删除**任何模型，保留原配置并退避。
- 自动模式（`add` / `mirror`）下，解析成功但目录为空会作为 `模型目录为空` 失败处理，30 秒后重试，不写入。
- 目录可能因分页、套餐、地区或上游故障不完整；`mirror` 会信任“成功的非空响应”为完整名单。这是明确的用户选择，不作为默认。
- `syncCapabilities` 内部还有 `catalog.size > 0` 防线；未知策略回退 `fill`（运行时 `normalizeOptions` 另行回退默认 `add/30`，但 schema 会拒绝未知值）。

## 发现条件、认证与网络边界

只匹配 `config.providers[id]` 同时满足：`api` 非空字符串、`baseURL` 为 http(s)、`models` 非空数组。对应原生“添加自定义供应商”的手写路由；未显式声明这些字段的内置官方目录不处理。若用户给内置 provider id 写了完整手写覆盖，同样按手写路由只补缺失。不处理只由其他插件运行时注册而不在配置中的路由。

| `api` | 目录地址 | 密钥头 |
| --- | --- | --- |
| `openai-completions` / `openai-responses` | `<baseURL>/models` | `Authorization: Bearer <apiKeyEnv 解析值>` |
| `anthropic-messages` | `<root>/v1/models?limit=1000`（`baseURL` 以 `/v1` 结尾时去掉再拼） | `anthropic-version: 2023-06-01`（已有不覆盖）、`x-api-key` |
| `google-generative-ai` | `<baseURL>/models?pageSize=1000` | `x-goog-api-key` |

- 配置的 `providers.<id>.headers` 大小写不敏感合并进发现请求；`accept: application/json` 仅在未配置时补，允许原生 headers 自定义 `Accept`/版本。
- 凭据通过 DSH `credentials.resolve(apiKeyEnv)` 内存解析；与原生 `normalizeApiKey` 同规则：trim 外层空白、非空、只含可打印 ASCII `\x21-\x7E`。声明了 `apiKeyEnv` 却缺失、为空、解析异常或含非法字符时本轮直接失败，不发无认证请求；没有声明时允许无认证 GET。
- 错误脱敏：`fetch`/`Headers` 原始异常可能包含非法头值（密钥），不进入日志。自定义 headers 先 `new Headers()` 预检；fetch 原始异常只映射固定安全分类（超时/取消/网络请求失败或请求头无效/其他请求失败），未知异常 `safeFailure` 只输出类名；配置写入拒绝也不回显原始 message。
- `redirect: 'error'` 不跟随重定向；15 秒超时；无 Cookie/代理/遥测。
- 响应上限 8 MiB：`Content-Length` 仅用于提前拒绝，真实限制用 `response.body.getReader()` 按实际收到的解压后字节累计；超过上限立即 `await reader.cancel()` 并抛安全错误，不先无界 `response.text()`，不用 UTF-16 字符数代替字节。
- 生命周期：每实例一个 `AbortController`，dispose 置停并 abort；超时与取消都作用于 fetch。关键 `await` 后检查 signal，`editor.edit` 同步回调开头拒绝已取消实例。

## 字段归一化

### 思考等级

来源：`reasoning_levels`、`supported_reasoning_levels`、`supportedReasoningLevels`、`reasoning_efforts`、`supported_reasoning_efforts`、`efforts`、`reasoning.efforts/levels/supported_levels`、`capabilities.reasoning.efforts/levels/supported_efforts`、`capabilities.reasoning_efforts`、`thinking.efforts/levels`。

每项可为字符串、描述对象 `{effort|level|id|name|value}` 或 `{low:{supported:true}, high:{supported:false}}` 映射。任何带 `supported:false` / `enabled:false` / `available:false` 的描述对象或外层 `reasoning` 对象（含 `capabilities.reasoning`）都不产出档位；`reasoning === false` 跳过。`x-high`/`extra-high` 归一为 `xhigh`；`none/off/disabled`、未知名称忽略。只有 `reasoning:true` 或 `supported_parameters:["reasoning"]` 没有明确档位时不造档。输出 `reasoningEfforts` 键值同名且只含正档，原生保留 `Default`（不设 `defaultEffort`）。

### 输入类型

显式证据：`modalities.input`、`architecture.input_modalities`、`input_modalities`、`capabilities.input_modalities/modalities.input` 等；或明确布尔：`vision`、`supports_vision`、`capabilities.vision.supported`、`capabilities.image_input.supported` 等。字符串按 token 精确归一：`text/input_text/text_only/text-only`→text；`image/input_image/image_url/images/vision`→image；`multimodal`→text+image；不做子串匹配（`textual`、`not-an-image` 不误中）。只输出 `text`/`image`，其余忽略；无证据不写。

### 上下文、名称和 `maxTokens`

- `contextWindow`：`context_window`、`contextWindow`、`context_length`、`max_input_tokens`、`inputTokenLimit`、`max_model_len`、`limit.context` 等；只接受正的**安全整数**（`Number.isSafeInteger`），小数不截断、直接跳过。
- `name`：`display_name`、`displayName`、`title` 或与 id 不同的普通 `name`；Gemini `models/xxx` 归一 id，不把 `models/` 前缀名当显示名。
- **不收集、不写 `maxTokens`**：原生/手填值原样保留；新模型与补全都不会产生该字段。
- 目录形状：顶层数组、`{data:[...]}`、`{models:[...]}`、`{models:{id:{...}}}` 映射；映射键是请求 id，嵌套 `id` 不覆盖键。映射只接受非 null 普通对象值；字符串/数字/null/数组等异常条目忽略且不生成 id-only 模型。否则上游异常 HTTP 200（如 `{models:{"error":"quota exceeded"}}`）会被误当成有效目录，`mirror` 甚至可能删掉全部真实模型；忽略后 catalog 为空，`add`/`mirror` 运行时按 `模型目录为空` 失败保留原配置。
- 重复 id：标量首条优先，`input`、`reasoningEfforts` 正档取并集，不被后到的稀疏行收窄。
- 只补缺失：`name` 为 `undefined/null/''`、`contextWindow` 为 `undefined/null`、`input === undefined`、`reasoningEfforts === undefined`；`false`、空数组、对象等已有值全保留。

## 运行时、周期与缓存

1. `apply(ctx, config)` 解析并守住选项（默认 `add/30`），创建实例缓存/取消器；首次观察在约 1.2 秒后，之后每 2 秒本地 tick，单实例防重入。
2. tick 通过 `runOutsideHmrContext()` 清掉激活时继承的 HMR AsyncLocalStorage 标记，读 `configEditor.entries()` 的 `llm-pi-ai` 配置；只处理可发现手写路由。
3. 每个供应商指纹 = `[providerId, api, baseURL, apiKeyEnv, sorted headers, modelIds]` 的 SHA-256。`activeKeys` 仅保留当前供应商指纹，离场目录缓存与 `failedKeys` 清理，内存不无限增长。
4. **`fill`**：
   - 无缺失字段：不联网；若该指纹已有成功目录则 `expiresAt=Infinity`，原生重拉清空后可用缓存补回；
   - 有缺失且无缓存/到期：GET；成功缓存 `now+5min`；预合并无变化则 settled（`Infinity`），停止周期凭据；有变化才进入写回；
   - 失败缓存 30 秒并去重告警。
5. **`add` / `mirror`**：
   - 无论是否有缺失字段都会按周期刷新；无缓存或 `expiresAt<=now` 时 GET；成功 `expiresAt = 抓取完成时刻 + intervalMinutes*60000`；空目录当失败；
   - 缓存有效时不联网，只做预合并；无变化保留原到期时间；有变化进入写回；
   - 失败（含空目录）替换为 `now+30s` 退避且无目录可用，原配置不动，继续按 30 秒重试直到成功；成功后 `failedKeys` 清除并恢复按配置周期。
6. 只有预合并确实 `changed` 才调用 `configEditor.edit(entry, current => ...)`。回调中读取**最新**配置，重新验证可发现、指纹仍等于取目录前的指纹、再跑 `syncCapabilities`；若并发修改或已 dispose 则跳过/抛内部 `NoChange`。只写有变更的供应商，其余配置保持。
7. 自己的写回改变模型 id 列表→指纹变化。成功后把原目录缓存/到期时间移到**新指纹** key 并删旧 key（成功/失败记录同理），所以下一个 2 秒 tick 命中缓存，不会因自身新增/删除立刻多打一次请求。原生配置若规范化导致 key 不同，最多多一次正常发现。
8. 成功日志只报策略与各供应商新增/移除/补全数量（模型数量，不是字段数）及“已有设置未覆盖”；失败只报安全分类。日志不写密钥。
9. dispose 清定时器、abort 在途工作；每个异步后与写入回调内再检查停止。

### HMR 异步上下文

激活代码运行在 DSH HMR 的 AsyncLocalStorage 事务里，Node 会把该上下文传播给激活内创建的定时器；定时回调中直接 `configEditor.edit()` 会被判 `HMR transactions cannot be nested`。`runOutsideHmrContext()` 在检测到 `hmr.executing.getStore()` 非空时以 `executing.run(undefined, callback)` 清旧标记；实际写入仍进入 HMR 自己的排他事务。`executing` 是原验证版本的私有字段，已在 `0.4.0-alpha.1` 源码核实并实测；升级到 `0.4.0-alpha.2` 后真实 Host 仍成功写回，若未来改名或改变接口，插件只记错误类名重试、不损坏配置。

`engines.dsh` 声明为 **`>=0.3.0-rc.1 <0.5.0-0`**。这不是从当前版本倒推：从 npm 公开版本列表确认 `0.3.0` 的最低 RC 为 `0.3.0-rc.1`，再把 **v0.3.2 的最终打包产物原样**（不再修改 engines）交给它的原生 CLI 安装到隔离 `DSH_HOME/profiles/web`。该版本真实的 Web Host 与独立无界面浏览器完成两项端到端验证：① 原生旧版插件列表点开本插件卡片后，默认详情页直接显示配置卡片，校验和保存 `fill/15` 写入 profile、恢复 `add/30` 成功；② 同一隔离 profile 中由原生 `llm-pi-ai` 配置一个只指向受控合成目录的探测供应商，真实 Host 上的插件只发 1 次 GET，经该版本配置编辑器追加新模型并补齐 `contextWindow`、`input:[text,image]`、`reasoningEfforts:{low,high,max}`，同时保留已有 `name`、`reasoningEfforts:false` 与 `maxTokens:4321`，新增模型不含 `maxTokens`。`0.4.0-alpha.1` 也实际验证了相同的原生配置 UI、默认值与 Host 写回。其他中间版本未逐版复跑，只声明落在 SemVer 范围内。

DSH 的兼容判定使用 SemVer 预发布规则。直接调用当前原生 `evaluatePluginCompatibility({name:'dsh-provider-capabilities',version:'0.3.2',engines:{dsh:'>=0.3.0-rc.1 <0.5.0-0'}}, {}, runtimeVersion)` 核验：`0.3.0-rc.1`、`0.3.0-rc.2`、`0.3.0-rc.4`、`0.3.0-rc.5`、`0.3.0`、`0.4.0-alpha.1`、`0.4.0`、`0.4.1` 返回无兼容性告警；`0.3.0-alpha.1` 与 `0.5.0-alpha.1` 返回 `engines.dsh` 不满足。SemVer 接受不等于每个候选版都实测。

HMR 上下文逃逸已在最低支持的 `0.3.0-rc.1`（v0.3.2 真实 Host 写回）及 `0.4.0-alpha.1` 实测有效。若更后续版本改变该私有实现或 `configEditor`/凭据接口，插件的异常处理会保留原配置并只写安全分类告警，不保证自动写入仍成功；这类破坏性变化需要按新版本适配并收窄或更新范围。

升级到 `0.4.0-alpha.2` 后（v0.3.3 复验）：该版本自带的升级指南列出的变更不涉及本插件的配置编辑器、设置/表单、凭据、原生槽位或 `llm-pi-ai` 模型配置接口；我们的定时器使用标准 `setTimeout`/`setInterval`，不依赖被改名的 `timer` 服务键。隔离真实 Web Host 上原生配置 UI 的显示、校验、保存与恢复全部通过，真实 Host 对本地合成目录只发 1 次 GET 并成功保留已有值、补缺、追加且不写 `maxTokens`。`0.4.0-alpha.2` 已加入实测清单；未逐版测试其他中间版本。

## 安全与不做

- 不直接读写 profile 的 `cordis.patch.yml`、不改 `app.asar`、不扫描其他文件或 IDE 凭据；模型配置写入只走 `configEditor.edit`。
- 无独立设置页、侧栏入口或独立供应商页；`client.js` 只注册到 DSH 原生插件配置槽位，配置读取/校验/落盘由 Host 的 `Config` 与 `configForms` 负责。
- 不写密钥到磁盘/日志/缓存明文，不跟随重定向，不带 Cookie，无系统/自定义代理，无遥测，不代理推理流量。
- `maxTokens` 永不自动写；`add` 不删除；`mirror` 只在成功非空目录下删除所有未列出的配置项，显式 opt-in；不按模型名过滤聊天/embedding，不猜能力。

## 测试

`npm install`（安装唯一运行时依赖 `@deepseek-ai/schemastery`，也供测试加载 `Config`），然后 `npm test`：v0.3.3 为 **31 项通过**。

- `test/capabilities.test.mjs` 21 项：v0.1.0 的方言/否定/输入 token/安全整数/重复 id/目录形状（异常标量/null/数组映射条目忽略）/URL/headers/指纹/只补缺失不修改输入；新增 `syncCapabilities` 的 fill、add、mirror（手填标量/maxTokens 保留、新模型不写 maxTokens、add 不删、mirror 空目录不删、非空目录含手填项删除、异常标量错误映射不新增/不删除、未知策略回退）。
- `test/plugin.test.mjs` 9 项：真实 Web `Response`/`ReadableStream`、真实 `AsyncLocalStorage`、内存编辑器/时钟替身；覆盖 HMR 上下文写入、凭据/headers 安全且不泄密、fetch 原始错误不回显、8 MiB 流式 cancel/UTF-8 字节、fill 稳定停止与缓存补回/离场清理、生命周期取消；新增原生 `Config` 默认值/边界/非法值拒绝、`add` 首查新增/重键不重复 fetch/到期重查/不同周期、`mirror` 成功非空增删/空与 HTTP503 保留/冷却重试/恢复收敛/异常 HTTP200 标量错误映射不写不删、真实定时器默认 `add/30` 启动与 dispose。替身不等同真实 DSH 验收；真实记录见 [EVIDENCE.md](../EVIDENCE.md)。
