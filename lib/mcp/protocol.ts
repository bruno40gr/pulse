/** Stateless Streamable HTTP MCP: no conversation state, no prompts or mutation tools. */
export type Arguments = Record<string, string | number | boolean>
type Field = { type: 'string' | 'integer' | 'boolean'; description?: string; enum?: string[]; minLength?: number; maxLength?: number; minimum?: number; maximum?: number; pattern?: string }
export type Tool = { name: string; description: string; permissions: string[]; inputSchema: { type: 'object'; properties: Record<string, Field>; required: string[]; additionalProperties: false }; annotations: { readOnlyHint: true; destructiveHint: false; openWorldHint: false; idempotentHint: true } }
const day: Field = { type: 'string', pattern: '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$', description: 'School-local date, YYYY-MM-DD' }
const id: Field = { type: 'string', pattern: '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' }
const str: Field = { type: 'string', minLength: 1, maxLength: 100 }
const page: Field = { type: 'integer', minimum: 1, maximum: 500 }
const limit: Field = { type: 'integer', minimum: 1, maximum: 50 }
const dates = { from: day, to: day }
const paging = { page, limit }
const scope = ['staff.read', 'contacts.read']
const billing = ['billing.read', 'contacts.read']
function tool(name: string, description: string, permissions: string[], properties: Record<string, Field>, required: string[] = []): Tool {
  return { name, description, permissions, inputSchema: { type: 'object', properties, required, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true } }
}
export const tools = [
  tool('school_context', 'Read the selected academy’s local date, timezone and verified calendar coverage. Use before interpreting relative dates.', ['staff.read'], {}),
  tool('list_schedule', 'Read actual dated lesson, event and duty occurrences, including cancellation status, roster and resource IDs. Distinct student counts refer to scheduled lessons, not attendance. Filter before pagination.', scope,
    { ...dates, ...paging, student_id: id, teacher_id: id, room_id: str, program: str, kind: { type:'string',enum:['lesson','event','admin','front-desk'] }, status: { type:'string',enum:['Scheduled','Cancelled'] } }, ['from','to']),
  tool('list_attendance', 'Read attendance for finished scheduled lessons. Unmarked means no verified mark, never a no-show. Counts cover the filtered range before pagination.', scope,
    { ...dates, ...paging, student_id: id, teacher_id: id, program: str }, ['from','to']),
  tool('list_staff', 'Read saved teacher qualifications and configured availability, and room/service catalogue. Availability settings are not confirmation that a booking is free; compose with schedule.', ['staff.read'], { ...paging, search: str }),
  tool('list_enrollments', 'Read persisted student enrollment records with recorded lifecycle status, student identifiers and service assignments. Includes ended records unless current_only is true; not a tuition forecast.', ['contacts.read','subscriptions.read'], { ...paging, student_id: id, program: str, current_only: {type:'boolean'}, search: str }),
  tool('billing_payments', 'Read native issued invoice balances and payment evidence using Odeon Payments report rules. Outstanding balances are as of today, not historical snapshots. Money in USD cents. Empty or unverified source is unavailable.', billing,
    { ...dates, ...paging, account_id: id, search: str, show: {type:'string',enum:['open','overdue','failed','resolved','all']} }, ['from','to']),
  tool('billing_income', 'Read native collected income, separate from tuition estimates and outstanding invoices. Money in USD cents. Group by service, instructor or method, or return transactions.', billing,
    { ...dates, ...paging, account_id: id, search: str, view: {type:'string',enum:['transactions','service','instructor','method']} }, ['from','to']),
  tool('billing_tuition', 'Read monthly-equivalent tuition and subscription movements from authoritative terms and lifecycle records; not issued invoices or cash collected. Money in USD cents.', billing,
    { ...dates, ...paging, account_id: id, search: str, instrument: str, program: str, instructor: str }, ['from','to']),
]
export type Authority = { roleKey: string; permissions: ReadonlySet<string> }
export function allowed(actor: Authority, tool: Tool) {
  return actor.roleKey === 'owner' || tool.permissions.every(permission => actor.permissions.has(permission))
}
export function validate(tool: Tool, raw: unknown): Arguments | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const args = raw as Arguments
  if (tool.inputSchema.required.some(k => !Object.hasOwn(args,k))) return null
  for (const [key, value] of Object.entries(args)) {
    const field = Object.hasOwn(tool.inputSchema.properties,key) ? tool.inputSchema.properties[key] : undefined
    if (!field) return null
    if (field.type === 'integer') {
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < (field.minimum ?? 0) || value > (field.maximum ?? 500)) return null
    } else if (field.type === 'boolean') {
      if (typeof value !== 'boolean') return null
    } else {
      if (typeof value !== 'string' || value.length < (field.minLength ?? 1) || value.length > (field.maxLength ?? 100) || (field.enum && !field.enum.includes(value)) || (field.pattern && !new RegExp(field.pattern).test(value))) return null
    }
  }
  if (typeof args.from === 'string' && typeof args.to === 'string') {
    const valid = (d: string) => { const n = Date.parse(d); return Number.isFinite(n) && new Date(n).toISOString().slice(0,10) === d }
    if (!valid(args.from) || !valid(args.to) || args.from > args.to) return null
    const days = (Date.parse(args.to) - Date.parse(args.from))/86400000
    if (days > (tool.name.startsWith('billing_') ? 366 : 30)) return null
  }
  return args
}
export const versions = ['2025-11-25','2025-06-18','2025-03-26']
export async function dispatch(raw: unknown, actor: Authority, run: (name: string, args: Arguments) => Promise<unknown>, audit: (tool: string, outcome: string) => void) {
  const error = (id: unknown, code: number, message: string) => ({ jsonrpc:'2.0', id, error:{code,message} })
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return error(null,-32600,'Invalid Request')
  const req = raw as Record<string, unknown>
  if (req.jsonrpc !== '2.0' || typeof req.method !== 'string' || (req.id !== undefined && typeof req.id !== 'string' && !(typeof req.id === 'number' && Number.isSafeInteger(req.id)))) return error(null,-32600,'Invalid Request')
  if (req.id === undefined) return null // notifications cannot execute tool calls
  const ok = (result: unknown) => ({jsonrpc:'2.0',id:req.id,result})
  const params = req.params && typeof req.params === 'object' && !Array.isArray(req.params) ? req.params as Record<string,unknown> : {}
  if (req.method === 'initialize') return ok({protocolVersion: typeof params.protocolVersion === 'string' && versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0], capabilities:{tools:{listChanged:false}}, serverInfo:{name:'odeon',version:'0.1.0'},instructions:'Use school_context for local dates. Read-only tools return records and provenance; do not infer missing attendance, billing totals or booking availability.'})
  if (req.method === 'ping') return ok({})
  if (req.method === 'tools/list') return ok({tools:tools.filter(t=>allowed(actor,t)).map(t=>({name:t.name,description:t.description,inputSchema:t.inputSchema,annotations:t.annotations,_meta:{securitySchemes:[{type:'oauth2',scopes:['odeon.read']}]}}))})
  if (req.method !== 'tools/call') return error(req.id,-32601,'Method not found')
  const t = tools.find(t=>t.name===params.name)
  if (!t || !allowed(actor,t)) { audit(t?.name ?? 'unknown','denied'); return error(req.id,-32602,'Tool unavailable or not permitted') }
  const args = validate(t,params.arguments ?? {})
  if (!args) { audit(t.name,'invalid'); return error(req.id,-32602,'Invalid tool arguments') }
  try {
    const result = await run(t.name,args)
    const serialized = JSON.stringify(result)
    if (!serialized || Buffer.byteLength(serialized)>160_000) throw Error('Response limit')
    audit(t.name,'success')
    return ok({content:[{type:'text',text:serialized}],structuredContent:result})
  } catch {
    audit(t.name,'unavailable')
    return ok({isError:true,content:[{type:'text',text:'The requested source could not be verified. No result or zero total can be inferred.'}]})
  }
}
