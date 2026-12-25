/**
 * dsh-provider-capabilities — invisible Host plugin.
 *
 * Watches the native llm-pi-ai configuration for hand-declared providers
 * (`api + baseURL + models`), reads those providers' own model listings, and
 * fills absent reasoning levels, input types, context window, and display names
 * through DSH's config editor. Depending on its native plugin configuration it
 * can also add upstream models (default) or mirror the listing. No route,
 * credential, or custom UI is owned by this plugin. maxTokens is deliberately
 * never filled: DSH sends a configured maxTokens as the request's actual
 * default output limit.
 */

import { createHash } from 'node:crypto'
import Schema from '@deepseek-ai/schemastery'
import {
  MAX_CATALOG_BYTES,
  buildDiscoveryHeaders,
  discoveryFingerprint,
  hasMissingCapabilities,
  isDiscoverableProvider,
  listingUrl,
  normalizeApiKey,
  parseCatalog,
  syncCapabilities,
} from './lib/capabilities.js'

export const name = 'dsh-provider-capabilities'
export const inject = ['configEditor', 'credentials']

/** Native DSH plugin configuration (edit through the profile's plugin config). */
export const Config = Schema.object({
  strategy: Schema.union([
    Schema.const('fill'),
    Schema.const('add'),
    Schema.const('mirror'),
  ]).default('add').volatile(),
  intervalMinutes: Schema.natural().min(5).max(30).default(30).volatile(),
})

const STRATEGIES = new Set(['fill', 'add', 'mirror'])
const DEFAULT_OPTIONS = Object.freeze({ strategy: 'add', intervalMinutes: 30 })
const POLL_MS = 2_000
const FIRST_LOOK_MS = 1_200
const CATALOG_TTL_MS = 5 * 60_000
const FAILURE_TTL_MS = 30_000
const FETCH_TIMEOUT_MS = 15_000

/** An error whose message is written by us and safe to log (never raw fetch/credential errors). */
class DiscoveryError extends Error {}
class NoChange extends Error {}

function normalizeOptions(config) {
  const read = (name) => {
    const value = config?.[name]
    return value !== null && typeof value === 'object' && typeof value.get === 'function' ? value.get() : value
  }
  const strategyValue = read('strategy')
  const strategy = typeof strategyValue === 'string' && STRATEGIES.has(strategyValue)
    ? strategyValue
    : DEFAULT_OPTIONS.strategy
  const minutes = read('intervalMinutes')
  const intervalMinutes = Number.isInteger(minutes) && minutes >= 5 && minutes <= 30
    ? minutes
    : DEFAULT_OPTIONS.intervalMinutes
  return { strategy, intervalMinutes }
}

function safeFailure(error) {
  if (error instanceof DiscoveryError) return error.message
  const name = typeof error?.name === 'string' && /^[A-Za-z][A-Za-z0-9]*$/.test(error.name) ? error.name : 'Error'
  return `内部错误（${name}）`
}

function createReporter(ctx) {
  let logger
  try {
    logger = typeof ctx.logger === 'function' ? ctx.logger('provider-capabilities') : ctx.logger
  } catch {
    logger = undefined
  }
  const write = (level, message) => {
    try {
      const fn = logger?.[level] ?? logger?.log
      if (typeof fn === 'function') fn.call(logger, message)
      else console[level === 'debug' ? 'log' : level]?.(message)
    } catch {
      // Logging must never break ingestion or config updates.
    }
  }
  return { info: message => write('info', message), warn: message => write('warn', message) }
}

/**
 * Resolve a declared apiKeyEnv through DSH's credential service. If no ref is
 * declared, an unauthenticated GET is legitimate. If one is declared, missing
 * or malformed credentials fail the round before any request, as native
 * llm-pi-ai does. Only safe categories are returned; raw values/errors never
 * leave this function.
 */
