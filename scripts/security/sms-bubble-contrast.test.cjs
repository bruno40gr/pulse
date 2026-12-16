/* eslint-disable @typescript-eslint/no-require-imports -- Offline shared SMS rendering contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { createHarness } = require('./synthetic-harness.cjs')

for (const file of ['components/inbox/PrototypeSmsConversation.tsx', 'components/academy/inbox/PrototypeSmsConversation.tsx']) {
  test(`${file}: incoming messages have gray fill and outgoing messages keep their blue fill`, () => {
    const tokens = createHarness().load('lib/tokens.ts')
    const exports = {}
    const code = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText
    vm.runInNewContext(code, { exports, require(id) {
      if (id === 'react') return { useEffect() {}, useRef: () => ({ current: null }), useState: value => [value, () => {}], useContext: () => null }
      if (id === 'react/jsx-runtime') return require(id)
      if (id.endsWith('/tokens')) return tokens
      if (id.endsWith('/useMediaQuery')) return { useMediaQuery: () => false }
      return new Proxy({}, { get: (_, key) => key })
    } })
    for (const mobile of [false, true]) {
      const tree = exports.default({ thread: { id: 'synthetic', name: 'Test Person', messages: [
        { id: 'in', direction: 'inbound', body: 'Incoming message', time: '10:00' },
        { id: 'out', direction: 'outbound', body: 'Outgoing message', time: '10:01' },
      ] }, mobile, live: true, draft: '', onChange() {}, onSend() {} })
      const bubbles = []
      const walk = node => {
        if (!node || typeof node !== 'object') return
        if (Array.isArray(node)) { node.forEach(walk); return }
        if (node.props?.style?.whiteSpace === 'pre-wrap') bubbles.push(node)
        walk(node.props?.children)
      }
      walk(tree)
      assert.equal(bubbles.length, 2)
      assert.equal(bubbles[0].props.style.background, tokens.colors.backgroundSecondary)
      assert.notEqual(bubbles[0].props.style.background, tokens.colors.surface)
      assert.equal(bubbles[0].props.style.color, tokens.colors.text)
      assert.equal(bubbles[1].props.style.background, '#007AFF')
      assert.equal(bubbles[1].props.style.color, 'white')
    }
  })
}