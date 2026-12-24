import assert from 'node:assert/strict'
import test from 'node:test'

import * as core from '../lib/capabilities.js'

const profile = (overrides = {}) => ({
  api: 'openai-completions',
  baseURL: 'http://127.0.0.1:3425/v1',
  apiKeyEnv: 'MAGPIE_API_KEY',
  models: [{ id: 'opencode-go/deepseek-v4.1-flash' }],
  ...overrides,
})

test('magpie 方言：读取 reasoning_levels / modalities / 容量，只产出正档', () => {
  const catalog = core.parseCatalog({
    object: 'list',
    data: [
      {
        id: 'opencode-go/deepseek-v4.1-flash',
        object: 'model',
        display_name: 'DeepSeek V4.1 Flash',
        context_window: 1_048_576,
        max_output_tokens: 393_216,
        reasoning: true,
        reasoning_levels: ['none', 'low', 'high', 'max'],
        modalities: { input: ['text', 'image', 'pdf', 'video'], output: ['text'] },
      },
      {
        id: 'auto/glm-5.4',
        display_name: 'GLM 5.4',
        context_window: 1_000_000,
        max_output_tokens: 131_072,
        reasoning: true,
        supported_reasoning_levels: [{ effort: 'none' }, { effort: 'low' }, { effort: 'high' }],
        supported_input_modalities: ['text'],
        input_modalities: ['text', 'image'],
      },
    ],
  })
  const one = catalog.get('opencode-go/deepseek-v4.1-flash')
  assert.equal(one.name, 'DeepSeek V4.1 Flash')
  assert.equal(one.contextWindow, 1_048_576)
  assert.equal('maxTokens' in one, false, 'output limit is never harvested as descriptive metadata')
  assert.deepEqual(one.reasoningEfforts, { low: 'low', high: 'high', max: 'max' })
  assert.deepEqual(one.input, ['text', 'image'])
  const two = catalog.get('auto/glm-5.4')
  assert.deepEqual(two.reasoningEfforts, { low: 'low', high: 'high' })
  assert.deepEqual(two.input, ['text', 'image'])
})

test('思考等级：独有 off/none/disabled 或只有 reasoning:true 时不凭空造档位', () => {
  for (const item of [
    { id: 'a', reasoning: true, reasoning_levels: ['none', 'off', 'disabled'] },
    { id: 'b', reasoning: true, reasoning_levels: [] },
    { id: 'c', reasoning: true },
    { id: 'd', reasoning: true, supported_parameters: ['reasoning', 'tools'] },
    { id: 'e', reasoning: false, reasoning_levels: ['low', 'high'] },
    { id: 'f', supported_parameters: ['reasoning'] },
  ]) {
    const cap = core.parseCatalog([item]).get(item.id)
    assert.ok(cap, `row ${item.id} remains an addressable model`)
    assert.equal(cap.reasoningEfforts, undefined, `no invented efforts for ${item.id}`)
  }
})

test('思考等级：各家列表、对象、别名、大小写与禁用标记', () => {
  const payload = {
    data: [
      {
        id: 'obj',
        reasoning: true,
        reasoning: {
          supported: true,
          efforts: [{ effort: 'minimal' }, { level: 'HIGH' }, { id: 'x-high' }, { name: 'none' }],
        },
      },
      {
        id: 'cap',
        capabilities: {
          reasoning: {
            supported: true,
            effort: {
              low: { supported: true },
              medium: { supported: false },
              high: true,
              max: null,
            },
          },
        },
      },
      { id: 'csv', effort_source: 'x', thinking: { levels: 'low, medium,extra-high' } },
      { id: 'str', efforts: ['MINIMAL', 'bogus', 'off', 'high'] },
    ],
  }
  const catalog = core.parseCatalog(payload)
  assert.deepEqual(catalog.get('obj').reasoningEfforts, { minimal: 'minimal', high: 'high', xhigh: 'xhigh' })
  assert.deepEqual(catalog.get('cap').reasoningEfforts, { low: 'low', high: 'high' })
  assert.deepEqual(catalog.get('csv').reasoningEfforts, { low: 'low', medium: 'medium', xhigh: 'xhigh' })
  assert.deepEqual(catalog.get('str').reasoningEfforts, { minimal: 'minimal', high: 'high' })
})

