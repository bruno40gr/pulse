import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { ask } from './pilot.mjs'
import { gateway } from './model.mjs'

const origin = 'http://127.0.0.1:3251'
const hosted = process.argv.includes('--gateway')
if (hosted && !process.env.AI_GATEWAY_API_KEY) throw Error('Set AI_GATEWAY_API_KEY before starting hosted mode.')
const generate = gateway
let busy = false
let remaining = 20
const files = new Map([
  ['/', ['text/html', readFileSync(new URL('./index.html', import.meta.url), 'utf8')
    .replace('MODEL_NAME', 'GPT-4.1 mini via Vercel AI Gateway')]],
  ['/ask.css', ['text/css', readFileSync(new URL('./dist/ask.css', import.meta.url))]],
  ['/ask.js', ['text/javascript', readFileSync(new URL('./dist/ask.js', import.meta.url))]],
])
createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
  if (req.headers.host !== new URL(origin).host) return res.writeHead(403).end()
  if (!hosted) {
    if (req.method !== 'GET' || req.url !== '/') return res.writeHead(404).end()
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; connect-src blob:; frame-ancestors 'none'")
    return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(readFileSync(new URL('./dist/Odeon-Ask.html', import.meta.url)))
  }
  if (req.method === 'GET' && files.has(req.url)) {
    const [type, body] = files.get(req.url)
    return res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(body)
  }
  if (req.method !== 'POST' || req.url !== '/api/reporting/ask') return res.writeHead(404).end()
  if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json')
    return res.writeHead(403).end()
  const reply = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
  if (busy) return reply(429, { error: 'Wait for the current question to finish.' })
  if (hosted && remaining <= 0) return reply(429, { error: 'This trial reached its 20-call limit.' })
  busy = true
  const controller = new AbortController()
  res.once('close', () => controller.abort())
  try {
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      body += chunk
      if (body.length > 2400) return reply(413, { error: 'Shorten the question.' })
    }
    const input = JSON.parse(body)
    if (!input || typeof input.question !== 'string') return reply(400, { error: 'Enter a question.' })
    const result = await ask(input, (...args) => {
      if (hosted) remaining--
      return generate(...args)
    }, AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]))
    reply(200, result)
  } catch {
    reply(400, { error: 'Check the question and try again.' })
  } finally {
    busy = false
  }
}).listen(3251, '127.0.0.1', () => console.log(origin))