async function resolveApiKey(ctx, ref) {
  if (typeof ref !== 'string' || ref.trim() === '') return { ok: true, value: undefined }
  let credentials
  try {
    credentials = ctx.get?.('credentials') ?? ctx.credentials
  } catch {
    credentials = undefined
  }
  if (!credentials || typeof credentials.resolve !== 'function') return { ok: false, reason: '凭据服务不可用' }
  let resolved
  try {
    resolved = await credentials.resolve(ref)
  } catch {
    return { ok: false, reason: '凭据解析失败' }
  }
  const raw = typeof resolved === 'string' ? resolved : resolved?.value ?? resolved?.secret ?? resolved?.key
  if (typeof raw !== 'string') return { ok: false, reason: '凭据未配置' }
  const normalized = normalizeApiKey(raw)
  if (!normalized.ok) return { ok: false, reason: normalized.reason === 'empty' ? '凭据为空' : '凭据包含非法字符' }
  return { ok: true, value: normalized.value }
}

/**
 * Read a response body incrementally, counting actual decompressed bytes, and
 * cancel immediately past the bound. Content-Length is only an early hint: it
 * can be absent, understated, wrong under compression, or hostile.
 */
async function readResponseText(response, maxBytes) {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) {
    try { await response.body?.cancel() } catch {}
    throw new DiscoveryError('模型目录响应过大')
  }
  if (!response.body) {
    const buffer = await response.arrayBuffer()
    if (buffer.byteLength > maxBytes) throw new DiscoveryError('模型目录响应过大')
    return new TextDecoder('utf-8').decode(buffer)
  }
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value)
      total += chunk.byteLength
      if (total > maxBytes) {
        try { await reader.cancel() } catch {}
        throw new DiscoveryError('模型目录响应过大')
      }
      chunks.push(chunk)
    }
  } finally {
    try { reader.releaseLock() } catch {}
  }
  const joined = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    joined.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(joined)
}

async function fetchCatalog(ctx, profile, signal) {
  const url = listingUrl(profile)
  const parsed = new URL(url)
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new DiscoveryError('模型目录地址不是 http(s)')
  const credential = await resolveApiKey(ctx, profile.apiKeyEnv)
  if (signal.aborted) throw new DiscoveryError('插件已停止')
  if (!credential.ok) throw new DiscoveryError(credential.reason)
  let headers
  try {
    headers = new Headers(buildDiscoveryHeaders(profile, credential.value))
  } catch {
    throw new DiscoveryError('请求头包含非法字符')
  }

  const controller = new AbortController()
  let timedOut = false
  const onLifecycleAbort = () => controller.abort()
  signal.addEventListener('abort', onLifecycleAbort, { once: true })
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, FETCH_TIMEOUT_MS)
  try {
    const response = await fetch(parsed, {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: controller.signal,
    })
    if (!response.ok) {
      try { await response.body?.cancel() } catch {}
      throw new DiscoveryError(`HTTP ${response.status}`)
    }
    const text = await readResponseText(response, MAX_CATALOG_BYTES)
    let payload
    try {
      payload = JSON.parse(text)
    } catch {
      throw new DiscoveryError('模型目录响应不是有效 JSON')
    }
    try {
      return parseCatalog(payload)
    } catch (error) {
      if (error instanceof DiscoveryError) throw error
      throw new DiscoveryError('模型目录响应格式无效')
    }
  } catch (error) {
    if (signal.aborted) throw new DiscoveryError('插件已停止')
    if (error instanceof DiscoveryError) throw error
    if (timedOut) throw new DiscoveryError('请求超时')
    if (error?.name === 'AbortError') throw new DiscoveryError('请求已取消')
    if (error?.name === 'TypeError') throw new DiscoveryError('网络请求失败或请求头无效')
    // Never forward fetch/undici error.message: Node includes raw invalid header values.
    throw new DiscoveryError('模型目录请求失败')
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', onLifecycleAbort)
  }
}

function cacheKey(fingerprint) {
  return createHash('sha256').update(fingerprint).digest('hex')
}

function findPiAiEntry(editor) {
  const entries = editor.entries()
  return entries.find(entry => entry?.options?.id === 'llm-pi-ai')
}

