import assert from 'node:assert/strict'
import test from 'node:test'
import { AsyncLocalStorage } from 'node:async_hooks'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

import { Config, apply, __test } from '../index.js'

const originalFetch = globalThis.fetch
const encoder = new TextEncoder()
const FILL = Object.freeze({ strategy: 'fill', intervalMinutes: 30 })

const payload = {
  object: 'list',
  data: [
    {
      id: 'vendor/m1',
      display_name: 'M One',
      context_window: 128_000,
      max_output_tokens: 8_192,
      reasoning: true,
      reasoning_levels: ['none', 'low', 'high'],
      modalities: { input: ['text', 'image'] },
    },
    {
      id: 'vendor/m2',
      display_name: 'M Two',
      context_window: 64_000,
      input_modalities: ['text'],
    },
  ],
}

const jsonResponse = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', ...headers },
})

function provider(overrides = {}) {
  return {
    api: 'openai-completions',
    baseURL: 'http://upstream.test/v1',
    apiKeyEnv: 'TEST_PROVIDER_KEY',
    models: [{ id: 'vendor/m1' }],
    ...overrides,
  }
}

function harness(t, options = {}) {
  let state = { providers: { vendor: options.provider ?? provider() } }
  let editCalls = 0
  let fetchCalls = 0
  let disposeFns = []
  const editStores = []
  const info = []
  const warn = []
  const storage = new AsyncLocalStorage()
  const originalNow = Date.now
  t.after(() => {
    Date.now = originalNow
    globalThis.fetch = originalFetch
  })
  const credentials = {
    resolve: async () => {
      if (options.credentialError) throw new Error('credential backend says secret sk-ERROR-SECRET')
      return Object.hasOwn(options, 'resolvedCredential') ? options.resolvedCredential : { value: '  sk-test-key  ', source: 'file' }
    },
  }
  const editor = {
    entries: () => [{ options: { id: 'llm-pi-ai', get config() { return state } } }],
    edit: async (entry, change) => {
      editCalls += 1
      editStores.push(storage.getStore())
      if (options.beforeEdit) await options.beforeEdit()
      const next = change(entry.options.config, {})
      state = next
    },
  }
  const ctx = {
    logger: { info: message => info.push(message), warn: message => warn.push(message) },
    get(name) {
      if (name === 'configEditor') return editor
      if (name === 'credentials') return credentials
      if (name === 'hmr') return { executing: storage }
      return undefined
    },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposeFns.push(dispose)
    },
  }
  globalThis.fetch = async (url, init) => {
    fetchCalls += 1
    if (options.fetch) return options.fetch(url, init, fetchCalls)
    return jsonResponse(payload)
  }
  const h = {
    ctx,
    editor,
    storage,
    info,
    warn,
    get state() { return state },
    setState(next) { state = next },
    get editCalls() { return editCalls },
    get fetchCalls() { return fetchCalls },
    editStores,
    dispose() { for (const fn of disposeFns.splice(0)) fn() },
  }
  return h
}

async function runReconcile(h, signal = new AbortController().signal, cache = new Map(), failedKeys = new Set(), options = FILL) {
  await __test.reconcile(h.ctx, h.editor, cache, failedKeys, h.ctx.logger, signal, options)
  return { cache, failedKeys }
}

test('写回：补齐缺失能力、不写 maxTokens、凭据只进请求头；HMR 继承上下文被清掉', async t => {
  const h = harness(t, { provider: provider({ headers: { 'X-Title': 'DSH Test' } }) })
  let auth
  globalThis.fetch = async (url, init, n) => {
    auth = new Headers(init.headers).get('authorization')
    assert.equal(url.pathname, '/v1/models')
    assert.equal(new Headers(init.headers).get('x-title'), 'DSH Test')
    assert.equal(init.redirect, 'error')
    return jsonResponse(payload)
  }
  const controller = new AbortController()
  await h.storage.run(true, () => __test.runOutsideHmrContext(h.ctx, () => __test.reconcile(
    h.ctx, h.editor, new Map(), new Set(), h.ctx.logger, controller.signal, FILL,
  )))
  assert.equal(h.editCalls, 1)
  assert.deepEqual(h.editStores, [undefined], 'configEditor.edit must not run inside inherited HMR ALS context')
  assert.equal(auth, 'Bearer sk-test-key', 'outer whitespace is trimmed like native DSH')
  assert.deepEqual(h.state.providers.vendor.models, [{
    id: 'vendor/m1',
    name: 'M One',
    contextWindow: 128_000,
    input: ['text', 'image'],
    reasoningEfforts: { low: 'low', high: 'high' },
  }])
  assert.equal('maxTokens' in h.state.providers.vendor.models[0], false)
  assert.equal(JSON.stringify(h.state).includes('sk-test-key'), false)
  assert.equal(JSON.stringify(h.info.concat(h.warn)).includes('sk-test-key'), false)
})

