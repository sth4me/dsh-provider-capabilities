# Changelog

## 0.3.3 — 2026-12-26

### DSH `0.4.0-alpha.2` 升级复验

- **升级面**：核对 alpha2 自带升级指南；变更未涉及本插件依赖的配置编辑器、设置/表单、凭据、原生插件槽位或 `llm-pi-ai` 模型配置接口。插件定时器使用标准 `setTimeout`/`setInterval`，不依赖迁移到 `std:timer` 的 Cordis timer 服务，因此无需代码迁移。
- **当前运行实例**：`Runtime.getVersion` 返回 `0.4.0-alpha.2`，插件 `0.3.2` bundle 已启用，Host `Config.listConfigs` 可读该插件 `schema`，Client `plugins.bundle.config` 对应贡献 active。未更改用户 profile 中已有设置。
- **隔离原生 UI**：将 v0.3.2 最终发布包通过公开 alpha2 CLI 安装到新的隔离 profile，真实 Web Host + 独立无界面浏览器打开插件卡片即见原生配置卡片。初始 `add/30`；周期 `4` 被拦截；`fill/15` 保存成功并落入隔离 profile；恢复 `add/30` 成功；页面零错误。
- **隔离真实 Host**：alpha2 真实 Host 连接本地受控合成目录，插件只发 1 次 GET；保留已有 `name`、`reasoningEfforts:false`、`maxTokens:4321`，补齐 `contextWindow:222222` 与 `input:[text,image]`；追加 `Probe New` 及其上下文、输入类型与正档思考等级，新模型不含 `maxTokens`。没有连接真实模型上游。
- **范围不变**：`engines.dsh` 仍为 `>=0.3.0-rc.1 <0.5.0-0`；已实测清单增加 `0.4.0-alpha.2`。本次仅版本号、验证记录、文档与发布说明变化，Host/Client 运行代码、依赖和默认值不变。自动化测试 **31 项全部通过**，并重新运行市场仓库的 README 生成校验。

## 0.3.2 — 2026-12-25

### 兼容范围：按完整功能实测，最低要求 DSH `0.3.0-rc.1`

- 此前 `engines.dsh = >=0.2.3-alpha.4 <0.5.0-0` 的下界来自 v0.2.x 的 Host 自动写回实验；它没有覆盖 v0.3.x 新增的原生配置 UI，不应拿旧版 Host 结果代替完整兼容性。现声明 **`>=0.3.0-rc.1 <0.5.0-0`**；`0.3.0` 的最低 RC 为 `0.3.0-rc.1`，更早版本不再在支持范围。
- **最低 RC 原生 UI**：用 npm 公开的 `@deepseek-ai/dsh@0.3.0-rc.1` 自带 CLI 把 v0.3.2 最终候选包装进隔离 profile，真实 Web Host + 独立无界面浏览器打开已安装插件卡片。无需另点组件行，页面直接出现策略/周期/保存还原；默认 `add/30`，`4` 被拦截，`fill/15` 保存写入 profile，恢复 `add/30` 成功，无页面错误。
- **最低 RC 真实 Host**：同一版本隔离 profile 配置一个仅指向本地受控合成目录的供应商。Host 启动后插件只发 1 次 GET；现有手填模型保留 `name`、`reasoningEfforts:false`、`maxTokens:4321`，补齐 `contextWindow:222222` 与 `input:[text,image]`；追加 `probe-new` 及名称、上下文窗口、输入类型、正档思考等级，新模型不含 `maxTokens`。
- **当前版本**：`0.4.0-alpha.1` 继续作为已验证基线（同一原生 UI 与 Host 写回）；其余中间版本未逐版运行。DSH 原生 `evaluatePluginCompatibility()` 对上述范围接受 `0.3.0-rc.1` 至 `0.4.x`，拒绝 `0.3.0-alpha.1` 与 `0.5.0-alpha.1`。
- 仅调整版本范围、版本号与验证文档；Host/Client 运行代码、默认值、网络与写入语义不变。自动化测试 **31 项全部通过**。详细记录见 [EVIDENCE.md](EVIDENCE.md)。

