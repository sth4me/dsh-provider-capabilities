/**
 * Browser contribution for the native DSH Plugins page.
 *
 * This is not a standalone settings page. The same card is registered directly
 * in the bundle-level `plugins.bundle.config` slot (the visible Settings tab of
 * the plugin page) and in the drill-down `plugins.row.config` slot. It reads the
 * Host-owned ConfigForm through DSH's configForms service and edits only the two
 * fields declared by the Host's Schemastery Config. Validation, persistence,
 * revision fencing and restart behavior all remain with DSH.
 */
window.__ModuleLoader__.load({
  id: 'dsh-provider-capabilities',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const BUNDLE_NAME = 'dsh-provider-capabilities'
    const ROW_KEY = `${BUNDLE_NAME}#provider-capabilities`
    const SETTINGS_NAMESPACE = 'provider-capabilities'
    const STRATEGIES = [
      ['add', 'add — 追加新模型，不删除 / append only'],
      ['fill', 'fill — 只补缺失字段 / fill gaps only'],
      ['mirror', 'mirror — 完整镜像，会删除 / full mirror (deletes)'],
    ]
    const box = {
      display: 'grid', gap: '14px', padding: '16px', borderRadius: '10px',
      border: '1px solid var(--dsh-color-border, rgba(127,127,127,.32))',
      background: 'var(--dsh-color-bg-secondary, rgba(127,127,127,.08))',
      color: 'inherit', fontSize: '14px', lineHeight: 1.5, maxWidth: '640px',
    }
    const row = { display: 'grid', gap: '6px' }
    const control = {
      font: 'inherit', color: 'inherit', padding: '7px 9px', borderRadius: '7px',
      border: '1px solid var(--dsh-color-border, rgba(127,127,127,.45))',
      background: 'var(--dsh-color-bg-input, rgba(127,127,127,.12))', maxWidth: '100%',
    }
    const hint = { margin: 0, opacity: 0.78, fontSize: '12.5px' }
    const actions = { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }
    const button = {
      font: 'inherit', cursor: 'pointer', padding: '7px 14px', borderRadius: '7px',
      border: '1px solid var(--dsh-color-border, rgba(127,127,127,.45))',
      color: 'inherit', background: 'var(--dsh-color-bg-button, rgba(127,127,127,.16))',
    }

    function makeCapabilitySettings(form) {
      const subscribe = listener => form.subscribe(listener)
      const getSnapshot = () => form.getSnapshot()
      return function CapabilitySettings(props) {
      if (props.view === 'summary') return 'DSH 模型发现增强'
      const snapshot = React.useSyncExternalStore(subscribe, getSnapshot)
      const saved = snapshot?.value ?? {}
      const savedStrategy = typeof saved.strategy === 'string' ? saved.strategy : 'add'
      const savedInterval = Number.isInteger(saved.intervalMinutes) ? saved.intervalMinutes : 30
      const [strategy, setStrategy] = React.useState(savedStrategy)
      const [interval, setIntervalText] = React.useState(String(savedInterval))
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState('')
      React.useEffect(() => {
        setStrategy(savedStrategy)
        setIntervalText(String(savedInterval))
      }, [savedStrategy, savedInterval])
      const parsed = Number(interval)
      const validInterval = /^\d+$/.test(interval.trim()) && Number.isInteger(parsed) && parsed >= 5 && parsed <= 30
      const dirty = strategy !== savedStrategy || parsed !== savedInterval || String(savedInterval) !== interval
      const writable = Boolean(snapshot?.writable && snapshot?.status === 'ready')
      const disabled = busy || !writable
      const save = async () => {
        if (!form || !validInterval || busy) return
        setBusy(true)
        setNotice('')
        try {
          const accepted = await form.mutate([
            { op: 'set', path: ['strategy'], value: strategy },
            { op: 'set', path: ['intervalMinutes'], value: parsed },
          ], snapshot.revision)
          setNotice(accepted ? '已保存。DSH 正在应用新配置。/ Saved. DSH is applying the new configuration.' : '保存被拒绝，已还原为当前值。/ Rejected; restored current values.')
        } catch {
          setNotice('保存失败，请稍后重试。/ Save failed; try again.')
        } finally {
          setBusy(false)
        }
      }
      const reset = () => {
        setStrategy(savedStrategy)
        setIntervalText(String(savedInterval))
        setNotice('')
      }
      if (!form) {
        return h('div', { style: box, 'data-provider-capabilities-config': 'unavailable' }, '当前页面没有提供配置表单。/ Configuration form unavailable on this page.')
      }
      if (!snapshot || snapshot.status === 'loading') {
        return h('div', { style: box, 'data-provider-capabilities-config': 'loading' }, '正在读取插件配置… / Loading plugin configuration…')
      }
      if (snapshot.status === 'unavailable') {
        return h('div', { style: box, 'data-provider-capabilities-config': 'unavailable' }, '当前 DSH 未提供此插件的原生配置。/ This DSH build does not expose the plugin’s native configuration.')
      }
      return h('div', { style: box, 'data-provider-capabilities-config': 'form' }, [
        h('div', { key: 'intro', style: row }, [
          h('strong', { key: 'title' }, '模型目录维护策略 / Model catalog strategy'),
          h('p', { key: 'desc', style: hint }, '保存后由 DSH 原生配置校验并重载插件。已有模型和手填值始终保留，不自动写 maxTokens。'),
        ]),
        h('label', { key: 'strategy', style: row }, [
          h('span', { key: 'label' }, '策略 / Strategy'),
          h('select', {
            key: 'select', style: control, value: strategy, disabled,
            'aria-label': 'Strategy', 'data-setting': 'strategy',
            onChange: event => { setStrategy(event.target.value); setNotice('') },
          }, STRATEGIES.map(([value, label]) => h('option', { key: value, value }, label))),
        ]),
        h('label', { key: 'interval', style: row }, [
          h('span', { key: 'label' }, '检查周期 / Refresh interval（分钟 / minutes，5–30）'),
          h('input', {
            key: 'input', type: 'number', min: 5, max: 30, step: 1, inputMode: 'numeric',
            style: { ...control, maxWidth: '120px' }, value: interval, disabled,
            'aria-label': 'Interval minutes', 'data-setting': 'intervalMinutes',
            onChange: event => { setIntervalText(event.target.value); setNotice('') },
          }),
          h('span', { key: 'help', style: hint }, 'add / mirror：启动先查一次，之后按该周期刷新上游目录。fill：只在已有模型仍有缺失字段时联网。'),
          !validInterval ? h('span', { key: 'invalid', role: 'alert', style: { ...hint, color: 'var(--dsh-color-danger, #d9534f)' } }, '请输入 5 到 30 的整数。/ Enter a whole number from 5 to 30.') : null,
        ]),
        h('div', { key: 'actions', style: actions }, [
          h('button', { key: 'save', type: 'button', style: { ...button, opacity: disabled || !dirty || !validInterval ? 0.55 : 1 }, disabled: disabled || !dirty || !validInterval, onClick: save, 'data-action': 'save' }, busy ? '保存中… / Saving…' : '保存 / Save'),
          h('button', { key: 'reset', type: 'button', style: button, disabled: busy || !dirty, onClick: reset, 'data-action': 'reset' }, '还原 / Reset'),
        ]),
        notice ? h('div', { key: 'notice', role: 'status', style: hint, 'data-config-notice': 'true' }, notice) : null,
        !snapshot.writable ? h('div', { key: 'readonly', role: 'status', style: hint }, '当前配置为只读，请在可写的 profile 中修改。/ Read-only in this profile.') : null,
      ])
      }
    }

    return {
      inject: ['slots', 'configForms'],
      apply(ctx) {
        const form = ctx.configForms.get(SETTINGS_NAMESPACE)
        const CapabilitySettings = makeCapabilitySettings(form)
        // Bundle-level: visible immediately under the native Settings tab of
        // this plugin's page, without opening the included component first.
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: BUNDLE_NAME,
        }, CapabilitySettings))
        // Row-level drill-down keeps the native component configuration path too.
        ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config',
          key: ROW_KEY,
        }, CapabilitySettings))
      },
    }
  },
})