test('停止无意义的轮询联网：已补齐后跨 TTL 不重取；重新拉取清空仍用缓存补回；指纹变化才重取并清理离场缓存', async t => {
  let network = 0
  const h = harness(t, {
    fetch: async () => {
      network += 1
      return jsonResponse(payload)
    },
  })
  const cache = new Map()
  const failedKeys = new Set()
  await runReconcile(h, undefined, cache, failedKeys)
  assert.equal(network, 1)
  assert.equal(h.editCalls, 1)
  await runReconcile(h, undefined, cache, failedKeys)
  assert.equal(network, 1, 'fully filled provider must not refetch')
  assert.equal(h.editCalls, 1)
  const realNow = Date.now()
  Date.now = () => realNow + 24 * 60 * 60_000
  await runReconcile(h, undefined, cache, failedKeys)
  assert.equal(network, 1, 'even long after TTL, a settled fingerprint is not refetched')
  assert.equal(h.editCalls, 1)
  Date.now = () => realNow
  // Simulate DSH's native model pull writing fresh rows and dropping discovered fields.
  h.setState({ providers: { vendor: provider() } })
  await runReconcile(h, undefined, cache, failedKeys)
  assert.equal(network, 1, 'the cached catalog refills the same fingerprint without a new credentialed request')
  assert.equal(h.editCalls, 2)
  assert.deepEqual(h.state.providers.vendor.models[0].reasoningEfforts, { low: 'low', high: 'high' })
  // A new model id changes the fingerprint -> discover again (response still only has m1).
  h.setState({ providers: { vendor: provider({ models: [{ id: 'vendor/m1' }, { id: 'vendor/m2' }] }) } })
  await runReconcile(h, undefined, cache, failedKeys)
  assert.equal(network, 2)
  assert.equal(h.state.providers.vendor.models[1].name, 'M Two')
  // Removing the provider prunes cache and failed-key records.
  h.setState({ providers: {} })
  await runReconcile(h, undefined, cache, failedKeys)
  assert.equal(cache.size, 0)
  assert.equal(failedKeys.size, 0)
})

test('安全：非法/缺失凭据在请求前失败，中文警告与实际错误绝不回显任何密钥材料', async t => {
  for (const scenario of [
    { resolvedCredential: { value: 'sk-TOP-SECRET\nInjected: yes' }, expected: '凭据包含非法字符', raw: 'sk-TOP-SECRET' },
    { resolvedCredential: { value: '   ' }, expected: '凭据为空', raw: 'resolvedCredential' },
    { resolvedCredential: undefined, expected: '凭据未配置', raw: 'resolvedCredential' },
    { credentialError: true, expected: '凭据解析失败', raw: 'sk-ERROR-SECRET' },
  ]) {
    const h = harness(t, scenario)
    await runReconcile(h)
    assert.equal(h.fetchCalls, 0, `${scenario.expected}: no network without a valid required credential`)
    assert.equal(h.editCalls, 0)
    const logged = h.warn.join('\n')
    assert.ok(logged.includes(scenario.expected), `logs explain ${scenario.expected}`)
    assert.equal(logged.includes(scenario.raw), false)
    assert.equal(logged.includes('Injected'), false)
    assert.equal(logged.includes('sk-'), false)
  }
  // Invalid custom header (native headers is a supported config field): reject safely before fetch.
  const headerHarness = harness(t, { provider: provider({ headers: { 'x-injected': 'sk-HEADER-SECRET\nbad' } }) })
  await runReconcile(headerHarness)
  assert.equal(headerHarness.fetchCalls, 0)
  assert.ok(headerHarness.warn.join('\n').includes('请求头包含非法字符'))
  assert.equal(headerHarness.warn.join('\n').includes('sk-HEADER-SECRET'), false)
  // fetch may throw TypeError whose message embeds a raw header value: never forward it.
  const typeHarness = harness(t, {
    fetch: async () => { throw new TypeError('Bearer sk-FETCH-SECRET\nInjected: yes') },
  })
  await runReconcile(typeHarness)
  assert.equal(typeHarness.editCalls, 0)
  const typeLog = typeHarness.warn.join('\n')
  assert.ok(typeLog.includes('网络请求失败或请求头无效'))
  assert.equal(typeLog.includes('sk-FETCH-SECRET'), false)
  assert.equal(typeLog.includes('Injected'), false)
  assert.equal(__test.safeFailure(new TypeError('secret sk-RAW')).includes('sk-RAW'), false)
})

