/* Synthetic route execution: no .env loading, network, database, or provider access. */
/* eslint-disable @typescript-eslint/no-require-imports -- Node's built-in test runner executes these CommonJS fixtures directly. */
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { webcrypto } = require('node:crypto')

const root = path.resolve(__dirname, '../..')
const HEAD = '00000000-0000-0000-0000-000000000001'
const DEMO = '00000000-0000-0000-0000-000000000002'

class SyntheticResponse extends Response {
  cookies = {
    getAll: () => [...this.cookieValues.values()],
    set: (name, value, options = {}) => {
      const item = typeof name === 'string' ? { name, value, ...options } : name
      this.cookieValues.set(item.name, item)
      this.headers.append('set-cookie', item.name+'='+item.value+(item.path ? '; Path='+item.path : '')+
        (item.httpOnly ? '; HttpOnly' : '')+(item.maxAge === 0 ? '; Max-Age=0' : ''))
    },
  }
  cookieValues = new Map()
  static next() { return new SyntheticResponse(null, { status: 200, headers: { 'x-synthetic-next': 'true' } }) }
  static redirect(url) { return new SyntheticResponse(null, { status: 307, headers: { location: String(url) } }) }
  static json(body, options) {
    return new SyntheticResponse(JSON.stringify(body), {
      ...options, headers: { 'content-type': 'application/json', ...options?.headers },
    })
  }
}