## 0.3.1 — 2026-12-25

### 修复：插件「设置」主页直接显示配置，不再藏在组件里

- v0.3.0 只把表单注册到 `plugins.row.config`，用户打开插件卡片的原生 **设置** 标签时只看到「包含的组件」，必须再点进组件才能看到策略和周期，容易被认为配置不存在。
- 现把同一张原生卡片同时注册到插件级 `plugins.bundle.config`（key 为包名 `dsh-provider-capabilities`），并把 `configForms.get('provider-capabilities')` 接到 `React.useSyncExternalStore`。打开插件卡片默认的 **设置** 页，即可在「包含的组件」上方直接看到策略下拉、周期输入、保存/还原；组件行入口保留。
- 真实验收按用户路径：隔离 `DSH_HOME` 安装打包产物并启动真实 Web Host，用独立无界面浏览器打开 Plugins → 点开 **DSH 模型发现增强**，**不额外点击标签或组件行**，表单即直接可见；初始 `add/30`；周期 `4` 被拦截；保存 `fill/15` 成功并写入隔离 profile；恢复 `add/30` 成功；页面零错误。
- 自动化测试仍为 **31 项全过**；UI 贡献回归改为断言同时注册插件级和组件级槽位、两处共用同一组件、通过 `configForms` 的 `provider-capabilities` namespace 订阅。
- `engines.dsh` 与 Host 运行逻辑不变；UI 真实验收版本仍为 `0.4.0-alpha.1`。

## 0.3.0 — 2026-12-25

### 修复：原生插件设置页现在真正可配置

- **根因一**：DSH 只把带 `.volatile()` 的 Config 字段暴露给 `settings.describe()` / `configForms`。v0.2.x 的 `strategy` 与 `intervalMinutes` 只有 `.default()`；虽然 `Config.listConfigs` 报 `schema`，设置镜像里却没有该 namespace，表单只能停在加载态。现两字段均声明为 volatile，并按 Cordis 活引用 `.get()` 读取。
- **根因二**：原生 Plugins 页只显示注册到 `plugins.row.config` / `plugins.bundle.config` 的贡献，Host 导出 `Config` 不会自动生成表单。新增很小的浏览器入口 `client.js`（`exports["./client"]` + `dsh.client`），只注册到原生 `plugins.row.config` 槽位，使用宿主传入的 `ConfigForm` 保存，没有独立设置页。
- **页面控件**：策略下拉（`fill` / `add` / `mirror`，说明各语义）、周期数字输入（5–30，step 1）、保存/还原按钮与中英双语标签；非法周期本地禁用保存并提示，只读/加载/不可用有明确状态。写入、schema 校验、revision 保护、落盘与热生效仍由 DSH 原生机制负责。
- **实时生效**：`apply()` 每轮重新读取 volatile 配置的当前 `.get()` 值，策略/周期调整不会继续使用启动时冻结的旧值。
- **验证**：在隔离 `DSH_HOME` 的真实 `0.4.0-alpha.1` Web Host + 独立无界面浏览器中完成 UI 验收：表单真实可见；初始 `add/30`；输入 `4` 被拦截；保存 `fill/15` 成功并写入隔离 profile；恢复 `add/30` 成功；无页面错误。自动化测试 31 项通过（原生 Config 测试改为校验两个字段的 volatile getter 与活引用更新，并新增 Client 打包/槽位注册回归）。详见 [EVIDENCE.md](EVIDENCE.md)。
- **兼容边界**：`engines.dsh` 未改变。旧版验证是 v0.2.x Host 自动写回；v0.3.0 的新 Client 表单未在旧版逐版复跑，不把旧版 Host 结果当作其 UI 已验证。

## 0.2.3 — 2026-12-25

### DSH 兼容下界按旧版实测修正

