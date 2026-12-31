import { build } from 'esbuild'
import { readFileSync, writeFileSync } from 'node:fs'
import { assets, prepare } from './assets.mjs'

import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const data = await assets()
const { index } = await prepare(data)
const wasm = readFileSync('../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', 'base64')
const runtime = readFileSync('../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs', 'utf8')
const output = await build({
  absWorkingDir: process.cwd(),
  entryPoints: ['worker.mjs'],
  format: 'iife',
  bundle: true,
  minify: true,
  write: false,
  define: { 'import.meta.url': '"blob:local"' },
})

// Inference stays off the browser UI thread.
function install(source) {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
  const worker = new Worker(url)
  URL.revokeObjectURL(url)
  const pending = new Map()
  let id = 0
  let failed = false
  worker.onerror = () => {
    failed = true
    for (const finish of pending.values()) finish('unavailable')
  }
  worker.onmessage = ({ data }) => pending.get(data.id)?.(data.intent)
  window.odeonIntent = (text) =>
    new Promise((resolve) => {
      if (failed) return resolve('unavailable')
      const request = ++id
      const timeout = setTimeout(() => finish('unavailable'), 25000)
      function finish(intent) {
        clearTimeout(timeout)
        pending.delete(request)
        resolve(intent)
      }
      pending.set(request, finish)
      worker.postMessage({ id: request, text })
    })
}
const notices =
  readFileSync('notices.txt', 'utf8') + readFileSync('../node_modules/@huggingface/tokenizers/LICENSE', 'utf8')
const language = (
  '/*! ' +
    notices +
    ' */\n(' +
    install.toString() +
    ')(' +
    JSON.stringify(
      'const modelAssets=' +
        JSON.stringify({ ...data, model: data.model.toString('base64'), index, wasm, runtime }) +
        ';' +
        output.outputFiles[0].text,
    ) +
    ')'
)

const app = await build({
  absWorkingDir: process.cwd(),
  entryPoints: ['offline.jsx'], bundle: true, minify: true, write: false, outfile: 'ask.js', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
})
const js = app.outputFiles.find(file => file.path.endsWith('.js')).text
const css = app.outputFiles.find(file => file.path.endsWith('.css')).text
const html = readFileSync('../index.html', 'utf8')
  .replace('MODEL_NAME', 'MiniLM on this device')
  .replace('<link rel="stylesheet" href="/ask.css">', () => '<style>' + css + '</style>')
  .replace('<script src="/ask.js"></script>', () =>
    '<script>' + (language + ';' + js).replaceAll(/<\/script/gi, '<\\/script') + '</script>')
writeFileSync('../dist/Odeon-Ask.html', html)

const adminOptions = {
  absWorkingDir: process.cwd(), bundle: true, minify: true, jsx: 'automatic',
  tsconfig: fileURLToPath(new URL('../../../tsconfig.json', import.meta.url)),
  alias: { 'next/navigation': fileURLToPath(new URL('./navigation.mjs', import.meta.url)) },
  define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  outfile: '../dist/admin.js',
}
await build({ ...adminOptions, entryPoints: ['admin.jsx'] })
const admin = await build({ ...adminOptions, entryPoints: ['offline-admin.jsx'], write: false })
const script = admin.outputFiles.find(file => file.path.endsWith('.js')).text
const styles = admin.outputFiles.find(file => file.path.endsWith('.css')).text
writeFileSync('../dist/Odeon-Admin.html', readFileSync('../admin.html', 'utf8')
  .replace('<link rel="stylesheet" href="/admin.css">', () => '<style>' + styles + '</style>')
  .replace('<script src="/admin.js"></script>', () =>
    '<script>' + (language + ';' + script).replaceAll(/<\/script/gi, '<\\/script') + '</script>'))