test('OpenRouter/聚合网关方言：architecture.vision/context 与能力布尔值', () => {
  const catalog = core.parseCatalog({
    data: [
      {
        id: 'vendor/vision-model',
        name: 'Vision Model',
        context_length: 200_000,
        architecture: { input_modalities: ['text', 'image', 'file'], output_modalities: ['text'] },
        top_provider: { context_length: 128_000, max_completion_tokens: 16_384 },
        supported_parameters: ['reasoning', 'tools'],
        capabilities: { vision: true },
      },
      {
        id: 'vendor/text-only',
        capabilities: { vision: false },
        supported_parameters: ['tools'],
      },
    ],
  })
  const vision = catalog.get('vendor/vision-model')
  assert.equal(vision.name, 'Vision Model')
  assert.equal(vision.contextWindow, 200_000)
  assert.equal('maxTokens' in vision, false)
  assert.deepEqual(vision.input, ['text', 'image'])
  assert.equal(vision.reasoningEfforts, undefined)
  assert.deepEqual(catalog.get('vendor/text-only').input, ['text'])
  assert.equal(catalog.get('vendor/text-only').reasoningEfforts, undefined)
})

test('Gemini 方言：models 数组、models/ 前缀归一到 id，inputTokenLimit 作为上下文窗口', () => {
  const catalog = core.parseCatalog({
    models: [
      {
        name: 'models/gemini-2.5-pro',
        displayName: 'Gemini 2.5 Pro',
        inputTokenLimit: 1_048_576,
        outputTokenLimit: 65_536,
        supportedGenerationMethods: ['generateContent', 'countTokens'],
      },
    ],
  })
  assert.deepEqual([...catalog.keys()], ['gemini-2.5-pro'])
  assert.deepEqual(catalog.get('gemini-2.5-pro'), {
    id: 'gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    contextWindow: 1_048_576,
  })
})

test('输入类型只输出 DSH 支持的 text/image，不写 audio/video/pdf', () => {
  const catalog = core.parseCatalog([
    { id: 'a', input_modalities: ['image'] },
    { id: 'b', modalities: { input: ['text', 'audio', 'video', 'pdf'] } },
    { id: 'c', capabilities: { input: { modalities: ['text', 'image'] } } },
    { id: 'd', modalities: ['text', 'image'] },
    { id: 'e', input_modalities: ['audio'] },
    { id: 'f' },
    { id: 'g', input_modalities: ['multimodal'] },
    { id: 'h', input_modalities: ['textual', 'not-an-image'] },
  ])
  assert.deepEqual(catalog.get('a').input, ['image'])
  assert.deepEqual(catalog.get('b').input, ['text'])
  assert.deepEqual(catalog.get('c').input, ['text', 'image'])
  assert.deepEqual(catalog.get('d').input, ['text', 'image'])
  assert.equal(catalog.get('e').input, undefined)
  assert.equal(catalog.get('f').input, undefined)
  assert.deepEqual(catalog.get('g').input, ['text', 'image'])
  assert.equal(catalog.get('h').input, undefined)
})