- 在隔离的 npm 安装环境中实际启动多个历史 DSH 版本，用同一份插件代码、隔离 profile、合成模型目录和真实 Host 配置编辑器验证端到端写回，不再从当前版本或官方声明建议猜测下界。
- **通过真实写回**：`0.2.3-alpha.4`、`0.3.0-rc.4`、`0.4.0-alpha.1`。三者都加载了插件、请求合成目录，并由各自版本的原生配置编辑器把 `name`、`contextWindow`、`input`、`reasoningEfforts` 写回 profile；当时只启动一次、每个成功版本仅发出一次目录 GET。
- **未能完成写回**：`0.2.1-alpha.5` 插件可加载、可请求目录，但旧版配置编辑器在 `recompose` 报 `profile reload requires the root Include entry`；`0.2.1-rc.1`、`0.2.2-alpha.2` 也未写回。未把这些版本的内部失败归因于用户配置不当。
- **不可判定**：`0.2.3-alpha.1` 的 npm 发布包在隔离安装后自身 CLI 因依赖导出不匹配无法启动；`0.2.2-rc.3` 的隔离运行没有观察到插件请求，不能据此断言该版本支持或不支持。
- 因此 `engines.dsh` 改为 `>=0.2.3-alpha.4 <0.5.0-0`：从最早完整验证成功的版本起，到已验证的 `0.4.0-alpha.1` 所在版本线；不包含未验证的 `0.5+`，也不宣称范围内每个中间版本或全部更早版本已逐版测试。DSH 原生 `evaluatePluginCompatibility()` 已确认会接受三个实测版本并拒绝更早的失败样本和 `0.5.0-alpha.1`。
- 运行逻辑、原生配置 schema、默认值与 v0.2.2 相同；测试仍为 30 项。

## 0.2.2 — 2026-12-25

### 兼容性声明

- `engines.dsh` 从精确版本 `0.4.0-alpha.1` 调整为 SemVer 范围 `^0.4.0-alpha.1`，与 DSH 官方 `dsh-version.md` 的声明方式一致。
- DSH 的兼容判定以运行版本匹配 `engines.dsh` 并让预发布参与范围：新范围接受 `0.4` 版本线中从 `0.4.0-alpha.1` 开始的后续预发布、候选版、正式版和补丁版，同时排除未声明支持的 `0.3.x` 与 `0.5+`。不再因精确字符串拒绝同一兼容线的下一版本。
- 已实测基线仍是 `0.4.0-alpha.1`；`0.4` 后续版本未逐版实测。HMR 私有字段继续做运行时特性检测，若未来内部实现变化导致无法写入，插件保留原配置并告警。运行逻辑无其他变化。

## 0.2.1 — 2026-12-25

### 展示与文档

- 插件中文展示名改为 **DSH 模型发现增强**，英文展示名改为 **DSH Model Discovery Enhanced**；包名、bundle 标识和功能不变。
- 同步更新 README、实现说明、验证记录、更新日志与本地化文案；示例与测试夹具只使用通用或保留域名和合成数据。

## 0.2.0 — 2026-12-24

### 新增：原生插件配置与自动模型目录维护

- 导出 DSH 原生 `Config = Schema.object(...)`（运行时 `Config.listConfigs` 可读到 `status: "schema"`）：
  - `strategy`: `fill` / `add` / `mirror`，默认 **`add`**；
  - `intervalMinutes`: **5–30 的整数**，默认 **30**；不合法值由 schema 拒绝。