test('响应体上限：按实际解压字节流计数，超过 8MiB 类的上限立即取消，不信任 Content-Length', async () => {
  let pulls = 0
  let canceled = false
  const lyingStream = new ReadableStream({
    pull(controller) {
      if (pulls === 0) controller.enqueue(encoder.encode('123456'))
      else if (pulls === 1) controller.enqueue(encoder.encode('789012'))
      else controller.close()
      pulls += 1
    },
    cancel() { canceled = true },
  })
  const lying = new Response(lyingStream, { headers: { 'content-length': '1' } })
  await assert.rejects(__test.readResponseText(lying, 10), error => error.message === '模型目录响应过大')
  assert.equal(canceled, true, 'reader.cancel reached the underlying source as soon as the bound was crossed')

  let canceledEarly = false
  const endless = new ReadableStream({
    pull(controller) { controller.enqueue(encoder.encode('x')) },
    cancel() { canceledEarly = true },
  })
  const oversizedHeader = new Response(endless, { headers: { 'content-length': '999999999' } })
  await assert.rejects(__test.readResponseText(oversizedHeader, 10), error => error.message === '模型目录响应过大')
  assert.equal(canceledEarly, true)

  assert.equal(await __test.readResponseText(new Response('1234567890'), 10), '1234567890')
  await assert.rejects(__test.readResponseText(new Response('12345678901'), 10), /响应过大/)
  // UTF-16 code units are not bytes: four CJK chars are 12 UTF-8 bytes.
  await assert.rejects(__test.readResponseText(new Response('模型模型'), 11), /响应过大/)
  assert.equal(await __test.readResponseText(new Response('模型模型'), 12), '模型模型')
})

test('生命周期：fetch 在途或等待 edit 锁时被停止，都不再写回配置或再记成功日志', async t => {
  let releaseFetch
  let fetchStarted
  const started = new Promise(resolve => { fetchStarted = resolve })
  const h = harness(t, {
    fetch: () => new Promise(resolve => {
      releaseFetch = () => resolve(jsonResponse(payload))
      fetchStarted()
    }),
  })
  const controller = new AbortController()
  const cache = new Map()
  const failedKeys = new Set()
  const pending = __test.reconcile(h.ctx, h.editor, cache, failedKeys, h.ctx.logger, controller.signal, FILL)
  await started
  controller.abort()
  releaseFetch()
  await pending
  assert.equal(h.editCalls, 0)
  assert.deepEqual(h.state.providers.vendor.models, [{ id: 'vendor/m1' }])
  assert.deepEqual(h.warn, [], 'disposal is not a provider failure warning')

  let releaseEdit
  let editStarted
  const waiting = new Promise(resolve => { editStarted = resolve })
  const h2 = harness(t, {
    beforeEdit: () => new Promise(resolve => {
      releaseEdit = resolve
      editStarted()
    }),
  })
  const controller2 = new AbortController()
  const pending2 = __test.reconcile(h2.ctx, h2.editor, new Map(), new Set(), h2.ctx.logger, controller2.signal, FILL)
  await waiting
  controller2.abort()
  releaseEdit()
  await pending2
  assert.equal(h2.editCalls, 1, 'edit was entered')
  assert.deepEqual(h2.state.providers.vendor.models, [{ id: 'vendor/m1' }], 'callback refused the stale write')
  assert.deepEqual(h2.info, [])
})

