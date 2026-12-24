# dsh-provider-capabilities

给 DeepSeek Harness（DSH）用的**隐形能力补全插件**：你在 DSH 原生「模型」设置里添加自定义模型供应商后，它自动读懂上游公布的模型目录，把 DSH 自己发现不到的**思考等级、输入类型、上下文窗口、显示名**补进原生模型配置。

**没有新的模型页、没有自己的供应商入口、不代理请求。** 你继续用 DSH 原生的模型选择器、思考等级下拉框和模型编辑器。

- 适用：精确限定 DSH `0.4.0-alpha.1`（实测版本，其他版本请先不要装）；`llm-pi-ai` 自定义供应商；OpenAI Chat / OpenAI Responses / Anthropic / Gemini 四种协议。
- 不适用：代理、OAuth/账号池/额度、非 `llm-pi-ai` 的专属 Provider、按模型名字猜能力。

> 普通用户看「[效果](#效果)」和「[立即安装](#立即安装)」即可；想贡献代码看「[开发与测试](#开发与测试)」。实现与安全边界详见 [docs/DETAIL.md](docs/DETAIL.md)，本机实测见 [EVIDENCE.md](EVIDENCE.md)。

## 效果

在 DSH 原生「设置 → 模型 → 添加 → 自定义模型 API」里填好供应商地址、密钥和模型后，**保存即生效**：

- 上游明确公布正档（`minimal / low / medium / high / xhigh / max`）的模型，原生思考等级下拉框自动出现对应选项，并保留 **`Default`**；
- 上游明确公布图像输入的模型，原生模型编辑器里自动启用 `text` + `image`；
- 缺失的上下文窗口、显示名自动补齐；**不自动写 `maxTokens`**：DSH 会把它当成每次真实请求的默认输出上限，而不只是说明性元数据，插件不应背着你改变请求行为；
- 你手改过的任何字段一律保留，**只补空白**；上游没有明确公布的字段不猜；
- 不写 `none/off` 档，所以原生内置路径下默认档仍是 `Default`（不指定档位，交给上游默认）。

本机在原生 `magpie` 供应商（89 个模型）上的实测：自动补全 **58 个模型**的 `reasoningEfforts`、**69 个模型**的 `input`；DSH 运行时实际返回：

```text
reasoning.efforts: [low, high, max]
reasoning.defaultEffort: 未设置  ← 原生选择器保留 Default
inputModalities: ["text", "image"]
```

## 立即安装

发布版本：**v0.1.0**。要求 DSH `0.4.0-alpha.1`；无需额外 npm 依赖，无安装脚本。

### 给人：DSH 原生界面（推荐）

1. 打开 DSH，进入 **Plugins / 插件** 页面，点 **Add plugin / 添加插件**；
2. 填入下面的 Git 地址并安装：
   ```text
   github:sth4me/dsh-provider-capabilities#v0.1.0
   ```
3. 安装完成后插件应显示为已启用；打开 **设置 → 模型**，给任意自定义供应商「添加/拉取模型」并保存，稍等 1–2 秒即可看到自动补全后的思考等级下拉和视觉输入标记。不需要新开会话。

> 想去掉版本锁定、跟 `main` 最新版：用 `github:sth4me/dsh-provider-capabilities`（不加 `#v0.1.0`）。

### 给人：命令行

已经装了 `dsh` CLI（`dsh` 在 `PATH` 中）且 `pnpm` 可用时，复制执行：

```powershell
dsh plugin --profile desktop add "github:sth4me/dsh-provider-capabilities#v0.1.0"
```

- 把 `desktop` 换成你要安装的 profile 名（桌面版通常就是 `desktop`）；
- **桌面版必须在完全退出 DSH 后运行**（官方 CLI 的要求，先初始化过一次 profile）；装完重新打开 DSH；
- 成功后插件会自动被选入该 profile 并启用；卸载用 `dsh plugin --profile desktop remove dsh-provider-capabilities`（同样在退出 DSH 后）。
- 本仓库是 bundle，**不要**用 `npm install` 装到别的目录，也不需要手工编辑 `package.json` 或 `cordis.patch.yml`。

### 给 AI agent：直接复制下面这段发给它

```text
请帮我安装 DSH 插件 dsh-provider-capabilities，仓库是 https://github.com/sth4me/dsh-provider-capabilities 。先阅读仓库 README 的「给 AI agent 的安装说明」，用 DSH 官方安装机制把它装进我当前的 DSH profile 并确认插件行真正处于 active；不要手工写 profile 配置。安装后验证原生模型配置里的 reasoningEfforts/input 已自动补全、Default 仍保留、已有值未被覆盖。遇到不兼容、权限或需要重启的情况先停下来告诉我。
```

#### 给 AI agent 的安装说明

如果你就是收到上述请求的 agent：

1. **先确认环境**：DSH 版本应为 `0.4.0-alpha.1`（可升级后再装）；需要改的是用户**当前使用的那个 profile**。不要从本仓库运行任何安装脚本或 `npm install`。不要手工编辑 profile 的 `package.json`、`pnpm-lock.yaml`、`cordis.patch.yml`；安装和配置写入都走 DSH 自己的机制。
2. **首选：DSH 的 `plugin_manager` 工具**（若你的会话有该工具，且权限允许改变 profile；需要 DSH 恰好为 `0.4.0-alpha.1`）：
   - 调用 `plugin_manager`：
     ```json
     { "action": "install_bundle", "target": "github:sth4me/dsh-provider-capabilities#v0.1.0" }
     ```
   - 读取返回结果的 `application` / `enabled` / `warnings` / `stage`。成功应为已启用并已应用；若返回需要重启或失败，不要谎报成功，把诊断告诉用户。本包没有依赖与安装脚本，正常不会有待批准的构建脚本。
   - 用 `list_plugins`（或等价运行时检查）确认：存在 `moduleName = "dsh-provider-capabilities"`、`enabled = true`、`fiberPhase = "active"` 的行；仅“安装命令退出 0”不等于插件在运行。
3. **备选：命令行 agent**，只在你确实有 `dsh` CLI 且能安全操作目标 profile 时：
   ```powershell
   dsh plugin --profile <profile> add "github:sth4me/dsh-provider-capabilities#v0.1.0"
   ```
   对 `desktop` profile：DSH 必须已完全退出（不要擅自结束用户进程；用户不配合就让他在 DSH 的 Plugins → Add plugin 界面粘贴上面的 Git 地址）。命令成功后重新打开 DSH。
4. **验收（插件 active 后最多等待一个轮询周期 2 秒 + 上游目录响应时间）**：
   - 若 profile 中**还没有** `api + baseURL + models` 齐全的自定义供应商，配置暂时不会变化，这是正常的；插件只在用户添加这种供应商后才有事可做。
   - 若有这样的供应商：查看其 `models`，应只在缺失处多出 `reasoningEfforts`（仅正档，如 `low: low`、`high: high`）、`input`（`text` / `image`）、缺失的 `contextWindow`/`name`；用户原来的 `maxTokens` 及其他任何已有值、已有 `reasoningEfforts`/`input` 不得被改，插件也不得自动新增 `maxTokens`。
   - 能在运行中的 DSH 上读到模型解析结果时，确认 `reasoning.efforts` 含该模型支持的档位且 `reasoning.defaultEffort` 未设置（即保留 Default）。不要为了测试而改动用户当前的模型选择或发送真实计费请求。
   - 若供应商目录暂时不可达，插件会保留原配置并退避重试；报告“已安装但目录拉取失败”，不要把它说成成功补全。
5. **安全**：插件运行时只会向用户在原生配置里填写的模型目录地址发 GET 请求，用原生 `apiKeyEnv` 经 DSH 凭据服务解析密钥，并沿用原生 `headers`；不写密钥到磁盘或日志、无遥测、无代理。不要把用户的密钥贴进聊天、issue 或测试文件。
6. 详细行为、字段别名和边界以 [docs/DETAIL.md](docs/DETAIL.md) 为准；改动后请运行 `node --test test/capabilities.test.mjs test/plugin.test.mjs`。

## 工作原理（给人看）

```text
原生「模型」设置添加/拉取自定义供应商
        │  DSH 只写 id / name / contextWindow / maxTokens
        ▼
DSH 原生 llm-pi-ai 配置（内存 + profile）
        │  插件每 2 秒读一次内存（不直接改文件）
        ▼
发现该供应商是手写的自定义路由 → GET 它的公开模型目录
        │  只解析上游明确给出的能力字段
        ▼
configEditor.edit() 只把缺失字段补进模型
        │  DSH 校验并热重载
        ▼
原生思考等级下拉（含 Default）、原生视觉输入标记、原生模型编辑器
```

- 后台补全由 DSH 原生配置编辑器落盘，不直接重写 YAML；
- 每 2 秒只读本地内存，且只有仍有可补的缺失字段的供应商才会联网；成功取到的目录按配置指纹缓存；
- 已补齐的模型不重取；剩下缺失字段已确认上游补不了时也会停止定时联网（不会每 5 分钟拿凭据去请求）。只有合并出缺失字段才写配置；供应商配置（地址、协议、模型列表、请求头、密钥引用）变化或插件重启后才重新发现；
- 已有值优先，重复轮询不会反复写；离开配置的供应商/旧指纹缓存会被清理；
- 目录拉取失败保留原配置，30 秒后重试，不阻塞 DSH 启动和请求。

## 自动补全哪些字段

| 模型字段 | 上游证据（示例） | 写入规则 |
| --- | --- | --- |
| `reasoningEfforts` | magpie `reasoning_levels`；OpenRouter 风格 `supported_parameters` 仅为推理参数时**不写**，需要明确的档位列表 | 只写模型明确支持的正档，键值同名；不写 `off/none` |
| `input` | `modalities.input`、`architecture.input_modalities`、`input_modalities`、`capabilities.vision` 等 | 只写 DSH 支持的 `text` / `image` |
| `contextWindow` | `context_window`、`context_length`、`max_input_tokens`、`inputTokenLimit`、`limit.context` 等 | 正的**安全整数**；小数不截断，直接跳过 |
| `name` | `display_name`、`displayName`、`title` 等 | 仅缺失或空时 |

支持 magpie、OpenRouter 风格聚合网关、Anthropic `/v1/models`、Gemini `models` 等常见返回方言，完整别名表见 [docs/DETAIL.md](docs/DETAIL.md)。

**明确不做**：只有 `reasoning: true` 没有等级清单时不造档位；上游标了 `supported/enabled/available: false` 的档位不写；不根据模型名字猜视觉能力；不把 `audio/video/pdf` 写进 DSH `input`；不写 `off`；**不自动写 `maxTokens`**（你本来手写的仍保留）。同一 id 重复出现时能力取并集，不会被较稀疏的重复行收窄。

## 安全与隐私

- 只处理原生 `llm-pi-ai` 配置里同时显式写了 `api`、http(s) `baseURL`、非空 `models` 的条目（原生“添加自定义供应商”保存后的形态）；不显式声明这些字段的官方内置目录不碰。若你自行给内置 provider id 写了完整手写覆盖，它也会被当手写路由按同一规则只补缺失；不扫描其他文件。
- 凭据仅通过 DSH `credentials.resolve(apiKeyEnv)` 解析并放在请求内存中；密钥先按 DSH 的 `normalizeApiKey` 规则去除外层空白并验证可打印 ASCII：已声明 `apiKeyEnv` 却未配置、为空、解析失败或含非法字符时**本轮不发请求**，警告只报安全分类。不写入模型配置、缓存键明文、日志或本仓库。
- **错误日志脱敏**：`fetch`/请求头的原始 `TypeError` 可能内嵌非法密钥值，插件绝不转发原始异常文本，只报自行编写的安全分类（如“凭据包含非法字符”“网络请求失败或请求头无效”）。
- 只请求用户配置的上游目录地址（按协议加 `/models` 等路径）；`headers` 沿用该供应商的原生配置，大小写不敏感合并；不跟随 HTTP 重定向以防凭据被带到别处；15 秒超时。
- **真正流式限量**：读取响应的可读流并累计实际（解压后）字节，超过 8 MiB 立即 `cancel()` 并中止处理；不信任可缺失/虚报的 `Content-Length`，不先 `text()` 无限缓冲，按字节而不是 UTF-16 字符数计数。
- **卸载/重载即停**：插件销毁时中止在途 fetch，并在每个 `await` 后、写入回调内检查取消标记；已停止的实例不会再把结果写回配置或记成功日志。
- 无遥测，无外部服务回调，无请求内容转发；它不是代理，业务请求仍由 DSH 原生 `llm-pi-ai` 直接发往供应商。
- 自定义 `headers`：原生 `llm-pi-ai` 配置支持（例如 `X-Title`），但当前 DSH 原生模型设置页没有编辑器，需要在 profile 配置中预先写好；静态密钥类请求头建议用 `apiKeyEnv` 走 DSH 凭据服务。

## 已知边界与故障排查

- **首次发现预览**：DSH 原生“添加自定义供应商”的首次发现预览仍只显示官方原本支持的字段；本插件在保存后后台补全并热重载。不修改 DSH 的 `app.asar`。
- **只补缺失**：你已填的值（包括 `false`、空列表或自定义档位）永远优先；上游后来更新某字段也不会覆盖你写过的值；新增模型或被原生重新拉取清空后会再次自动补全。
- **目录无正档**：如上游只写 `reasoning: true` 或 `reasoning_levels: []`，没有可下发的具体档位，原生下拉不会出现该模型的思考选项；这不是错误。
- **为什么没写配置**：确认该供应商同时有显式 `api`、http(s) `baseURL` 和非空 `models`；确认该目录 GET 可达（需要认证时 `apiKeyEnv` 能解析且只含合法可打印 ASCII）。失败会在 30 秒后重试并在 DSH Host 日志给出安全分类，原配置保持不变。同一个配置指纹一旦成功读取并确认没有可补字段，就不再定时联网；上游之后若为同一批 id 补充新能力，需要重启插件或让供应商配置变化才会重新发现。
- **DSH 升级**：`engines.dsh` **精确锁定 `0.4.0-alpha.1`**。插件依赖 DSH 的配置编辑器、凭据、模型 schema 与 HMR 接口（异步上下文适配使用了当前 HMR 实现的私有 `executing` 字段做了特性检测）；未来 DSH 版本必须逐版实测并更新兼容范围，不能原样当作兼容。若升级后不再写入，请先升级插件或提 issue，不要手工乱改 profile。
- 不支持：`off/none` 选择项、自动写 `maxTokens`、按模型名启发式、账号池/OAuth/额度、模型代理、非 `llm-pi-ai` Provider 扩展。

## 开发与测试

```powershell
node --test test/capabilities.test.mjs test/plugin.test.mjs
```

**24 项测试**（18 项纯函数 + 6 项插件运行时）覆盖：magpie / OpenRouter 风格 / Gemini 字段方言（含 `{models:{id:{...}}}` 映射）、数组/对象/别名与显式否定的思考档位、只认显式输入模态、`multimodal`、安全整数容量、重复 id 能力并集、坏响应、四种协议目录 URL 与认证头、缓存指纹、只补缺失且不修改输入对象；以及真实 `AsyncLocalStorage` 下定时器脱离 HMR 上下文写入、补齐后停止定时联网、重拉清空仍用指纹缓存补回、离场缓存清理、非法/缺失凭据与非法自定义头**不发请求且不泄密**、fetch 原始错误不回显、流式字节上限（虚报/缺失长度、UTF-8 多字节）、fetch 在途或等待 edit 锁时取消不回写、`apply` 定时器与 dispose 生命周期。无第三方依赖，Node 内置 `fetch` / `crypto` / ESM 即可。

```text
dsh-provider-capabilities/
├─ index.js                     # Host 插件：轮询 → 安全拉目录 → configEditor.edit 写回
├─ lib/capabilities.js          # 纯函数：解析、归一、只补缺失合并、密钥校验、请求头/指纹
├─ test/capabilities.test.mjs   # 18 项纯函数测试
├─ test/plugin.test.mjs          # 6 项插件运行时/安全/生命周期测试
├─ package.json / cordis.patch.yml
├─ locale/{zh,en}.json / icon.svg
├─ docs/DETAIL.md               # 实现、字段表、HMR 上下文与安全边界
└─ EVIDENCE.md                  # DSH 0.4.0-alpha.1 真实安装/热更新/运行时验收记录
```

欢迎提 issue 或 PR。提交前请保证测试通过，并说明针对的 DSH 版本与供应商响应样例（请脱敏，不带真实密钥和私有地址）。License: [MIT](LICENSE)。
