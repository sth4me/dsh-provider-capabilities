# 验证记录 — DSH 模型发现增强

本文件区分**自动化测试**、**真实 DSH 集成检查**与验证边界。记录只描述可复现的受测环境类型和结果，不包含任何用户实例的 provider 名称、地址、模型清单或配置状态。

## 自动化测试（v0.2.2）

命令：`npm test`（即 `node --test test/capabilities.test.mjs test/plugin.test.mjs`）→ **30 项通过、0 失败**（Node v24.18.0；唯一运行时依赖 `@deepseek-ai/schemastery@3.20.2-alpha.3` 同时供测试加载 `Config`）。

- `test/capabilities.test.mjs`（**21 项，纯函数，全部使用合成夹具**）：通用/兼容网关、OpenRouter 风格、Gemini 的字段方言；显式否定；对象式能力表；精确输入 token；安全整数；重复 id 并集；`{models:{id:{...}}}` 映射仅接受对象条目；目录地址与认证头；指纹；只补缺失且不修改输入对象。
  - `syncCapabilities` 的 `fill`：不新增/不删；已有 `name`、`reasoningEfforts:false`、`maxTokens` 保留。
  - `add`：追加目录新 id，保留手动模型与已有值；新模型只有目录字段，不含 `maxTokens`；重复运行幂等。
  - `mirror`：成功非空目录下新增并删除上游不存在项（含手填项）；空目录不删除；异常标量/null/数字/数组条目被忽略，不产生伪模型。
- `test/plugin.test.mjs`（**9 项运行时，真实 Web `Response`/`ReadableStream`、真实 `AsyncLocalStorage`，其余为内存编辑器/时钟/网络替身**）：
  1. HMR 继承上下文清除后经配置编辑器写回；凭据只进请求头；配置与日志不含密钥；不写 `maxTokens`。
  2. `fill` 补齐后跨缓存期不再联网；原生重拉清空仍用缓存补回；模型 id 变化才重新发现；删除供应商后缓存/失败记录清空。
  3. 非法、缺失、未配置、解析异常的凭据与非法自定义 header 不联网、不写配置；含密钥的原始 fetch 异常不回显。
  4. 响应上限按实际字节流计数：少报/巨大 `Content-Length`、超限立即 `cancel()`、边界及 UTF-8 多字节计数。
  5. fetch 在途或等待配置编辑时取消：不写回、不记成功日志。
  6. 真实定时器 + 继承 `AsyncLocalStorage(true)`：`apply(ctx)` 默认 `add/30` 完成首查、清 HMR 上下文、dispose 后停止。
  7. 原生 `Config` schema：空配置 `{strategy:"add",intervalMinutes:30}`；`fill/add/mirror` 接受；5/6/29/30 接受；4、31、0、-5、5.5、字符串、NaN、非法策略被拒绝。
  8. `add` 周期：首查追加新模型并补全，新模型无 `maxTokens`；日志报告数量；写回后缓存重键且立即再跑不重复 fetch；到期前不查、到期查第二次且幂等；不同 `intervalMinutes` 改变到期时间。
  9. `mirror` 运行时：首查新增并删除手填项，已有名称/`reasoningEfforts:false`/`maxTokens` 保留；到期返回空目录只告警不删除并冷却重试；HTTP 失败保留原列表；恢复为仅含部分模型的成功非空目录后按契约收敛；异常 HTTP 200 `{models:{"error":"…"}}` 不编辑、不删除、不追加伪模型。独立 `add` 场景同样不写配置并告警“模型目录为空”。

这些测试验证插件自身逻辑与边界，不等同于对真实计费上游的端到端验收。

## 真实 DSH `0.4.0-alpha.1` 集成检查

- `cordis_inspect` 调用 Host `Runtime.getVersion` 返回 `{"version":"0.4.0-alpha.1"}`；该值用作 `engines.dsh` 的下界。
- 受测 profile 通过 DSH 插件管理器重载包后：插件行 `moduleName=dsh-provider-capabilities`、`enabled=true`、`fiberPhase=active`；`set_bundle` 返回 `application:"applied"`、无警告。
- 通过只读 `cordis_inspect → Config.listConfigs` 读取该插件条目：`status:"schema"`，证明原生 `Config` 被 Host 加载，不仅是离线导入。
- 无显式配置时按默认 `add/30` 启动并完成首查；当受测目录没有配置外的新 id 时，多次观察后配置保持稳定、无多余写入。此结果只说明该次幂等场景，不代表真实环境发生过自动新增或删除。
- 上游实际增删模型的情况由上面的运行时替身测试覆盖，未声称在真实受测 profile 中演示过上架/下架。

### 版本范围依据

- DSH 官方 `dsh-version.md` 要求用 SemVer 范围声明已支持的 DSH 版本，并把当前运行版本连同预发布后缀作为下界。因此本包声明 `engines.dsh = ^0.4.0-alpha.1`，而不再声明精确 `0.4.0-alpha.1`。
- DSH 运行时 `@deepseek-ai/dsh-app-boot` 的 `evaluatePluginCompatibility()` 使用 `semver.satisfies(runtimeVersion, range, { includePrerelease: true })`。直接调用受测运行时的这个函数验证：精确 `0.4.0-alpha.1` 只接受同字符串；`^0.4.0-alpha.1` 接受 `0.4.0-alpha.1`、`0.4.0-alpha.2`、`0.4.0-beta.1`、`0.4.0-rc.1`、`0.4.0`、`0.4.1`，并拒绝 `0.3.0-rc.4`、`0.3.0-rc.5` 与 `0.5.0-alpha.1`。
- 真实执行验证仅在 `0.4.0-alpha.1` 完成；范围用于表达预期兼容边界，不代表其他版本已完成运行验收。

## 安装与打包检查

- `npm pack --dry-run` 清单只包含 `package.json` 声明的运行时文件、文档、locale、图标和测试；无临时诊断文件。
- 在隔离临时 DSH profile 中执行 `dsh plugin --profile <temp> add <package>`：命令退出 0；依赖版本正确；bundle 自动被选入 `dsh.profile.bundles`；运行时依赖由 pnpm 正常安装。
- 从隔离 profile 独立导入已安装 `index.js`：导出 `name/inject/Config/apply`；`Config({}) → {"strategy":"add","intervalMinutes":30}`；`mirror/5` 接受，4 与 31 被拒绝。
- 公开 GitHub tag `v0.2.0` 的 CLI 安装也曾在隔离临时 profile 中验证；临时 profile、tarball 与日志在验证后清理。

## 发布前审查

- 独立只读审查覆盖配置 schema、三策略数据安全、周期/缓存、并发/取消、打包和文档一致性；发现的问题均在发布前关闭。
- `v0.2.2` 只修正 `engines.dsh` 兼容性声明与相关文档；运行逻辑、默认值、权限范围不变。