/**
 * One pass over the current native config.
 *
 * fill keeps v0.1's on-demand behavior: only fetch while fields are missing,
 * and settle a fingerprint once the catalog has nothing more to fill.
 *
 * add and mirror deliberately refresh the upstream catalog every
 * intervalMinutes (after an immediate first look), because a still-unchanged
 * config may gain or lose upstream models. A catalog is cached under the
 * configuration fingerprint; after our own edit we re-key that entry so the
 * edit does not trigger a second immediate fetch. Failed or empty catalogs are
 * never used to remove models.
 */
async function reconcile(ctx, editor, cache, failedKeys, reporter, signal, optionsInput) {
  const entry = findPiAiEntry(editor)
  const config = entry?.options?.config
  const providers = config?.providers
  if (!providers || typeof providers !== 'object' || Array.isArray(providers)) return
  const options = normalizeOptions(optionsInput)
  const periodic = options.strategy !== 'fill'
  const refreshMs = periodic ? options.intervalMinutes * 60_000 : CATALOG_TTL_MS

  const activeKeys = new Set()
  const pending = []
  for (const [providerId, profile] of Object.entries(providers)) {
    if (signal.aborted) return
    if (!isDiscoverableProvider(profile)) continue
    try {
      const fingerprint = discoveryFingerprint(providerId, profile)
      const key = cacheKey(fingerprint)
      activeKeys.add(key)
      const needsMetadata = hasMissingCapabilities(profile)
      if (!periodic && !needsMetadata) {
        // Keep the catalog for this still-configured fingerprint so a later
        // native re-pull that clears fields can be refilled without networking.
        const known = cache.get(key)
        if (known?.catalog) known.expiresAt = Number.POSITIVE_INFINITY
        continue
      }
      let cached = cache.get(key)
      const now = Date.now()
      if (!cached || cached.expiresAt <= now) {
        try {
          const catalog = await fetchCatalog(ctx, profile, signal)
          if (signal.aborted) return
          if (periodic && catalog.size === 0) throw new DiscoveryError('模型目录为空')
          cached = { catalog, expiresAt: Date.now() + refreshMs }
          cache.set(key, cached)
          failedKeys.delete(key)
        } catch (error) {
          if (signal.aborted) return
          cached = { expiresAt: Date.now() + FAILURE_TTL_MS }
          cache.set(key, cached)
          if (!failedKeys.has(key)) {
            failedKeys.add(key)
            reporter.warn(`[provider-capabilities] ${providerId}: 暂时无法读取模型目录（${safeFailure(error)}）；保留原配置，稍后重试。`)
          }
          continue
        }
      }
      if (!cached.catalog) continue
      const preview = syncCapabilities(profile, cached.catalog, options.strategy)
      if (!preview.changed) {
        // fill: nothing further to do for this fingerprint. add/mirror: keep
        // the normal refresh deadline so new upstream models are noticed.
        if (!periodic) cached.expiresAt = Number.POSITIVE_INFINITY
        continue
      }
      pending.push({ providerId, fingerprint, key, catalog: cached.catalog })
    } catch (error) {
      reporter.warn(`[provider-capabilities] ${providerId}: 跳过本轮（${safeFailure(error)}）。`)
    }
  }
  // Drop catalogs/failure records whose provider or fingerprint left the config.
  for (const key of [...cache.keys()]) if (!activeKeys.has(key)) cache.delete(key)
  for (const key of [...failedKeys]) if (!activeKeys.has(key)) failedKeys.delete(key)
  if (signal.aborted || pending.length === 0) return

  let completed = []
  try {
    await editor.edit(entry, current => {
      if (signal.aborted) throw new NoChange()
      if (!current?.providers || typeof current.providers !== 'object') throw new NoChange()
      let next
      const applied = []
      for (const item of pending) {
        const live = current.providers[item.providerId]
        if (!isDiscoverableProvider(live)) continue
        // Do not apply an old listing to a provider whose settings changed while it was fetched.
        if (discoveryFingerprint(item.providerId, live) !== item.fingerprint) continue
        const merged = syncCapabilities(live, item.catalog, options.strategy)
        if (!merged.changed) continue
        if (!next) next = structuredClone(current)
        next.providers[item.providerId] = merged.profile
        applied.push({
          providerId: item.providerId,
          key: item.key,
          profile: merged.profile,
          filled: merged.filled.length,
          added: merged.added.length,
          removed: merged.removed.length,
        })
      }
      if (!next) throw new NoChange()
      completed = applied
      return next
    })
  } catch (error) {
    if (error instanceof NoChange) return
    reporter.warn(`[provider-capabilities] 配置写入被拒绝或本次未生效（${safeFailure(error)}），稍后重试。`)
    return
  }
  // Our own model-list edit changes the fingerprint. Keep the same catalog and
  // refresh deadline under the new fingerprint; otherwise the next 2s tick
  // would see a cache miss and immediately fetch again.
  for (const item of completed) {
    const known = cache.get(item.key)
    if (!known?.catalog) continue
    const nextKey = cacheKey(discoveryFingerprint(item.providerId, item.profile))
    if (nextKey !== item.key) {
      cache.set(nextKey, known)
      cache.delete(item.key)
      failedKeys.delete(item.key)
      failedKeys.delete(nextKey)
    }
  }
  if (completed.length > 0 && !signal.aborted) {
    const summary = completed.map(item => `${item.providerId}（新增 ${item.added}、移除 ${item.removed}、补全 ${item.filled} 个模型）`).join('、')
    reporter.info(`[provider-capabilities] 已同步模型目录（${options.strategy}）：${summary}；用户已有设置未被覆盖。`)
  }
}

