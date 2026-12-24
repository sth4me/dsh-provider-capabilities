# 实测记录 — DSH 0.4.0-alpha.1

本文件区分**自动化测试**、**真实 DSH profile 增强结果**以及**最终加固后的复核范围**，不把替身测试说成真实安装。

## 自动化测试（最终版）

命令：`node --test test/capabilities.test.mjs test/plugin.test.mjs` → **24 项通过、0 失败**（Node v24.18.0）。

- `test/capabilities.test.mjs`（18 项，纯函数）：magpie / OpenRouter 风格 / Gemini / `{models:{id:{...}}}` 字段方言；`reasoning:true` 无正档不造档；`supported/enabled/available:false`、`reasoning.supported:false` 不产出；列表/对象/别名/大小写；输入只认精确 token（`multimodal` → text+image，`textual`/`not-an-image` 不误中），只输出 `text/image`；正安全整数上下文窗口（0.5、'0.9' 不截断），不收集 `maxTokens`；重复 id 能力并集；坏响应报错；目录 URL/认证头规则；缓存指纹；只补缺失且不修改输入对象。
- `test/plugin.test.mjs`（6 项，真实 Web `Response`/`ReadableStream` 与真实 `AsyncLocalStorage` + 内存编辑器替身）：
  1. 继承的 HMR 上下文经 `runOutsideHmrContext()` 清为 `undefined` 后写入成功；凭据仅出现在 `Authorization`，配置与日志不含密钥；`maxTokens` 不被写。
  2. 补齐后跨 TTL（模拟 24 小时后）不再联网；原生重拉清空字段仍用指纹缓存的目录补回且不联网；新增模型 id 指纹变化才重新发现；删除供应商后缓存/失败记录清空。
  3. 非法/为空/未配置/解析异常的凭据与非法自定义 header **不联网、不写配置**；fetch 故意抛含密钥的 `TypeError` 时警告仅含安全分类，不含 `sk-…`/注入文本；`safeFailure()` 不回显原始 `message`。
  4. `readResponseText`：`Content-Length` 少报时实际两块 12B 超过上限 10 立即 reject 且底层 `cancel()` 被调；巨大 `Content-Length` 提前取消；10/11B 边界；CJK 按 UTF-8 字节（12B）而非字符数计数。
  5. 在途 fetch 时 abort → 不写回、不告警为供应商失败；等待 edit 锁时 abort → 回调拒绝提交、无成功日志。
  6. 真实 `setTimeout/setInterval`：在继承 `AsyncLocalStorage(true)` 的 `apply()` 中仍完成写入；dispose 后不再请求/写入。

这些替身/流测试验证的是插件自身逻辑，不等同于真实上游或 DSH HMR 的端到端验收。

## 真实 DSH profile 增强（首次安装构建）

- 插件 bundle `dsh-provider-capabilities@0.1.0` 经 DSH 插件管理器安装到 `desktop` profile：`dsh.profile.bundles` 包含它，依赖是指向工作区的 symlink；`list_plugins` 返回 `moduleName=dsh-provider-capabilities`、`enabled=true`、`fiberPhase=active`。
- 原生自定义供应商 `magpie`（`api=openai-completions`、`baseURL=http://127.0.0.1:3425/v1`、89 个模型）由插件通过 DSH `configEditor.edit()` 自动增强，配置于 12:55:43 更新：
  - `reasoningEfforts` 块 **58** 个（对应上游给出正档的 58 个模型）；
  - 模型级 `input` 块 **69** 个（对应上游给出模态的模型）；
  - `off` 档 **0** 个；89 个模型一个没少；
  - `opencode-go/deepseek-v4.1-flash` 上游 `none/low/high/max` → 配置 `low/low`、`high/high`、`max/max`；原有 `name`、`contextWindow`、`maxTokens` 保留（该 `maxTokens` 是 DSH 原生发现写入的，不是本插件写的）。
  - 不提供正档的推理模型（如 `opencode-go/mimo-v2.6-flash`，等级表为空）不写 `reasoningEfforts`。
- 首次定位到 HMR 把 `apply()` 的异步上下文传播给定时器，`configEditor.edit()` 报 `HMR transactions cannot be nested`；修复后观察多秒配置稳定，无轮询写盘循环。

## DSH 内存运行时状态（首次增强后查询）

在临时诊断代码存在时直接调用运行中的 `llm` 服务（之后临时诊断代码和临时文件均已删除）：

```text
llm.listModels('magpie') → 89 个模型
llm.resolveModelInfo('magpie', 'opencode-go/deepseek-v4.1-flash'):
  inputModalities: ["text", "image"]
  context.contextWindow: 1000000
  defaultMaxTokens: 384000
  reasoning.efforts: [low, high, max]
  reasoning.defaultEffort: 未设置
llm.resolveModelInfo('magpie', 'auto/glm-5.4'):
  inputModalities: ["text", "image"]
  reasoning.efforts: [low, high, max]
  reasoning.defaultEffort: 未设置
llm.resolveModelInfo('magpie', 'opencode-go/mimo-v2.6-flash'):
  reasoning: 未提供
```

`reasoning.efforts` 已进入 DSH 自己的解析结果且没有 `defaultEffort`，所以原生思考选择保留 `Default` 并显示 `Low / High / Max`。`defaultMaxTokens:384000` 是原生发现早已写入的 `maxTokens`，最终插件不再自动写该字段。

## 发布前独立审查后的修复与最终重载

- 独立审查发现 2 个阻断项与 5 个重要项；最终代码逐项处理：凭据按 DSH `normalizeApiKey` 校验、原始 fetch/Headers 异常不再入日志；响应改真实流式字节上限；字段补齐或确认无可补后停止联网并清理缓存；不再自动写 `maxTokens`；dispose 中止在途工作并检查取消；解析尊重显式否定；`engines.dsh` 精确锁定 `0.4.0-alpha.1`；另外支持 `{models:{id:{...}}}`（映射键优先）、重复 id 取并集、安全整数容量与精确输入 token。独立审查员对修复后的源码复审：**无剩余发布阻断项或严重回归**，24 项测试全过；随后采纳其低风险建议（映射键优先、外层 `available:false`、从失败完成时刻起冷却、测试等待改条件轮询），24 项测试再次全过并重载最终代码为 active。
- 最终加固构建已再次经插件管理器重载为 `enabled=true, fiberPhase=active`（`set_bundle` applied）。当前完整工作区版 0.1.0 仍保留原有增强结果：mtime 13:00:06、size 49478、`reasoningEfforts` 58、`input` 69、`off` 0；随后静置复查 mtime 稳定。说明：加固后的最终构建的**真实 profile 写入**未再次清空字段重演；它的安全/生命周期逻辑由上述 24 项自动化测试覆盖，真实 DSH 运行时 API 的 `efforts` 观察是在首次增强构建上完成的，之后配置内容未变。
- 最终包不包含任何临时诊断代码；`%TEMP%/dsh-provider-capabilities-*` 临时日志/验证文件已清理。
