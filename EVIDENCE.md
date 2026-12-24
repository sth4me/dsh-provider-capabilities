# 实测记录 — DSH 0.4.0-alpha.1

本文件区分**自动化测试**、**真实 DSH profile 观察**、**历史 v0.1.0 构建记录**，不把替身测试说成真实上游端到端验收。

## v0.2.0 自动化测试（2026-12-24）

命令：`npm test`（即 `node --test test/capabilities.test.mjs test/plugin.test.mjs`）→ **30 项通过、0 失败**（Node v24.18.0；唯一运行时依赖 `@deepseek-ai/schemastery@3.20.2-alpha.3` 同时供测试加载 `Config`）。

- `test/capabilities.test.mjs`（**21 项，纯函数**）：v0.1.0 的 magpie/OpenRouter/Gemini/映射方言、显式否定、精确输入 token、安全整数、重复 id 并集、坏响应、URL/认证头、指纹、只补缺失不修改输入；新增 `syncCapabilities`：
  - `fill`：不新增/不删；已有 `name`、`reasoningEfforts:false`、`maxTokens` 保留；
  - `add`：追加目录新 id，保留手动模型与已有值；新模型只有目录字段，**无 `maxTokens`**；重复运行幂等；输入对象不变；
  - `mirror`：成功非空目录下新增并删除上游不存在项（含手填项）；空目录 `changed:false` 不删除；只含 m2 的非空目录会移除 m1 与手动项（显式镜像契约）；未知策略回退 `fill`。
- `test/plugin.test.mjs`（**9 项，真实 Web `Response`/`ReadableStream`、真实 `AsyncLocalStorage` + 内存编辑器/时钟替身**）：
  1. HMR 继承上下文清除后写回；凭据只进 Authorization；配置/日志无密钥；不写 maxTokens。
  2. `fill` 补齐后跨 TTL（模拟24h）不联网；原生重拉清空仍用缓存补回；新增 id 才重新发现；删除供应商后缓存/失败记录清空。
  3. 非法/为空/未配置/解析异常凭据与非法自定义 header 不联网不写；含密钥的 fetch TypeError 不回显。
  4. 流式字节上限：少报/巨大 Content-Length、超限立即 cancel、边界与 UTF-8 多字节计数。
  5. fetch 在途/等待 edit 锁时 abort 不写回、不记成功日志。
  6. 真实定时器 + 继承 `AsyncLocalStorage(true)`：`apply(ctx)` 默认 **add/30** 完成首查写入、HMR 上下文清空、dispose 后不再请求。
  7. **原生 `Config` schema**：空配置默认 `{strategy:"add",intervalMinutes:30}`；`fill/add/mirror` 接受；5/6/29/30 接受；4、31、0、-5、5.5、字符串、NaN 与非法策略抛错；运行时选项 fallback 核验。
  8. **`add` 周期**：首查自动追加上游 m2 并补 m1；新模型无 maxTokens；日志报告新增/移除/补全数量；写回后缓存重键、缓存条目仅1、立即再跑不重复 fetch；到期前1ms不查、到期查第二次且幂等；不同 `intervalMinutes` 到期时间随配置改变。
  9. **`mirror` 运行时**：首查新增 m2、删除手动项、保留 m1 手填名/`reasoningEfforts:false`/`maxTokens:1234`；到期返回空目录→只告警不删除、30秒退避；HTTP503 保留；恢复后的成功非空目录仅含 m2→再删 m1，最终仅 m2；再次到期返回 HTTP200 `{models:{"error":"upstream quota exceeded"}}`→不编辑不删除。同一异常 body 在独立 `add` harness 中也确认不编辑、不追加伪模型 `error`（纯函数另验证 null/数字/数组条目被忽略）。

这些仍是插件自身逻辑测试；真实 DSH 对自动新增/删除的配置写回未在在线 profile 中重演一次新模型上下架（原因见下：当前上游与配置 id 已一致）。

## v0.2.0 真实 DSH 重载与原生 Config 观察

- 本机运行 DSH `0.4.0-alpha.1`，`desktop` profile 的工作区链接包已是 `dsh-provider-capabilities@0.2.0`，本地 `npm install` 的唯一依赖 `@deepseek-ai/schemastery` 供导入。
- 用插件管理器 `set_bundle(enabled:false)` → `set_bundle(enabled:true)` 实际重载最终代码，返回 `application:"applied"`、`warnings:[]`；`list_plugins`：`entryId=include:provider-capabilities`、`moduleName=dsh-provider-capabilities`、`enabled=true`、`fiberPhase=active`。
- 通过只读 `cordis_inspect` 调 Host `Config.listConfigs({name:"dsh-provider-capabilities"})` 返回该条目 `status:"schema"`，并在 `apply(ctx)` 无显式配置时观察到默认 `add/30` 启动首查；证明原生 `Config` 被 DSH 加载而不只是离线测试。
- 重载前直接 GET `http://127.0.0.1:3425/v1/models`：**51** 个上游 id。当前 profile 的 `magpie` 配置（mtime **17:03:48**、size **41660**，由 DSH 原生在 v0.2.0 重载前重新拉取/精简，不是本插件的自动新增）已有 **51** 个模型，id 集合与上游 **完全一致**，缺失0、额外0；`reasoningEfforts` 块 **45**、`input` 块 **51**、`off` 档 **0**。
- 默认 `add` 首查后等待超过首个观察周期复查：配置 mtime 仍 **17:03:48**、size **41660**、51 模型不变；因上游没有配置外的新 id，本轮没有调用写入。新策略真实改动配置的路径由上述 9 项运行时替身测试覆盖，未声称在在线 profile 实际增删过模型。
- `engines.dsh` 仍精确锁定 `0.4.0-alpha.1`；最终工作树不含临时诊断代码。