test('容量与名称：只接受正安全整数、不自动收集 maxTokens、不把 Gemini models/ 当显示名、坏响应报错', () => {
  const catalog = core.parseCatalog({
    data: [
      { id: 'a', context_length: '64000', context_window: 128000, max_tokens: 0, max_output_tokens: 4096 },
      { id: 'b', context_length: 'bad', max_tokens: -1, name: 'b' },
      { id: 'decimal', context_window: 0.5, max_output_tokens: '0.9' },
      { id: '', name: 'models/' },
      null,
      42,
    ],
  })
  assert.deepEqual(catalog.get('a'), { id: 'a', contextWindow: 128000 })
  assert.deepEqual(catalog.get('b'), { id: 'b' })
  assert.equal(catalog.get('b').name, undefined)
  assert.deepEqual(catalog.get('decimal'), { id: 'decimal' })
  assert.equal(catalog.size, 3)
  assert.throws(() => core.parseCatalog({ error: 'nope' }), /data 或 models/)
  assert.throws(() => core.parseCatalog(null), /data 或 models/)
})

test('只有显式 api + baseURL + 非空 models 才视为可发现自定义供应商', () => {
  assert.equal(core.isDiscoverableProvider(profile()), true)
  assert.equal(core.isDiscoverableProvider(profile({ api: '' })), false)
  assert.equal(core.isDiscoverableProvider(profile({ api: undefined })), false)
  assert.equal(core.isDiscoverableProvider(profile({ baseURL: undefined })), false)
  assert.equal(core.isDiscoverableProvider(profile({ baseURL: 'not-a-url' })), false)
  assert.equal(core.isDiscoverableProvider(profile({ models: [] })), false)
  assert.equal(core.isDiscoverableProvider({ api: 'openai-completions', baseURL: 'https://example.test/v1' }), false)
  assert.equal(core.isDiscoverableProvider(null), false)
})

