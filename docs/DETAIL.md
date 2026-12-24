# 实现说明

## 为什么是窄插件

DSH `0.4.0-alpha.1` 的原生模型设置页已经负责添加/删除供应商、协议、Base URL、API Key、模型列表和模型编辑。`dsh-llm-pi-ai` 也已支持 `models[].reasoningEfforts`、`input`、`contextWindow`、`maxTokens` 与 `compat`。缺的只有一环：对官方没内置的自定义路由，它的发现器只映射少量基础字段，不把上游公布的思考档位与输入模态写入模型配置。

本插件只补这一环（且只补元数据：不写 `maxTokens`），不重新实现 Provider UI、模型选择器、流式转发或认证表单。

## 发现条件

只匹配 `config.providers[id]` 满足以下全部条件的路由：

1. `api` 为非空字符串；
2. `baseURL` 为 `http(s)://...`；
3. `models` 是非空数组。

这对应 `llm-pi-ai` 的手写/原生“添加自定义供应商”保存后的路由。未显式声明 `api`、`baseURL` 或 `models` 的官方内置目录不处理；若用户自行给内置 provider id 写了完整的手写覆盖，它同样会被当作手写路由只补缺失值。由其他插件通过 `piAiProviders.register()` 运行时注册、不存在于配置中的路由不在本插件范围内。

## 目录端点、认证与网络边界

| `api` | 目录地址 | 密钥头 |
| --- | --- | --- |
| `openai-completions` / `openai-responses` | `<baseURL>/models` | `Authorization: Bearer <apiKeyEnv 解析值>` |
| `anthropic-messages` | `<root>/v1/models?limit=1000`（`baseURL` 以 `/v1` 结尾时去掉后再拼） | `anthropic-version: 2023-06-01`（已有则不覆盖）、`x-api-key` |
| `google-generative-ai` | `<baseURL>/models?pageSize=1000` | `x-goog-api-key` |

配置中的 `providers.<id>.headers` 会合并进发现请求，大小写不敏感；`accept: application/json` 仅在未配置时补。`headers` 以原生配置为准，因此允许自定义 `Accept` / `anthropic-version` 覆盖默认值。密钥从 DSH `credentials.resolve(apiKeyEnv)` 获取，密钥值只存在于这次请求内存，不进入配置、日志或缓存键明文。

- **密钥校验**：与 DSH `normalizeApiKey` 相同——先去外层空白，再要求非空且只含可打印 ASCII（`\x21-\x7E`，不含空格）。若供应商声明了 `apiKeyEnv` 但凭据服务不可用、解析失败、返回空值、为空或含非法字符，本轮直接失败，不发送无认证请求；警告只报安全类别。没有声明 `apiKeyEnv` 时允许无认证 GET（适用于自己带 Authorization header 或公开目录）。
- **日志脱敏**：`fetch` / `Headers` 的原生 `TypeError` 可能包含完整非法头值（密钥）。插件在发请求前先经 `new Headers()` 验证自定义头；对 fetch 的原始异常只映射成固定的安全描述（请求超时、网络请求失败或请求头无效等），绝不记录 `error.message`。`safeFailure()` 对未知异常只保留错误类名；DSH 配置拒绝原因也只记类名。`apiKeyEnv` 引用名/供应商 id 可进日志，密钥不可。
- **重定向与超时**：`redirect: 'error'`，不跟随重定向；15 秒超时后中止。
- **响应大小**：上限 8 MiB，按实际收到的（已解压）响应流字节数计数。先看 `Content-Length` 仅用于提前拒绝；真正的限制通过 `response.body.getReader()` 逐块累计，超过上限立即 `await reader.cancel()` 并抛安全错误；不使用无界 `response.text()`，也不以 UTF-16 字符数代替字节数。允许仅因超限等错误取消流，随后关闭连接。
- **停止时的请求**：`apply()` 为每个实例持有 `AbortController`；dispose 时置 `stopped` 并 abort。fetch 使用的 signal 同时响应超时与生命周期。每个 `await` 后检查是否已停止，`editor.edit` 的同步回调开头再次检查；已停止的实例不会提交过期的合并结果，也不会写成功日志。若配置已进入 DSH 自身不可中断的原子提交阶段，以 DSH 的排他事务为准，但插件不再发起新操作。

