import assert from 'node:assert/strict'
import test from 'node:test'
import { AsyncLocalStorage } from 'node:async_hooks'

import { apply, __test } from '../index.js'

const originalFetch = globalThis.fetch
const encoder = new TextEncoder()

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

async function runReconcile(h, signal = new AbortController().signal, cache = new Map(), failedKeys = new Set()) {
  await __test.reconcile(h.ctx, h.editor, cache, failedKeys, h.ctx.logger, signal)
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
    h.ctx, h.editor, new Map(), new Set(), h.ctx.logger, controller.signal,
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
  const pending = __test.reconcile(h.ctx, h.editor, cache, failedKeys, h.ctx.logger, controller.signal)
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
  const pending2 = __test.reconcile(h2.ctx, h2.editor, new Map(), new Set(), h2.ctx.logger, controller2.signal)
  await waiting
  controller2.abort()
  releaseEdit()
  await pending2
  assert.equal(h2.editCalls, 1, 'edit was entered')
  assert.deepEqual(h2.state.providers.vendor.models, [{ id: 'vendor/m1' }], 'callback refused the stale write')
  assert.deepEqual(h2.info, [])
})

test('真实定时器 + 继承的 HMR AsyncLocalStorage：apply 仍能完成写入，dispose 后停止', async t => {
  const h = harness(t)
  h.storage.run(true, () => { apply(h.ctx) })
  // Wait for a condition rather than assuming 350ms of CI slack after the 1200ms first look.
  for (let waited = 0; waited < 5_000 && h.editCalls === 0; waited += 50) await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(h.fetchCalls, 1)
  assert.equal(h.editCalls, 1)
  assert.deepEqual(h.editStores, [undefined])
  assert.deepEqual(h.state.providers.vendor.models[0].reasoningEfforts, { low: 'low', high: 'high' })
  h.dispose()
  await new Promise(resolve => setTimeout(resolve, 2_300))
  assert.equal(h.fetchCalls, 1)
  assert.equal(h.editCalls, 1)
})