/**
 * HMR runs plugin activation inside an AsyncLocalStorage transaction. Node
 * propagates that async context into timers created there, even after activation
 * has finished, so a later configEditor.edit() would be mistaken for a nested
 * HMR transaction. Enter the tick with an empty HMR store. This touches only the
 * context of our own timer callback; HMR still serializes the actual edit.
 */
function runOutsideHmrContext(ctx, callback) {
  let hmr
  try {
    hmr = ctx.get?.('hmr') ?? ctx.hmr
  } catch {
    hmr = undefined
  }
  const storage = hmr?.executing
  if (storage && typeof storage.run === 'function' && typeof storage.getStore === 'function' && storage.getStore()) {
    return storage.run(undefined, callback)
  }
  return callback()
}

export function apply(ctx, configInput) {
  const reporter = createReporter(ctx)
  const cache = new Map()
  const failedKeys = new Set()
  const lifecycle = new AbortController()
  let stopped = false
  let running = false

  const tick = async () => {
    if (stopped || lifecycle.signal.aborted || running) return
    running = true
    try {
      const editor = ctx.get?.('configEditor') ?? ctx.configEditor
      if (editor && typeof editor.entries === 'function' && typeof editor.edit === 'function') {
        // Volatile fields are live references: read the current strategy and
        // cadence on every pass instead of freezing activation-time values.
        await reconcile(ctx, editor, cache, failedKeys, reporter, lifecycle.signal, normalizeOptions(configInput))
      }
    } catch (error) {
      if (!stopped) reporter.warn(`[provider-capabilities] 本轮检查失败（${safeFailure(error)}）`)
    } finally {
      running = false
    }
  }

  ctx.effect(() => {
    const scheduleTick = () => {
      if (stopped) return
      try {
        runOutsideHmrContext(ctx, () => { void tick() })
      } catch (error) {
        reporter.warn(`[provider-capabilities] 无法安排本轮检查（${safeFailure(error)}）`)
      }
    }
    const first = setTimeout(scheduleTick, FIRST_LOOK_MS)
    const interval = setInterval(scheduleTick, POLL_MS)
    const options = normalizeOptions(configInput)
    const cadence = options.strategy === 'fill'
      ? '仅在仍有字段缺失时读取上游目录'
      : `每 ${options.intervalMinutes} 分钟刷新上游目录`
    reporter.info(`[provider-capabilities] 已启动：策略 ${options.strategy}，${cadence}。`)
    return () => {
      stopped = true
      lifecycle.abort()
      clearTimeout(first)
      clearInterval(interval)
    }
  })
}

// Internal seams for the offline tests. DSH only consumes `name`, `inject`, `Config` and `apply`.
export const __test = Object.freeze({ reconcile, readResponseText, resolveApiKey, runOutsideHmrContext, safeFailure, normalizeOptions })