test('真实定时器 + 继承的 HMR AsyncLocalStorage：默认 add 策略仍能完成写入，dispose 后停止', async t => {
  const h = harness(t)
  h.storage.run(true, () => { apply(h.ctx) })
  // Wait for a condition rather than assuming 350ms of CI slack after the 1200ms first look.
  for (let waited = 0; waited < 5_000 && h.editCalls === 0; waited += 50) await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(h.fetchCalls, 1)
  assert.equal(h.editCalls, 1)
  assert.deepEqual(h.editStores, [undefined])
  assert.deepEqual(h.state.providers.vendor.models[0].reasoningEfforts, { low: 'low', high: 'high' })
  assert.deepEqual(h.state.providers.vendor.models.map(model => model.id), ['vendor/m1', 'vendor/m2'], 'default config is add')
  assert.ok(h.info.join('\n').includes('策略 add，每 30 分钟刷新上游目录'))
  h.dispose()
  await new Promise(resolve => setTimeout(resolve, 2_300))
  assert.equal(h.fetchCalls, 1)
  assert.equal(h.editCalls, 1)
})

test('原生 Config schema：默认 add/30，周期只接受 5–30 的整数，策略只接受 fill/add/mirror', () => {
  const plain = input => {
    const parsed = Config(input)
    assert.equal(typeof parsed.strategy.get, 'function', 'strategy must be volatile so settings.describe exposes it to the native form')
    assert.equal(typeof parsed.intervalMinutes.get, 'function', 'intervalMinutes must be volatile so settings.describe exposes it to the native form')
    return { strategy: parsed.strategy.get(), intervalMinutes: parsed.intervalMinutes.get() }
  }
  assert.deepEqual(plain({}), { strategy: 'add', intervalMinutes: 30 })
  for (const strategy of ['fill', 'add', 'mirror']) assert.deepEqual(plain({ strategy }), { strategy, intervalMinutes: 30 })
  for (const intervalMinutes of [5, 6, 29, 30]) assert.deepEqual(plain({ intervalMinutes }), { strategy: 'add', intervalMinutes })
  for (const intervalMinutes of [4, 31, 0, -5, 5.5, '10', Number.NaN]) {
    assert.throws(() => Config({ intervalMinutes }), `intervalMinutes=${String(intervalMinutes)} must be rejected`)
  }
  assert.throws(() => Config({ strategy: 'sync' }))
  assert.deepEqual(__test.normalizeOptions(undefined), { strategy: 'add', intervalMinutes: 30 })
  assert.deepEqual(__test.normalizeOptions({ strategy: 'bogus', intervalMinutes: 4 }), { strategy: 'add', intervalMinutes: 30 })
  assert.deepEqual(__test.normalizeOptions({ strategy: 'mirror', intervalMinutes: 5 }), { strategy: 'mirror', intervalMinutes: 5 })
  // Cordis volatile fields are read through get(); one live reference reflects edits without re-activation.
  let strategy = 'fill'
  let intervalMinutes = 12
  const live = { strategy: { get: () => strategy }, intervalMinutes: { get: () => intervalMinutes } }
  assert.deepEqual(__test.normalizeOptions(live), { strategy: 'fill', intervalMinutes: 12 })
  strategy = 'mirror'
  intervalMinutes = 7
  assert.deepEqual(__test.normalizeOptions(live), { strategy: 'mirror', intervalMinutes: 7 })
})