- **`add`（默认）**：首次约 1.2 秒后立即读取上游目录，之后每 `intervalMinutes` 分钟重读；自动追加配置中不存在的上游模型 id 并补齐其能力字段；永不自动删除；手动/已有模型与值保留。新增条目只由目录字段构成，不含 `maxTokens`。
- **`fill`**：保留 v0.1.0 行为，只补已有模型缺失字段，不新增/删除，也不做周期联网。
- **`mirror`（破坏性 opt-in）**：在成功、格式有效且非空的目录下，新增新模型并删除所有不在目录中的配置模型（包括手填项）；超时、HTTP 错误、无效 JSON、空目录等一律保留原配置并退避。
- 目录安全：`{models:{id:{...}}}` 映射只接受对象值；异常 HTTP 200 的标量/null/数组条目（如 `{"models":{"error":"quota exceeded"}}`）会被忽略并视为空目录，不追加伪模型、不触发 `mirror` 删除。
- 周期刷新会重新发送配置凭据（自动发现必需）；`fill` 不周期联网。失败从完成时刻冷却 30 秒并去重重试；自身写入后用新配置指纹复用同一目录缓存与到期时间，不额外重复请求。
- 依赖：唯一运行时依赖为官方小包 `@deepseek-ai/schemastery`（`~3.20.2-alpha.3`，与 DSH 同款，由 pnpm 正常安装）；隔离 profile 的 tarball 安装、导入与 schema 验证见 EVIDENCE。`engines.dsh` 仍精确锁定 `0.4.0-alpha.1`。

### 验证

- 自动化测试由 24 增至 **30 项全部通过**：21 项纯函数（新增 fill/add/mirror 纯同步语义）、9 项运行时（新增原生 Config 默认/5–30 整数/非法值拒绝、add 周期与重键、mirror 仅成功非空才增删/失败保留/恢复收敛）。
- 受测 DSH `0.4.0-alpha.1` 重载后插件为 `active`，原生 `Config.listConfigs` 返回 `schema`；默认 `add` 首查后配置保持稳定。详见 [EVIDENCE.md](EVIDENCE.md)。

## 0.1.0 — 2026-12-24

首个公开版本。经过发布前独立审查，阻塞项已修复，无已知未修复的发布阻断问题。

### 功能

- 无界面 Host-only DSH bundle，**精确限定 DSH `0.4.0-alpha.1`**。
- 观察原生 `llm-pi-ai` 手写自定义供应商（`api + baseURL + models`），从上游模型目录自动补全缺失的 `reasoningEfforts`、`input`、`contextWindow` 与显示名；支持兼容网关自定义方言（如 `reasoning_levels`、`modalities`）、OpenRouter 风格、Anthropic、Gemini 常见目录方言及 `{models:{id:{...}}}` 映射。
- 只补缺失、不覆盖已有值；不猜档位（只有 `reasoning:true` 无清单、或标了 `supported/enabled/available:false` 的一律不写）；不写 `none/off`，保留原生 `Default`。
- **不自动写 `maxTokens`**：DSH 会将其作为真实请求的默认输出上限，而非纯说明元数据。
- 正常关闭/重载即中止在途请求并阻止过期写回；缓存按指纹保存并清理离场项，补齐或确认无可补字段后停止定时联网，不再每 5 分钟重复带凭据请求。

### 安全加固

- 凭据按 DSH 原生 `normalizeApiKey` 规则校验（trim、可打印 ASCII）；已声明凭据引用缺失/非法时本轮不联网。
- 不记录原始 fetch/Headers 异常文本（可能内嵌非法密钥值），只记录插件构造的安全分类/错误类名；非法自定义 header 在请求前拒绝。
- 响应体按解压后实际字节流计数，超 8 MiB 立即 `reader.cancel()`；不信任可缺失/虚报的 `Content-Length`，不先无限 `text()`。
- 使用 DSH 凭据服务与原生 headers；不跟随重定向、15 秒超时、无代理、无遥测、无密钥落盘。

### 验证

- 24 项测试（18 项纯函数 + 6 项插件运行时/安全/生命周期），覆盖 HMR 异步上下文、停止联网、重拉用缓存补回、凭据/错误脱敏、流式上限、dispose 在途取消。
- 在受测 DSH `0.4.0-alpha.1` 环境中完成真实安装、自动补全与运行时验收（见 [EVIDENCE.md](EVIDENCE.md)）。