function createHarness() {
  const cache = new Map()
  let scenario = {}
  let queries = []
  function client(database) {
    return {
      async rpc(name, payload) {
        queries.push({ database, table: name, operation: 'rpc', filters: [], payload })
        const override = scenario.rpcResult?.({ database, name, payload })
        if (override) return override
        return { data: scenario.rpcResults?.[name] ?? null, error: scenario.rpcErrors?.[name] || null }
      },
      from(table) {
        const filters = []
        let operation = 'select'
        let payload
        let single = false
        let limit
        let builder
        const result = () => {
          queries.push({ database, table, operation, filters: [...filters], payload })
          const override = scenario.queryResult?.({ database, table, operation, filters: [...filters], payload })
          if (override) return override
          const error = scenario.errors?.[table] || null
          let data = structuredClone(scenario.fixtures?.[table] || [])
          if (operation === 'insert' || operation === 'upsert') {
            data = (Array.isArray(payload) ? payload : [payload]).map((row, i) => ({ id: `synthetic-${table}-${i}`, ...row }))
          } else {
            for (const [method, key, value, operand] of filters) {
              if (method === 'eq') data = data.filter(row => row[key] === value)
              if (scenario.enforceRangeFilters && method === 'gt') data = data.filter(row => row[key] != null && row[key] > value)
              if (scenario.enforceRangeFilters && method === 'lte') data = data.filter(row => row[key] != null && row[key] <= value)
              if (scenario.enforceOverlapFilters && method === 'overlaps') data = data.filter(row => row[key]?.some(item => value.includes(item)))
              if (method === 'in') data = data.filter(row => value.includes(row[key]))
              if (method === 'neq') data = data.filter(row => row[key] !== value)
              if (method === 'is') data = data.filter(row => (row[key] ?? null) === value)
              if (method === 'not' && value === 'in') {
                const excluded = String(operand || '').replace(/^\(|\)$/g, '').split(',')
                data = data.filter(row => !excluded.includes(row[key]))
              }
            }
          }
          if (limit !== undefined) data = data.slice(0, limit)
          if (table === 'membership_login_links' && filters.some(([method, columns]) => method === 'select' && columns.includes('tenant_memberships('))) {
            if (scenario.errors?.tenant_memberships) return { data: null, error: scenario.errors.tenant_memberships }
            data = data.map(link => ({ ...link, tenant_memberships: (scenario.fixtures?.tenant_memberships || []).find(member => member.id === link.membership_id) || null }))
          }
          // Emulate the FK-backed role -> mappings -> permission-key projection.
          // Keep failure injection effective for each table embedded in the query.
          if (table === 'roles' && filters.some(([method, columns]) => method === 'select' && columns.includes('role_permissions('))) {
            const joinError = scenario.errors?.role_permissions || scenario.errors?.permissions
            if (joinError) return { data: null, error: joinError }
            data = data.map(role => ({ ...role, role_permissions: (scenario.fixtures?.role_permissions || [])
              .filter(mapping => mapping.role_id === role.id)
              .map(mapping => ({ ...mapping, permissions: (scenario.fixtures?.permissions || []).find(permission => permission.id === mapping.permission_id) || null })) }))
          }
          if (single) data = data[0] || null
          return { data: error ? null : data, error, count: Array.isArray(data) ? data.length : 0 }
        }
        builder = new Proxy({}, {
          get(_, method) {
            if (method === 'then') return (resolve, reject) => Promise.resolve(result()).then(resolve, reject)
            return (...args) => {
              if (['insert', 'upsert', 'update', 'delete'].includes(method)) {
                operation = method
                payload = args[0]
              }
              if (method === 'single' || method === 'maybeSingle') single = true
              if (method === 'limit') limit = args[0]
              filters.push([method, ...args])
              return builder
            }
          },
        })
        return builder
      },
      auth: {
        getUser: async () => {
          await scenario.beforeGetUser?.()
          return { data: { user: scenario.authUser || null }, error: null }
        },
        // The middleware verifies the session locally, so the fake client must answer the same way.
        getClaims: async () => {
          await scenario.beforeGetUser?.()
          const user = scenario.authUser
          return { data: user ? { claims: { sub: user.id, ...(scenario.authClaims || {}) } } : null, error: null }
        },
      },
    }
  }
  const primary = client('primary')
  const crm = client('crm')
  function load(file) {
    file = path.resolve(file)
    if (cache.has(file)) return cache.get(file).exports
    if (file.endsWith('.json')) return JSON.parse(fs.readFileSync(file, 'utf8'))
    const loadedModule = { exports: {} }
    cache.set(file, loadedModule)
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText
    const localRequire = id => {
      if (id === 'node:crypto' || id === 'node:buffer') return require(id)
      if (id === 'node:net') return { BlockList: require('node:net').BlockList }
      if (id === 'node:dns/promises') return { Resolver: class { resolve4() { throw new Error('Network is unavailable in synthetic tests') } } }
      if (id === 'node:https') return { get() { throw new Error('Network is unavailable in synthetic tests') } }
      if (id === 'node:path') return require('node:path')
      if (id === 'node:fs/promises') return { readFile: async file => {
        const content = scenario.syntheticFiles?.[path.basename(file)]
        if (typeof content !== 'string') throw new Error('Synthetic file unavailable')
        return content
      } }
      if (id === 'next/server') return { NextResponse: SyntheticResponse }
      if (id === '@/lib/supabase/admin') return { supabaseAdmin: primary }
      if (id === '@/lib/supabase/crm-admin') return { crmSupabaseAdmin: crm }
      if (id === '@supabase/ssr') return { createServerClient: (...args) => scenario.serverClient?.(...args) ?? primary }
      if (id === '@/lib/demo-environment') return load(path.join(root, 'lib/demo-environment.ts'))
      if (id === '@/lib/access') return {
        ...load(path.join(root, 'lib/access.ts')),
        getRequestActor: async () => scenario.actor || null,
      }
      if (id === '@anthropic-ai/sdk') return class {
        constructor() {
          this.messages = { create: async payload => {
            if (!scenario.allowSyntheticAI) throw new Error('AI calls blocked in synthetic tests')
            scenario.captureAIRequest?.(payload)
            // A queue lets a test show what the route does when the model answers twice.
            const queued = Array.isArray(scenario.syntheticAITexts) && scenario.syntheticAITexts.length > 1
              ? scenario.syntheticAITexts.shift() : undefined
            return { content: [{ type: 'text', text: queued || scenario.syntheticAIText || '{"insights":[],"body":"Synthetic copy"}' }] }
          } }
        }
      }
      // The installed parser is pure local code; no environment loading or IO.
      if (id === 'papaparse') return require('papaparse')
      // Local image resizing for the vision request: CPU only, no network or IO.
      if (id === 'sharp') return require('sharp')
      if (id === 'twilio') {
        const provider = () => ({ calls: { create: async payload => {
          if (!scenario.allowSyntheticCalls) throw new Error('Provider calls blocked in synthetic tests')
          queries.push({ database: 'provider', table: 'calls', operation: 'create', filters: [], payload })
          return { sid: `CA${'2'.repeat(32)}`, status: 'queued' }
        } } })
        provider.validateRequest = require('twilio').validateRequest
        return provider
      }
      if (id.startsWith('@/') || id.startsWith('.')) {
        const candidate = id.startsWith('@/') ? path.join(root, id.slice(2)) : path.resolve(path.dirname(file), id)
        for (const suffix of ['', '.ts', '.tsx', '/index.ts']) {
          if (fs.existsSync(candidate + suffix) && fs.statSync(candidate + suffix).isFile()) return load(candidate + suffix)
        }
      }
      throw new Error(`Blocked dependency: ${id}`)
    }
    const blockedFetch = (...args) => {
      if (scenario.syntheticFetch) return scenario.syntheticFetch(...args)
      throw new Error('Network blocked in synthetic tests')
    }
    const context = vm.createContext({
      require: localRequire, module: loadedModule, exports: loadedModule.exports,
      process: { env: { PULSE_SESSION_SECRET: 'synthetic-only-key', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'synthetic-only', ANTHROPIC_API_KEY: 'synthetic-only', ...scenario.env } },
      console: { log() {}, info() {}, warn() {}, error() {} }, fetch: blockedFetch,
      Request, Response, Headers, URL, URLSearchParams, TextEncoder, TextDecoder, Buffer, FormData, Blob, AbortSignal, crypto: webcrypto,
      btoa, atob, setTimeout, clearTimeout,
    })
    new vm.Script(code, { filename: file }).runInContext(context)
    return loadedModule.exports
  }
  return {
    load: file => load(path.join(root, file)),
    setScenario(input) { scenario = input; queries = [] },
    getQueries: () => queries,
    getWrites: () => queries.filter(query => query.operation !== 'select'),
  }
}

module.exports = { createHarness, HEAD, DEMO }