test('目录地址遵循四种协议的路径规则', () => {
  assert.equal(core.listingUrl(profile()), 'http://127.0.0.1:3425/v1/models')
  assert.equal(core.listingUrl(profile({ baseURL: 'https://example.test/v1///' })), 'https://example.test/v1/models')
  assert.equal(core.listingUrl(profile({ api: 'openai-responses', baseURL: 'https://example.test/v1/' })), 'https://example.test/v1/models')
  assert.equal(core.listingUrl(profile({ api: 'anthropic-messages', baseURL: 'https://api.example.test' })), 'https://api.example.test/v1/models?limit=1000')
  assert.equal(core.listingUrl(profile({ api: 'anthropic-messages', baseURL: 'https://api.example.test/v1/' })), 'https://api.example.test/v1/models?limit=1000')
  assert.equal(core.listingUrl(profile({ api: 'google-generative-ai', baseURL: 'https://generativelanguage.googleapis.com/v1beta/' })), 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000')
  assert.throws(() => core.listingUrl({ api: 'openai-completions', baseURL: 'https://example.test/v1', models: [] }), /不是可/)
})

test('发现请求头：合并原生 headers、按协议放凭据、不修改输入对象', () => {
  const custom = profile({
    headers: { 'X-Title': 'DSH', Accept: 'application/vnd.test+json', 'X-Custom': 'yes' },
    api: 'openai-completions',
  })
  const headers = core.buildDiscoveryHeaders(custom, 'sk-secret-one')
  assert.equal(headers['x-title'], 'DSH')
  assert.equal(headers['x-custom'], 'yes')
  assert.equal(headers.accept, 'application/vnd.test+json')
  assert.equal(headers.authorization, 'Bearer sk-secret-one')
  assert.equal(JSON.stringify(custom).includes('sk-secret-one'), false)

  const customAuth = core.buildDiscoveryHeaders(profile({ headers: { Authorization: 'Custom abc' } }), undefined)
  assert.equal(customAuth.authorization, 'Custom abc')
  assert.equal(customAuth.accept, 'application/json')

  const anthropic = core.buildDiscoveryHeaders(profile({ api: 'anthropic-messages', headers: { 'anthropic-version': '2099-01-01', 'x-api-key': 'old' } }), 'ant')
  assert.equal(anthropic['anthropic-version'], '2099-01-01')
  assert.equal(anthropic['x-api-key'], 'ant')
  const anthropicDefault = core.buildDiscoveryHeaders(profile({ api: 'anthropic-messages' }), 'ant')
  assert.equal(anthropicDefault['anthropic-version'], '2023-06-01')

  const gemini = core.buildDiscoveryHeaders(profile({ api: 'google-generative-ai' }), 'gm')
  assert.equal(gemini['x-goog-api-key'], 'gm')
  assert.equal(gemini.authorization, undefined)
  assert.equal(core.buildDiscoveryHeaders(profile(), undefined).authorization, undefined)
})

test('合并：只填缺失值，保留用户已有设置，原对象不变', () => {
  const catalog = core.parseCatalog({
    data: [
      {
        id: 'keep',
        display_name: 'Upstream Name',
        context_window: 999_999,
        max_output_tokens: 999_999,
        reasoning: true,
        reasoning_levels: ['none', 'low', 'high', 'max'],
        modalities: { input: ['text', 'image'] },
      },
      {
        id: 'fill',
        display_name: 'Filled Name',
        context_window: 131_072,
        max_output_tokens: 16_384,
        reasoning: true,
        reasoning_levels: ['none', 'low', 'high'],
        modalities: { input: ['text', 'image'] },
      },
      { id: 'emptylevels', reasoning: true, reasoning_levels: ['none'] },
      { id: 'only-output-limit', max_output_tokens: 500 },
    ],
  })
  const userProvider = profile({
    models: [
      {
        id: 'keep',
        name: 'My Name',
        contextWindow: 123,
        maxTokens: 45,
        input: ['image'],
        reasoningEfforts: false,
      },
      { id: 'fill' },
      { id: 'emptylevels', reasoningEfforts: { low: 'low' } },
      { id: 'not-listed' },
      { id: 'only-output-limit' },
    ],
  })
  const snapshot = structuredClone(userProvider)
  const merged = core.mergeCapabilities(userProvider, catalog)
  assert.equal(merged.changed, true)
  assert.deepEqual(merged.filled, ['fill'])
  assert.deepEqual(userProvider, snapshot, 'input provider untouched')
  assert.deepEqual(merged.profile.models[0], snapshot.models[0], 'all existing user settings remain')
  assert.deepEqual(merged.profile.models[1], {
    id: 'fill',
    name: 'Filled Name',
    contextWindow: 131072,
    input: ['text', 'image'],
    reasoningEfforts: { low: 'low', high: 'high' },
  })
  assert.equal('maxTokens' in merged.profile.models[1], false, 'never write an output cap as a side effect')
  assert.deepEqual(merged.profile.models[2], snapshot.models[2])
  assert.deepEqual(merged.profile.models[3], snapshot.models[3])
  assert.deepEqual(merged.profile.models[4], snapshot.models[4], 'maxTokens-only evidence does not edit a model')
  assert.deepEqual(merged.profile.models[0].input, ['image'])
  assert.equal(merged.profile.models[0].reasoningEfforts, false)
})

test('显式否定：supported/enabled/available:false 与 reasoning.supported:false 都不产出档位', () => {
  const catalog = core.parseCatalog([
    {
      id: 'desc',
      reasoning: true,
      supported_reasoning_efforts: [{ effort: 'high', supported: false }, { effort: 'low', supported: true }],
    },
    { id: 'reasoning-off', reasoning: { supported: false, efforts: ['low', 'high'] } },
    {
      id: 'disabled-desc',
      reasoning: true,
      supported_reasoning_levels: [{ effort: 'high', enabled: false }, { effort: 'low', available: false }],
    },
    {
      id: 'map',
      reasoning: true,
      supported_reasoning_levels: { high: { supported: false }, low: { supported: true }, max: { enabled: false } },
    },
    { id: 'outer-available', reasoning: { available: false, efforts: ['high'] } },
    { id: 'cap-available', capabilities: { reasoning: { available: false, efforts: ['high'] } } },
  ])
  assert.deepEqual(catalog.get('desc').reasoningEfforts, { low: 'low' })
  assert.equal(catalog.get('reasoning-off').reasoningEfforts, undefined)
  assert.equal(catalog.get('disabled-desc').reasoningEfforts, undefined)
  assert.deepEqual(catalog.get('map').reasoningEfforts, { low: 'low' })
  assert.equal(catalog.get('outer-available').reasoningEfforts, undefined)
  assert.equal(catalog.get('cap-available').reasoningEfforts, undefined)
})

test('重复模型 id：能力取并集，不被随后较稀疏的同 id 行收窄', () => {
  const catalog = core.parseCatalog([
    {
      id: 'Vendor/Merged',
      display_name: 'First Name',
      context_window: 100_000,
      input_modalities: ['text', 'image'],
      reasoning: true,
      reasoning_levels: ['low', 'high'],
    },
    { id: 'vendor/merged', display_name: 'Later Name', context_window: 5_000, input_modalities: ['text'], reasoning_levels: ['low', 'medium'] },
  ])
  assert.equal(catalog.size, 1)
  assert.deepEqual(catalog.get('vendor/merged'), {
    id: 'Vendor/Merged',
    name: 'First Name',
    contextWindow: 100_000,
    input: ['text', 'image'],
    reasoningEfforts: { low: 'low', medium: 'medium', high: 'high' },
  })
})

test('目录形状：也接受 { models: { id: {...} } } 映射；标量/null/数组异常条目不当成模型', () => {
  const catalog = core.parseCatalog({
    models: {
      'vendor/one': { display_name: 'Vendor One', context_window: 32_000 },
      'vendor/two': null,
      'vendor/alias': { id: 'wrong-id', context_window: 8_192 },
      error: 'upstream quota exceeded',
      'bad/list': ['vendor/fake'],
      'bad/number': 42,
    },
  })
  assert.deepEqual([...catalog.keys()], ['vendor/one', 'vendor/alias'])
  assert.deepEqual(catalog.get('vendor/one'), { id: 'vendor/one', name: 'Vendor One', contextWindow: 32_000 })
  assert.deepEqual(catalog.get('vendor/alias'), { id: 'vendor/alias', contextWindow: 8_192 })
  const scalarError = core.parseCatalog({ models: { error: 'upstream quota exceeded' } })
  assert.equal(scalarError.size, 0)
  const before = profile({ models: [{ id: 'vendor/m1' }, { id: 'vendor/manual', name: 'Mine' }] })
  const untouched = core.syncCapabilities(before, scalarError, 'mirror')
  assert.equal(untouched.changed, false)
  assert.equal(untouched.profile, before)
  assert.deepEqual(untouched.removed, [])
  assert.equal(core.syncCapabilities(before, scalarError, 'add').changed, false)
})

test('hasMissingCapabilities：已填满（含显式 false）即不再触发联网，缺任一可补字段才需要', () => {
  const complete = {
    id: 'm',
    name: 'M',
    contextWindow: 8000,
    maxTokens: 45,
    input: ['text'],
    reasoningEfforts: false,
  }
  assert.equal(core.hasMissingCapabilities({ models: [complete] }), false)
  for (const missing of ['name', 'contextWindow', 'input', 'reasoningEfforts']) {
    const model = { ...complete }
    delete model[missing]
    assert.equal(core.hasMissingCapabilities({ models: [model] }), true, `missing ${missing}`)
    model[missing] = null
    if (missing === 'name' || missing === 'contextWindow') assert.equal(core.hasMissingCapabilities({ models: [model] }), true, `null ${missing}`)
  }
  assert.equal(core.hasMissingCapabilities(null), false)
  assert.equal(core.hasMissingCapabilities({ models: [] }), false)
})

test('normalizeApiKey 与 DSH 同规则：trim 外层空白，拒绝空值、换行、控制字符与非 ASCII', () => {
  assert.deepEqual(core.normalizeApiKey('  sk-abc_123-XYZ  '), { ok: true, value: 'sk-abc_123-XYZ' })
  assert.deepEqual(core.normalizeApiKey(' sk-ok\n'), { ok: true, value: 'sk-ok' }, 'outer whitespace is trimmed like DSH')
  for (const bad of ['', '   ', 'sk secret', 'sk-secret\nInjected: yes', 'sk-secret\rInjected', 'sk-ok\nbad', 'sk-tab\tx', 'sk-密钥', 42, null, undefined]) {
    const result = core.normalizeApiKey(bad)
    assert.equal(result.ok, false)
    assert.equal(JSON.stringify(result).includes('secret'), false)
  }
  assert.equal(core.normalizeApiKey('    ').reason, 'empty')
  assert.equal(core.normalizeApiKey('sk-ok\nbad').reason, 'illegalCharacters')
})

test('合并：没有可补字段时 changed:false；不会改坏空壳或大小写不同的上游 id', () => {
  const catalog = core.parseCatalog([{ id: 'Model/One', context_window: 8000 }])
  const filled = core.mergeCapabilities(profile({ models: [{ id: 'model/one' }] }), catalog)
  assert.equal(filled.changed, true)
  assert.equal(filled.profile.models[0].contextWindow, 8000)
  const again = core.mergeCapabilities(filled.profile, catalog)
  assert.equal(again.changed, false)
  assert.equal(again.profile, filled.profile)
  assert.equal(core.mergeCapabilities(null, catalog).changed, false)
  assert.equal(core.mergeCapabilities(profile(), new Map()).changed, false)
})

test('缓存指纹涵盖协议、地址、密钥引用名、headers 与模型 id 列表', () => {
  const base = profile({ headers: { 'x-b': '2', 'x-a': '1' } })
  const sameDifferentOrder = profile({ headers: { 'x-a': '1', 'x-b': '2' } })
  assert.equal(core.discoveryFingerprint('p', base), core.discoveryFingerprint('p', sameDifferentOrder))
  assert.notEqual(core.discoveryFingerprint('p', base), core.discoveryFingerprint('q', base))
  assert.notEqual(core.discoveryFingerprint('p', base), core.discoveryFingerprint('p', { ...base, headers: { 'x-a': 'changed' } }))
  assert.notEqual(core.discoveryFingerprint('p', base), core.discoveryFingerprint('p', { ...base, models: [{ id: 'other' }] }))
})

function payloadRows() {
  return [
    {
      id: 'vendor/m1',
      display_name: 'Upstream One',
      context_window: 128_000,
      max_output_tokens: 8_192,
      reasoning: true,
      reasoning_levels: ['none', 'low', 'high'],
      modalities: { input: ['text', 'image'] },
    },
    { id: 'vendor/m2', display_name: 'M Two', context_window: 64_000, input_modalities: ['text'], max_output_tokens: 4_096 },
    { id: 'vendor/m3', reasoning: true, reasoning_levels: ['none', 'low', 'high'], max_output_tokens: 1_024 },
  ]
}

test('模型列表策略 fill：只补已有模型的缺失字段，不新增、不删除', () => {
  const original = profile({
    models: [
      { id: 'vendor/m1', name: 'My Name', reasoningEfforts: false, maxTokens: 1234 },
      { id: 'vendor/manual', name: 'Mine', input: ['image'] },
    ],
  })
  const before = JSON.stringify(original)
  const catalog = core.parseCatalog(payloadRows())
  const result = core.syncCapabilities(original, catalog, 'fill')
  assert.equal(result.changed, true)
  assert.deepEqual(result.added, [])
  assert.deepEqual(result.removed, [])
  assert.deepEqual(result.filled, ['vendor/m1'])
  assert.equal(result.profile.models.length, 2)
  assert.deepEqual(result.profile.models[0], {
    id: 'vendor/m1',
    name: 'My Name',
    contextWindow: 128_000,
    maxTokens: 1234,
    input: ['text', 'image'],
    reasoningEfforts: false,
  })
  assert.deepEqual(result.profile.models[1], original.models[1])
  assert.equal(JSON.stringify(original), before, 'input profile is never mutated')
})

test('模型列表策略 add：追加目录里的新 id，保留手动模型与已有值，新模型不写 maxTokens', () => {
  const original = profile({
    models: [
      { id: 'vendor/m1', name: 'My Name', reasoningEfforts: false, maxTokens: 1234 },
      { id: 'vendor/manual', name: 'Mine', input: ['image'] },
    ],
  })
  const before = JSON.stringify(original)
  const catalog = core.parseCatalog(payloadRows())
  const result = core.syncCapabilities(original, catalog, 'add')
  assert.equal(result.changed, true)
  assert.deepEqual(result.added, ['vendor/m2', 'vendor/m3'])
  assert.deepEqual(result.removed, [])
  assert.deepEqual(result.filled, ['vendor/m1'])
  assert.deepEqual(result.profile.models.map(model => model.id), ['vendor/m1', 'vendor/manual', 'vendor/m2', 'vendor/m3'])
  assert.equal(result.profile.models[0].name, 'My Name')
  assert.equal(result.profile.models[0].reasoningEfforts, false)
  assert.equal(result.profile.models[0].maxTokens, 1234)
  assert.deepEqual(result.profile.models[1], original.models[1])
  assert.deepEqual(result.profile.models[2], {
    id: 'vendor/m2',
    name: 'M Two',
    contextWindow: 64_000,
    input: ['text'],
  })
  assert.deepEqual(result.profile.models[3], {
    id: 'vendor/m3',
    reasoningEfforts: { low: 'low', high: 'high' },
  })
  assert.equal('maxTokens' in result.profile.models[2], false)
  assert.equal('maxTokens' in result.profile.models[3], false)
  assert.equal(JSON.stringify(original), before)
  const again = core.syncCapabilities(result.profile, catalog, 'add')
  assert.equal(again.changed, false)
  assert.equal(again.profile, result.profile)
})

test('模型列表策略 mirror：非空目录完整镜像（含手填项）；空目录绝不删除；未知策略回退 fill', () => {
  const original = profile({
    models: [
      { id: 'vendor/m1', name: 'My Name', reasoningEfforts: false, maxTokens: 1234 },
      { id: 'vendor/manual', name: 'Mine', input: ['image'] },
    ],
  })
  const catalog = core.parseCatalog(payloadRows())
  const result = core.syncCapabilities(original, catalog, 'mirror')
  assert.equal(result.changed, true)
  assert.deepEqual(result.added, ['vendor/m2', 'vendor/m3'])
  assert.deepEqual(result.removed, ['vendor/manual'])
  assert.deepEqual(result.profile.models.map(model => model.id), ['vendor/m1', 'vendor/m2', 'vendor/m3'])
  assert.equal(result.profile.models[0].name, 'My Name')
  assert.equal(result.profile.models[0].reasoningEfforts, false)
  assert.equal(result.profile.models[0].maxTokens, 1234)

  const empty = core.syncCapabilities(original, new Map(), 'mirror')
  assert.equal(empty.changed, false)
  assert.equal(empty.profile, original)
  assert.deepEqual(empty.removed, [])

  // A successful non-empty listing that only contains m2 removes both m1 and the manual row; that is the opt-in mirror contract.
  const onlyM2 = core.parseCatalog([payloadRows()[1]])
  const narrowed = core.syncCapabilities(original, onlyM2, 'mirror')
  assert.deepEqual(narrowed.removed, ['vendor/m1', 'vendor/manual'])
  assert.deepEqual(narrowed.profile.models, [{
    id: 'vendor/m2',
    name: 'M Two',
    contextWindow: 64_000,
    input: ['text'],
  }])
  const unknown = core.syncCapabilities(original, catalog, 'unknown')
  assert.equal(unknown.changed, true, 'unknown strategies fall back to fill')
  assert.deepEqual(unknown.added, [])
  assert.deepEqual(unknown.removed, [])
})