## 字段归一化

### 思考等级

只接受明确的“支持档位列表/集合”。来源包括：

- `reasoning_levels`、`supported_reasoning_levels`、`supportedReasoningLevels`；
- `reasoning_efforts`、`supported_reasoning_efforts`、`efforts`；
- `reasoning.efforts/levels/supported_levels`；
- `capabilities.reasoning.efforts/levels/supported_efforts`、`capabilities.reasoning_efforts`；
- `thinking.efforts/levels`。

每项可以是字符串、描述对象（`{effort|level|id|name|value: "..."}`），或 `{ low: { supported: true }, high: { supported: false } }` 映射。**任何带 `supported: false` / `enabled: false` / `available: false` 的描述对象或外层 `reasoning` 对象都不产出档位**；`item.reasoning === false`、`item.capabilities.reasoning.supported === false` 同样跳过。`x-high` / `extra-high` 归一为 `xhigh`；`none/off/disabled` 及未知名称忽略。

如果上游只说 `reasoning: true` 或 `supported_parameters: ["reasoning"]`，但没有明确档位，则不写。输出按固定顺序映射为 DSH 的 `reasoningEfforts`，键值同名（如 `high: "high"`），不含 `off`——因此原生内置 `llm-pi-ai` 路径保留 `Default`（未设 `defaultEffort`）。

### 输入类型

显式证据取 `modalities.input`、`architecture.input_modalities`、`input_modalities`、`capabilities.input_modalities`、`capabilities.modalities.input` 等；或明确的布尔能力（`vision`、`supports_vision`、`capabilities.vision.supported`、`capabilities.image_input.supported` 等）。字符串模态按 token 精确归一：`text/input_text/text-only` → text，`image/input_image/image_url/images/vision` → image，`multimodal` → text + image；不做子串匹配（`textual`、`not-an-image` 不会误中）。DSH 模型配置仅表达 `text` 和 `image`，其余模态不会写入；没有证据或只声明不支持的输入类型时不写。

### 上下文窗口、名称与 `maxTokens`

- 上下文窗口取 `context_window`、`contextWindow`、`context_length`、`max_input_tokens`、`inputTokenLimit`、`max_model_len`、`limit.context` 等；只接受正的**安全整数**。小数（如 `0.5`）不截断，直接跳过，避免产生非法 `0` 导致 DSH schema 拒绝整批写入。
- 名称取 `display_name`、`displayName`、`title`，或与 id 不同的普通 `name`。Gemini `models/xxx` 会归一为 id，且不把带 `models/` 前缀的原始 name 当作显示名。
- **不收集、不写入 `maxTokens`**：DSH 的 `maxTokens` 是真实请求的默认输出上限，不只是能力说明；自动写入会改变计费/延迟或向网关发原本没发的参数。原生发现本来已填的 `maxTokens` 或用户手写的值原样保留，插件不碰。

### 重复 id、目录形状与只补缺失

- 目录支持顶层数组、`{data: [...]}`、`{models: [...]}`（Gemini），以及 `{models: {id: {...}}}` 映射；映射的键是请求 id，嵌套 `id` 只作回退，不会覆盖键。
- 同 id 重复出现时，首个标量证据（显示名/上下文）保留；`input` 取并集，`reasoningEfforts` 取正档并集，避免后面更稀疏的行收窄能力。
- `mergeCapabilities()` 不修改输入对象，只填：`reasoningEfforts === undefined`、`input === undefined`、`contextWindow` 为 `undefined/null`、`name` 为 `undefined/null/''`。已有 `false`、数组、对象、字符串、数字都视为用户/上游已声明，绝不覆盖；`maxTokens` 从不填写。

## 运行时与缓存