test('原生配置 UI 贡献：manifest 暴露 client，表单直接注册到插件级设置并保留组件级入口', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.equal(pkg.exports['./client'], './client.js')
  assert.ok(pkg.files.includes('client.js'), 'npm pack must ship the browser entry')
  assert.equal(pkg.engines.dsh, '>=0.3.0-rc.1 <0.5.0-0', 'support starts at the lowest 0.3.0 RC verified for both native UI and Host')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.dsh.client.immediately, true)
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-plugin-manager'))
  let definition
  const sandbox = { window: { __ModuleLoader__: { load(value) { definition = value } } } }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  assert.equal(definition.id, 'dsh-provider-capabilities')
  const ReactStub = {
    createElement: () => null,
    useState: value => [value, () => {}],
    useEffect: () => {},
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
  }
  const client = definition.factory(name => {
    assert.equal(name, 'react')
    return ReactStub
  })
  assert.deepEqual([...client.inject], ['slots', 'configForms'])
  const injectedSlots = []
  const registered = []
  const fakeForm = { state: { status: 'ready', value: {}, writable: true }, subscribe: () => () => {}, getSnapshot: () => ({}) }
  let requestedNamespace
  client.apply({
    configForms: { get(namespace) { requestedNamespace = namespace; return fakeForm } },
    slots: {
      inject(slot, callback) {
        injectedSlots.push(slot)
        return callback()
      },
      register(target, component) {
        registered.push({ target, component })
      },
    },
  })
  assert.equal(requestedNamespace, 'provider-capabilities')
  assert.deepEqual(injectedSlots, ['plugins.bundle.config', 'plugins.row.config'])
  assert.equal(registered.length, 2)
  const bundle = registered.find(entry => entry.target.name === 'plugins.bundle.config')
  assert.equal(bundle.target.key, 'dsh-provider-capabilities', 'bundle-level card is visible immediately on the Settings tab')
  assert.equal(registered.find(entry => entry.target.name === 'plugins.row.config').target.key, 'dsh-provider-capabilities#provider-capabilities')
  assert.equal(typeof bundle.component, 'function')
  assert.equal(bundle.component, registered.find(entry => entry.target.name === 'plugins.row.config').component)
  for (const control of ["'data-setting': 'strategy'", "'data-setting': 'intervalMinutes'", "'data-action': 'save'", "'data-action': 'reset'"]) {
    assert.ok(source.includes(control), `native form must retain ${control}`)
  }
})

test('add 周期：首查自动追加新模型并补全；自身写入不触发重复 fetch；到期按 intervalMinutes 重新发现', async t => {
  let network = 0
  const h = harness(t, {
    fetch: async () => {
      network += 1
      return jsonResponse(payload)
    },
  })
  const realNow = Date.now()
  let now = realNow
  Date.now = () => now
  const options = Object.freeze({ strategy: 'add', intervalMinutes: 5 })
  const cache = new Map()
  const failedKeys = new Set()
  await runReconcile(h, undefined, cache, failedKeys, options)
  assert.equal(network, 1)
  assert.equal(h.editCalls, 1)
  assert.deepEqual(h.state.providers.vendor.models, [
    {
      id: 'vendor/m1',
      name: 'M One',
      contextWindow: 128_000,
      input: ['text', 'image'],
      reasoningEfforts: { low: 'low', high: 'high' },
    },
    { id: 'vendor/m2', name: 'M Two', contextWindow: 64_000, input: ['text'] },
  ])
  assert.equal(h.state.providers.vendor.models.some(model => 'maxTokens' in model), false)
  assert.match(h.info.join('\n'), /add.*新增 1、移除 0、补全 1 个模型/)
  assert.equal(cache.size, 1, 'old fingerprint entry was re-keyed, not duplicated')
  assert.equal([...cache.values()][0].expiresAt, now + 5 * 60_000)
  await runReconcile(h, undefined, cache, failedKeys, options)
  assert.equal(network, 1, 'our own edit must not cause a second immediate fetch')
  assert.equal(h.editCalls, 1)
  now += 5 * 60_000 - 1
  await runReconcile(h, undefined, cache, failedKeys, options)
  assert.equal(network, 1, 'still inside the configured interval')
  now += 1
  await runReconcile(h, undefined, cache, failedKeys, options)
  assert.equal(network, 2, 'rechecks exactly when the configured period elapses')
  assert.equal(h.editCalls, 1, 'unchanged catalog is idempotent')
  // A different configured period (6 minutes) is applied to the refreshed entry.
  now += 6 * 60_000
  await runReconcile(h, undefined, cache, failedKeys, { strategy: 'add', intervalMinutes: 6 })
  assert.equal(network, 3)
  assert.equal([...cache.values()][0].expiresAt, now + 6 * 60_000)
})