## 历史：v0.1.0 首次真实增强（保留作审计）

- `dsh-provider-capabilities@0.1.0` 经 DSH 插件管理器装入 `desktop`；当时自定义 `magpie`（`openai-completions`、`http://127.0.0.1:3425/v1`）有 **89** 个模型，插件通过 `configEditor.edit()` 写入配置（12:55:43）：`reasoningEfforts` **58**、模型级 `input` **69**、`off` **0**、89 个模型无丢失；原有 `name`/`contextWindow`/`maxTokens` 保留（`maxTokens` 来自 DSH 原生发现，不是插件写的）。
- `opencode-go/deepseek-v4.1-flash` 上游 `none/low/high/max` → 配置 `low/low`、`high/high`、`max/max`；不提供正档的 `opencode-go/mimo-v2.6-flash` 不写 `reasoningEfforts`。
- 首次定位 HMR 将 `apply()` 异步上下文传播给定时器，`configEditor.edit()` 报 `HMR transactions cannot be nested`；清上下文后写入成功，配置稳定无轮询写盘循环。
- 当时临时诊断代码直接调用运行中 `llm` 服务（诊断后已全部删除）观察到：
  ```text
  llm.listModels('magpie') → 89 个模型
  opencode-go/deepseek-v4.1-flash:
    inputModalities: ["text", "image"]
    context.contextWindow: 1000000
    defaultMaxTokens: 384000
    reasoning.efforts: [low, high, max]
    reasoning.defaultEffort: 未设置
  auto/glm-5.4: inputModalities [text,image], reasoning.efforts [low,high,max], defaultEffort 未设置
  opencode-go/mimo-v2.6-flash: reasoning 未提供
  ```
  `efforts` 已进入 DSH 自己的解析且无 `defaultEffort`，原生选择器保留 Default。`defaultMaxTokens` 是原生已写入的 `maxTokens`，插件最终不写该字段。
- 发布前独立审查发现 2 阻断、5 重要项，全部修复并复审关闭：凭据按 `normalizeApiKey`、原始异常不入日志；真实流式 8 MiB；`fill` 稳定停止联网并清缓存；不写 `maxTokens`；dispose 取消在途/拒绝过期写回；显式否定；精确输入 token/安全整数/映射键优先/重复 id 并集；`engines.dsh` 精确版本；采纳低风险建议后 24 项测试全过，最终加固构建重载 active，配置（当时 mtime 13:00:06、size49478、58/69/0）静置稳定。v0.1.0 的公开仓库、Release 与市场投稿即基于该构建。

## 发布前检查

- `npm test` 30/30、`git diff --check` 通过；`npm pack --dry-run` 14 个文件（含源码、测试、文档、locale、图标、manifest，约 41KB packed），运行时不带开发用杂项。
- 用 `npm pack --ignore-scripts` 构建实际 `dsh-provider-capabilities-0.2.0.tgz`，在隔离临时 `DSH_HOME` / `installcheck` profile 执行真实 `dsh plugin --profile installcheck add <tgz>`：退出0，安装4个包（本插件 + `@deepseek-ai/schemastery` 及传递依赖），依赖记为 tarball，`dsh.profile.bundles` 自动包含 `dsh-provider-capabilities`；profile 根 `node_modules/@deepseek-ai/schemastery` 存在。用独立 Node 导入隔离 profile 中的已安装 `index.js`：`name=dsh-provider-capabilities`、`Config({}) → {"strategy":"add","intervalMinutes":30}`、`Config({strategy:"mirror",intervalMinutes:5})` 接受、31 被拒。验证后临时 profile、tarball、日志均清理。
- 独立审查首先关闭 v0.1.0 已知项；v0.2.0 复审发现并关闭“HTTP200 `{models:{error:"quota"}}` 被当模型目录导致 mirror 误删”的阻断，最终复审结论无剩余可发布阻断。依赖从仅 peer 改为普通运行时 dependency 也经隔离安装/import 验证。
- v0.1.0 的 Git tag / Release 与隔离 profile 的 CLI GitHub 安装已在上一版验证；v0.2.0 的公开 tag/Release 以本文件对应提交发布。
- 不把仓库地址、模型名或测试替身当真实计费请求。