1. `apply()` 首次延迟 1.2 秒、之后每 2 秒观察，同一实例同一时刻只跑一轮；dispose 清理定时器并中止在途工作。
2. 读取 `configEditor.entries()` 中 `id === 'llm-pi-ai'` 的当前配置；只处理符合发现条件的手写供应商。
3. **先判缺失，再决定是否联网**：`hasMissingCapabilities(profile)` 为 false（相关字段都有值，含显式 `false`）时不发任何请求；若该指纹已有成功缓存则标记为 settled（无限期），以后原生重新拉取清空字段可用缓存补回而无需再次带凭据联网；复杂目录下仍缺字段但上游填不了的，下次合并无变化时同样标记 settled，定时器不再联网。
4. 配置指纹 = provider id、协议、地址、密钥引用名、headers、模型 id 列表的哈希。成功目录在指纹下缓存（初始 5 分钟；确认无可补字段后 settled）；请求失败后从失败完成时刻起冷却 30 秒；定时器本身只读内存。离开当前配置的指纹，其目录缓存与失败记录会被清理，内存不无限增长。注意：指纹未变时不会轮询上游是否给同一批 id 新增能力；需要重启插件或让供应商配置变化（如重新拉取/增减模型）才会重新发现。
5. 只有预合并确实产生缺失字段才调用 `configEditor.edit(entry, current => ...)`；在回调中基于**最新**配置重新核对指纹与合并，只改需要补的供应商/模型。若期间被其他配置变更抢先或已 dispose，本次放弃（抛内部 `NoChange`），下一轮再试。由于 DSH `configEditor.edit` 的常规字段修改会串行化并热重载 `llm-pi-ai`，不回写 `cordis.patch.yml` 文件的原始文本。
6. 写回的配置由 DSH 校验并热重载；之后全部使用 DSH 原生选择器、思考下拉、模型编辑器与请求链路。若写入失败，插件只记安全类名并用缓存重试；缓存到期后会重新读取上游。

### HMR 异步上下文

插件经插件管理器安装/重载时，`apply()` 运行在 DSH HMR 的 `AsyncLocalStorage` 事务里。Node 会把该异步上下文传播给在 `apply()` 内创建的定时器；即使激活已经结束，之后在定时器回调里调用 `configEditor.edit()` 也会被 HMR 判为“事务嵌套”（`HMR transactions cannot be nested`）。

因此每次定时回调先经 `runOutsideHmrContext()`：仅当检测到 `hmr.executing.getStore()` 非空时，用该存储的 `run(undefined, callback)` 清掉继承的旧标记，再执行检查；真正的配置写入仍由 `configEditor.edit()` 进入 HMR 自己的串行事务。HTTP 请求与异步续体都在这个清理后的上下文里创建。`executing` 是当前 HMR 实现的私有字段；我们在 `0.4.0-alpha.1` 上源码核实并实测，因此 `engines.dsh` **精确锁定该版本**。若后续 DSH 改名，写入会被拒绝并只记错误类名重试，不会损坏配置；升级 DSH 后必须重新验证并更新插件，不能假定兼容。

## 安全与不做的部分

- 不直接读写 profile 的 `cordis.patch.yml`，不修改 `app.asar`，不扫描其他文件或 IDE 凭据；写入只走 `configEditor.edit`。
- 不跟随 HTTP 重定向、不发 Cookie、不用系统代理/自定义代理；仅请求用户在原生供应商里配置的目录地址。
- 不收集遥测，不记录密钥/原始错误（原始 `fetch` 错误可能含密钥），日志不写文件（只发 DSH Host logger/console，内容均为本插件构造的安全文案）。
- 无 Client 代码、无 slot、无自定义设置页；成功/失败状态通过 Host 日志输出。
- 不提供 `off/none` 选择项、自动 `maxTokens`、模型名启发式、多账号/OAuth/额度、代理、非 `llm-pi-ai` 协议。

## 测试

`node --test test/capabilities.test.mjs test/plugin.test.mjs`：24 项。`test/plugin.test.mjs` 用内存编辑器替身与真实 `AsyncLocalStorage` 验证：继承 HMR 上下文仍可写入、幂等与 settled 后停止联网、原生重拉清空用缓存补回、离场缓存清理、凭据/自定义头非法或缺失时不联网且不泄密、fetch 原始异常不回显、虚报/缺失 Content-Length 的流式截断与取消、UTF-8 字节计数、fetch 在途与等待 edit 时取消不回写、真实定时器 apply/dispose。替身不替代真实 DSH 验收；真实 profile 记录见 [EVIDENCE.md](../EVIDENCE.md)。
