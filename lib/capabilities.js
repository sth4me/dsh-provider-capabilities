/**
 * Pure capability discovery helpers shared by the Host plugin and its tests.
 * No I/O, credentials, or DSH imports live here.
 */

export const POSITIVE_LEVELS = Object.freeze(['minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
export const SUPPORTED_INPUTS = Object.freeze(['text', 'image'])
export const MAX_CATALOG_BYTES = 8 * 1024 * 1024

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const own = (object, key) => isObject(object) && Object.prototype.hasOwnProperty.call(object, key)

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

function positiveInteger(value) {
  const number = typeof value === 'number' ? value
    : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN
  // DSH's model schema requires a positive integer. Never truncate a decimal
  // (0.5 -> 0 would fail config validation and block the whole edit).
  return Number.isSafeInteger(number) && number > 0 ? number : undefined
}

function firstPositive(...values) {
  for (const value of values) {
    const parsed = positiveInteger(value)
    if (parsed !== undefined) return parsed
  }
  return undefined
}

/** One raw entry -> stable canonical level, or undefined when it is not a selectable positive level. */
export function normalizeLevel(value) {
  if (typeof value !== 'string') return undefined
  const level = value.trim().toLowerCase().replace(/[\s_]+/g, '-')
  if (level === 'x-high' || level === 'extra-high' || level === 'extrahigh') return 'xhigh'
  return POSITIVE_LEVELS.includes(level) ? level : undefined
}

/** Same transport rule as DSH's own normalizeApiKey: trim outer whitespace, then printable ASCII without spaces. */
export function normalizeApiKey(raw) {
  if (typeof raw !== 'string') return { ok: false, reason: 'empty' }
  const value = raw.trim()
  if (value.length === 0) return { ok: false, reason: 'empty' }
  if (!/^[\x21-\x7E]+$/.test(value)) return { ok: false, reason: 'illegalCharacters' }
  return { ok: true, value }
}

/**
 * Model listings disagree on names for the same things. These helpers read only
 * explicit evidence; a boolean `reasoning: true` never invents a level list.
 */
function addLevel(out, raw) {
  if (Array.isArray(raw)) {
    for (const value of raw) addLevel(out, value)
    return
  }
  if (isObject(raw)) {
    // Explicitly unsupported entries, including { effort: 'high', supported: false }.
    if (raw.supported === false || raw.enabled === false || raw.available === false) return
    // e.g. capabilities.reasoning.effort = { low: { supported: true }, high: { supported: false } }
    let usedKeys = false
    for (const [key, value] of Object.entries(raw)) {
      if (!POSITIVE_LEVELS.includes(normalizeLevel(key) ?? '')) continue
      usedKeys = true
      if (value === false || value === null) continue
      if (isObject(value) && (value.supported === false || value.enabled === false)) continue
      if (typeof value === 'string' && /^(false|unsupported|disabled|off)$/i.test(value.trim())) continue
      const level = normalizeLevel(key)
      if (level) out.add(level)
    }
    if (usedKeys) return
    // e.g. { id: 'high', name: 'High' } or { effort: 'high' }
    addLevel(out, raw.effort ?? raw.level ?? raw.id ?? raw.name ?? raw.value)
    return
  }
  if (typeof raw === 'string' && raw.includes(',')) {
    for (const part of raw.split(',')) addLevel(out, part)
    return
  }
  const level = normalizeLevel(raw)
  if (level) out.add(level)
}

export function extractReasoningEfforts(item) {
  if (!isObject(item)) return undefined
  const reasoning = item.capabilities?.reasoning
  if (item.reasoning === false || reasoning?.supported === false || reasoning?.enabled === false || reasoning?.available === false) return undefined
  if (isObject(item.reasoning) && (item.reasoning.supported === false || item.reasoning.enabled === false || item.reasoning.available === false)) return undefined
  const out = new Set()
  const sources = [
    item.reasoning_levels,
    item.supported_reasoning_levels,
    item.supportedReasoningLevels,
    item.reasoning_efforts,
    item.supported_reasoning_efforts,
    item.supportedReasoningEfforts,
    item.efforts,
    item.thinking?.efforts,
    item.thinking?.levels,
    item.capabilities?.reasoning_efforts,
    item.capabilities?.reasoning_efforts_supported,
  ]
  if (isObject(item.reasoning)) {
    sources.push(item.reasoning.efforts, item.reasoning.levels, item.reasoning.supported_levels,
      item.reasoning.supportedLevels)
  }
  if (isObject(reasoning)) {
    sources.push(reasoning.effort, reasoning.efforts, reasoning.levels, reasoning.supported_levels,
      reasoning.supportedLevels, reasoning.supported_efforts, reasoning.supportedEfforts)
  }
  for (const source of sources) if (source !== undefined && source !== null) addLevel(out, source)
  if (out.size === 0) return undefined
  return Object.fromEntries(POSITIVE_LEVELS.filter(level => out.has(level)).map(level => [level, level]))
}

function addInputToken(out, raw) {
  if (Array.isArray(raw)) {
    for (const value of raw) addInputToken(out, value)
    return
  }
  if (typeof raw !== 'string') return
  for (const part of raw.toLowerCase().split(/[,+|/\s]+/)) {
    if (part === 'text' || part === 'input_text' || part === 'text_only' || part === 'text-only') out.add('text')
    if (part === 'image' || part === 'input_image' || part === 'image_url' || part === 'images' || part === 'vision') out.add('image')
    if (part === 'multimodal') {
      out.add('text')
      out.add('image')
    }
  }
}

export function extractInputTypes(item) {
  if (!isObject(item)) return undefined
  const capability = isObject(item.capabilities) ? item.capabilities : undefined
  const architecture = isObject(item.architecture) ? item.architecture : undefined
  const candidates = [
    architecture?.input_modalities,
    architecture?.inputModalities,
    item.modalities?.input,
    item.modalities,
    item.input_modalities,
    item.inputModalities,
    capability?.input_modalities,
    capability?.inputModalities,
    capability?.input?.modalities,
    capability?.modalities?.input,
  ]
  for (const candidate of candidates) {
    if (!Array.isArray(candidate) && typeof candidate !== 'string') continue
    const out = new Set()
    addInputToken(out, candidate)
    if (out.size > 0) return SUPPORTED_INPUTS.filter(kind => out.has(kind))
  }
  const flags = [
    capability?.image_input?.supported,
    capability?.imageInput?.supported,
    capability?.vision?.supported,
    capability?.vision?.enabled,
    typeof capability?.vision === 'boolean' ? capability.vision : undefined,
    capability?.images?.supported,
    item.vision?.supported,
    typeof item.vision === 'boolean' ? item.vision : undefined,
    item.supports_vision,
    item.supportsVision,
    item.images,
    item.image_input,
  ]
  for (const flag of flags) {
    if (typeof flag === 'boolean') return flag ? ['text', 'image'] : ['text']
  }
  return undefined
}

function parseOne(item) {
  if (!isObject(item)) return undefined
  const rawName = nonEmptyString(item.name)
  const id = nonEmptyString(item.id)
    ?? (rawName?.startsWith('models/') ? nonEmptyString(rawName.slice('models/'.length)) : undefined)
    ?? nonEmptyString(item.model)
  if (!id) return undefined
  let displayName = nonEmptyString(item.display_name) ?? nonEmptyString(item.displayName)
    ?? nonEmptyString(item.title)
  if (!displayName && rawName && rawName !== id && !rawName.startsWith('models/')
    && item.name !== item.id) displayName = rawName
  const limit = isObject(item.limit) ? item.limit : undefined
  const contextWindow = firstPositive(
    item.context_window, item.contextWindow, item.context_length, item.contextLength,
    item.contextLengthTokens, item.max_input_tokens, item.maxInputTokens, item.inputTokenLimit,
    item.input_token_limit, item.max_model_len, item.maxModelLen, item.max_context_length,
    limit?.context, limit?.contextWindow, agentContextWindow(item),
  )
  const input = extractInputTypes(item)
  const reasoningEfforts = extractReasoningEfforts(item)
  return {
    id,
    ...displayName ? { name: displayName } : {},
    ...contextWindow !== undefined ? { contextWindow } : {},
    ...input !== undefined && input.length > 0 ? { input } : {},
    ...reasoningEfforts ? { reasoningEfforts } : {},
  }
}

function agentContextWindow(item) {
  // Some compatible servers nest fields under `capabilities.limits`; ignore non-numeric values.
  return isObject(item.capabilities?.limits) ? item.capabilities.limits.context ?? item.capabilities.limits.contextWindow : undefined
}

/** Read `{data:[...]}`, `{models:[...]}` (Gemini) or a bare array of model entries. */
export function catalogRows(payload) {
  let mapped
  if (isObject(payload?.models)) {
    // The map key is the request id (native discovery treats a nested id only as fallback).
    // Scalar/null/array values are malformed entries, not id-only models: treating
    // {"error":"quota exceeded"} as a catalog would let mirror delete real models.
    mapped = Object.entries(payload.models)
      .filter(([, value]) => isObject(value))
      .map(([id, value]) => ({ ...value, id }))
  }
  const rows = Array.isArray(payload) ? payload
    : Array.isArray(payload?.data) ? payload.data
    : Array.isArray(payload?.models) ? payload.models
    : mapped
  if (!rows) throw new Error('模型目录响应不包含 data 或 models 数组')
  return rows
}

/** Normalize an upstream listing into Map(lowercase id -> discovered capabilities). */
export function parseCatalog(payload) {
  const catalog = new Map()
  for (const raw of catalogRows(payload)) {
    const parsed = parseOne(raw)
    if (!parsed) continue
    const key = parsed.id.toLowerCase()
    const previous = catalog.get(key)
    if (!previous) {
      catalog.set(key, parsed)
      continue
    }
    // Duplicate ids: keep the first scalar evidence and union every positive
    // capability, so a sparse duplicate never narrows an earlier rich row.
    const merged = { ...previous }
    for (const field of ['name', 'contextWindow', 'input', 'reasoningEfforts']) {
      if (merged[field] === undefined && parsed[field] !== undefined) merged[field] = parsed[field]
    }
    const inputSet = new Set([...(previous.input ?? []), ...(parsed.input ?? [])])
    if (inputSet.size > 0) merged.input = SUPPORTED_INPUTS.filter(kind => inputSet.has(kind))
    const levels = new Set([...Object.keys(previous.reasoningEfforts ?? {}), ...Object.keys(parsed.reasoningEfforts ?? {})])
    if (levels.size > 0) merged.reasoningEfforts = Object.fromEntries(POSITIVE_LEVELS.filter(level => levels.has(level)).map(level => [level, level]))
    catalog.set(key, merged)
  }
  return catalog
}

/**
 * Only routes a person hand-declared in the native Models page satisfy all three:
 * explicit api + baseURL + a non-empty models list. Built-in catalog routes are
 * left alone because pi-ai already supplies their metadata.
 */
export function isDiscoverableProvider(profile) {
  return isObject(profile)
    && typeof profile.api === 'string' && profile.api.trim().length > 0
    && typeof profile.baseURL === 'string' && /^https?:\/\//i.test(profile.baseURL.trim())
    && Array.isArray(profile.models) && profile.models.length > 0
}

/** Match llm-pi-ai's listing URL rules for the four supported wire protocols. */
export function listingUrl(profile) {
  if (!isDiscoverableProvider(profile)) throw new Error('不是可由本插件发现的自定义供应商')
  const base = profile.baseURL.trim().replace(/\/+$/, '')
  const api = profile.api.trim().toLowerCase()
  if (api === 'anthropic-messages') {
    const root = base.endsWith('/v1') ? base.slice(0, -3) : base
    return `${root}/v1/models?limit=1000`
  }
  if (api === 'google-generative-ai') return `${base}/models?pageSize=1000`
  return `${base}/models`
}

/**
 * Build discovery headers from the provider's native profile. Configured
 * headers are preserved; credential values arrive only in memory and only on
 * the outbound request. No proxy support is provided.
 */
export function buildDiscoveryHeaders(profile, apiKey) {
  const headers = {}
  if (isObject(profile.headers)) {
    for (const [name, value] of Object.entries(profile.headers)) {
      if (typeof name === 'string' && typeof value === 'string') headers[name.toLowerCase()] = value
    }
  }
  if (!('accept' in headers)) headers.accept = 'application/json'
  const api = typeof profile.api === 'string' ? profile.api.toLowerCase() : ''
  const key = typeof apiKey === 'string' && apiKey.length > 0 ? apiKey : undefined
  if (api === 'anthropic-messages') {
    if (!('anthropic-version' in headers)) headers['anthropic-version'] = '2023-06-01'
    if (key !== undefined) headers['x-api-key'] = key
  } else if (api === 'google-generative-ai') {
    if (key !== undefined) headers['x-goog-api-key'] = key
  } else if (key !== undefined) {
    headers.authorization = `Bearer ${key}`
  }
  return headers
}

/**
 * Merge discovered capabilities into one provider profile without mutating it.
 * Only absent fields are filled. Existing reasoningEfforts (including false),
 * input, capacity, or name always win, so a person's edits are never overwritten.
 */
export function mergeCapabilities(profile, catalog) {
  if (!isObject(profile) || !Array.isArray(profile.models) || !(catalog instanceof Map)) {
    return { changed: false, profile, filled: [] }
  }
  let changed = false
  const filled = []
  const models = profile.models.map(model => {
    if (!isObject(model) || typeof model.id !== 'string') return model
    const capabilities = catalog.get(model.id.toLowerCase())
    if (!capabilities) return model
    const next = { ...model }
    let did = false
    if ((next.name === undefined || next.name === null || next.name === '') && capabilities.name) {
      next.name = capabilities.name
      did = true
    }
    if ((next.contextWindow === undefined || next.contextWindow === null) && capabilities.contextWindow !== undefined) {
      next.contextWindow = capabilities.contextWindow
      did = true
    }
    // Deliberately never fill maxTokens: in DSH a configured maxTokens is sent
    // as the request's default output cap, not merely descriptive metadata.
    if (next.input === undefined && Array.isArray(capabilities.input) && capabilities.input.length > 0) {
      next.input = [...capabilities.input]
      did = true
    }
    if (next.reasoningEfforts === undefined && capabilities.reasoningEfforts) {
      next.reasoningEfforts = { ...capabilities.reasoningEfforts }
      did = true
    }
    if (did) {
      changed = true
      filled.push(model.id)
    }
    return next
  })
  return changed ? { changed: true, profile: { ...profile, models }, filled } : { changed: false, profile, filled }
}

function newModelFromCapabilities(capabilities) {
  return {
    id: capabilities.id,
    ...(capabilities.name ? { name: capabilities.name } : {}),
    ...(capabilities.contextWindow !== undefined ? { contextWindow: capabilities.contextWindow } : {}),
    ...(Array.isArray(capabilities.input) && capabilities.input.length > 0 ? { input: [...capabilities.input] } : {}),
    ...(capabilities.reasoningEfforts ? { reasoningEfforts: { ...capabilities.reasoningEfforts } } : {}),
  }
}

/**
 * Apply the configured model-list strategy without mutating the input profile.
 *
 * - fill: only fill absent fields on models already configured.
 * - add: also append upstream models that are not configured; never remove.
 * - mirror: append missing upstream models and remove configured models absent
 *   from a successful, non-empty upstream catalog.
 *
 * Existing model objects are left intact except for absent capability fields.
 * New entries are built from the catalog and never include maxTokens.
 */
export function syncCapabilities(profile, catalog, strategy = 'fill') {
  const merged = mergeCapabilities(profile, catalog)
  const mode = strategy === 'add' || strategy === 'mirror' ? strategy : 'fill'
  if (mode === 'fill' || !isObject(profile) || !Array.isArray(profile.models) || !(catalog instanceof Map)) {
    return { ...merged, added: [], removed: [] }
  }

  const models = [...merged.profile.models]
  const seen = new Set()
  for (const model of models) {
    if (isObject(model) && typeof model.id === 'string' && model.id.length > 0) seen.add(model.id.toLowerCase())
  }
  const added = []
  for (const capabilities of catalog.values()) {
    if (!isObject(capabilities) || typeof capabilities.id !== 'string' || capabilities.id.length === 0) continue
    const key = capabilities.id.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    models.push(newModelFromCapabilities(capabilities))
    added.push(capabilities.id)
  }

  const removed = []
  if (mode === 'mirror' && catalog.size > 0) {
    const kept = []
    for (const model of models) {
      if (isObject(model) && typeof model.id === 'string' && model.id.length > 0 && !catalog.has(model.id.toLowerCase())) {
        removed.push(model.id)
      } else {
        kept.push(model)
      }
    }
    models.splice(0, models.length, ...kept)
  }

  const changed = merged.changed || added.length > 0 || removed.length > 0
  return changed
    ? { changed: true, profile: { ...merged.profile, models }, filled: merged.filled, added, removed }
    : { changed: false, profile, filled: [], added: [], removed: [] }
}

/**
 * True when at least one model has a field this plugin may fill. Used before
 * any network request, so a fully declared provider never re-sends credentials.
 */
export function hasMissingCapabilities(profile) {
  if (!isObject(profile) || !Array.isArray(profile.models)) return false
  return profile.models.some(model => isObject(model) && typeof model.id === 'string' && (
    model.reasoningEfforts === undefined
    || model.input === undefined
    || model.contextWindow === undefined || model.contextWindow === null
    || model.name === undefined || model.name === null || model.name === ''
  ))
}

/** Stable identity for caching one discovery result for a provider profile. */
export function discoveryFingerprint(providerId, profile) {
  const modelIds = Array.isArray(profile?.models) ? profile.models.map(model => model?.id ?? '') : []
  const headers = isObject(profile?.headers)
    ? Object.entries(profile.headers).sort(([left], [right]) => left.localeCompare(right))
    : []
  return JSON.stringify([providerId, profile?.api, profile?.baseURL, profile?.apiKeyEnv, headers, modelIds])
}