test('mirror：仅成功且非空目录才自动增删（显式包括手填项）；空/错误目录保留原列表，恢复后可按新目录收敛', async t => {
  let network = 0
  let response = () => jsonResponse(payload)
  const h = harness(t, {
    provider: provider({
      models: [
        { id: 'vendor/m1', name: '我的手填名称', reasoningEfforts: false, maxTokens: 1234 },
        { id: 'vendor/manual', name: 'Mine' },
      ],
    }),
    fetch: async () => {
      network += 1
      return response()
    },
  })
  const realNow = Date.now()
  let now = realNow
  Date.now = () => now
  const options = Object.freeze({ strategy: 'mirror', intervalMinutes: 5 })
  const cache = new Map()
  const failedKeys = new Set()
  await runReconcile(h, undefined, cache, failedKeys, options)
  assert.equal(network, 1)
  assert.equal(h.editCalls, 1)
  assert.deepEqual(h.state.providers.vendor.models.map(model => model.id), ['vendor/m1', 'vendor/m2'])
  assert.equal(h.state.providers.vendor.models[0].name, '我的手填名称')
  assert.equal(h.state.providers.vendor.models[0].reasoningEfforts, false)
  assert.equal(h.state.providers.vendor.models[0].maxTokens, 1234)
  assert.match(h.info.join('\n'), /mirror.*新增 1、移除 1、补全 1 个模型/)

  // Due refresh returns a well-formed but empty model list: no deletion, warning, retry after 30s.
  response = () => jsonResponse({ object: 'list', data: [] })
  now += 5 * 60_000
  await runReconcile(h, undefined, cache, failedKeys, options)
  assert.equal(network, 2)
  assert.equal(h.editCalls, 1)
  assert.deepEqual(h.state.providers.vendor.models.map(model => model.id), ['vendor/m1', 'vendor/m2'])
  assert.ok(h.warn.join('\n').includes('模型目录为空'))
  // HTTP failure also preserves the list and is cooled down; no deletion based on stale/errored data.
  response = () => jsonResponse({ error: 'unavailable' }, 503)
  now += 29_999
  await runReconcile(h, undefined, cache, failedKeys, options)
  assert.equal(network, 2, 'failure backoff is still active')
  now += 1
  await runReconcile(h, undefined, cache, failedKeys, options)
  assert.equal(network, 3)
  assert.equal(h.editCalls, 1)
  assert.deepEqual(h.state.providers.vendor.models.map(model => model.id), ['vendor/m1', 'vendor/m2'])
  // After recovery, a successful non-empty catalog containing only m2 removes m1 too: this is the explicit mirror contract.
  response = () => jsonResponse({ object: 'list', data: [payload.data[1]] })
  now += 30_000
  await runReconcile(h, undefined, cache, failedKeys, options)
  assert.equal(network, 4)
  assert.equal(h.editCalls, 2)
  assert.deepEqual(h.state.providers.vendor.models, [{ id: 'vendor/m2', name: 'M Two', contextWindow: 64_000, input: ['text'] }])
  assert.match(h.info.join('\n'), /mirror.*新增 0、移除 1、补全 0 个模型/)

  // Malformed HTTP 200 object-shaped error: not a model catalog. Must never delete or add a pseudo-model.
  response = () => jsonResponse({ models: { error: 'upstream quota exceeded' } })
  now += 5 * 60_000
  await runReconcile(h, undefined, cache, failedKeys, options)
  assert.equal(network, 5)
  assert.equal(h.editCalls, 2, 'mirror must not edit on a scalar error map')
  assert.deepEqual(h.state.providers.vendor.models, [{ id: 'vendor/m2', name: 'M Two', contextWindow: 64_000, input: ['text'] }])

  let addNetwork = 0
  const addHarness = harness(t, {
    provider: provider({ models: [{ id: 'vendor/m1', name: 'Keep Me' }] }),
    fetch: async () => {
      addNetwork += 1
      return jsonResponse({ models: { error: 'upstream quota exceeded' } })
    },
  })
  await runReconcile(addHarness, undefined, new Map(), new Set(), { strategy: 'add', intervalMinutes: 30 })
  assert.equal(addNetwork, 1)
  assert.equal(addHarness.editCalls, 0)
  assert.deepEqual(addHarness.state.providers.vendor.models, [{ id: 'vendor/m1', name: 'Keep Me' }])
  assert.ok(addHarness.warn.join('\n').includes('模型目录为空'))
})
