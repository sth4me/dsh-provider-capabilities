# Changelog

## 0.1.0 — 2026-12-24

首个公开版本。经过发布前独立审查，阻塞项已修复，无已知未修复的发布阻断问题。

### 功能

- 无界面 Host-only DSH bundle，**精确限定 DSH `0.4.0-alpha.1`**。
- 观察原生 `llm-pi-ai` 手写自定义供应商（`api + baseURL + models`），从上游模型目录自动补全缺失的 `reasoningEfforts`、`input`、`contextWindow` 与显示名；支持 magpie、OpenRouter 风格、Anthropic、Gemini 常见目录方言及 `{models:{id:{...}}}` 映射。
- 只补缺失、不覆盖已有值；不猜档位（只有 `reasoning:true` 无清单、或标了 `supported/enabled/available:false` 的一律不写）；不写 `none/off`，保留原生 `Default`。
- **不自动写 `maxTokens`**：DSH 会将其作为真实请求的默认输出上限，而非纯说明元数据。
- 正常关闭/重载即中止在途请求并阻止过期写回；缓存按指纹保存并清理离场项，补齐或确认无可补字段后停止定时联网，不再每 5 分钟重复带凭据请求。

### 安全加固

- 凭据按 DSH 原生 `normalizeApiKey` 规则校验（trim、可打印 ASCII）；已声明 `apiKeyEnv` 缺失/非法时本轮不联网。
- 不记录原始 fetch/Headers 异常文本（可能内嵌非法密钥值），只记录插件构造的安全分类/错误类名；非法自定义 header 在请求前拒绝。
- 响应体按解压后实际字节流计数，超 8 MiB 立即 `reader.cancel()`；不信任可缺失/虚报的 `Content-Length`，不先无限 `text()`。
- 使用 `credentials.resolve(apiKeyEnv)` 与原生 headers；不跟随重定向、15 秒超时、无代理、无遥测、无密钥落盘。

### 验证

- 24 项测试（18 项纯函数 + 6 项插件运行时/安全/生命周期），覆盖 HMR 异步上下文、停止联网、重拉用缓存补回、凭据/错误脱敏、流式上限、dispose 在途取消。
- 在本机 DSH `0.4.0-alpha.1` + magpie 89 模型上完成真实安装、自动增强与运行时验收（见 [EVIDENCE.md](EVIDENCE.md)）。
