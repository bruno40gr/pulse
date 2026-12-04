// Generates the cleanup SQL for the adult shells that duplicate a real family account.
// Read-only against the database; writes one reviewed file.
import { createClient } from '@supabase/supabase-js'
import { readFileSync, writeFileSync } from 'node:fs'

const env = {}
for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
  if (m) env[m[1]] = m[2].replace(/^"|"$/g, '')
}
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } })
const TENANT = env.CRM_TENANT_ID || '00000000-0000-0000-0000-000000000001'
async function readAll(table, columns, order) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    let q = db.from(table).select(columns).eq('tenant_id', TENANT)
    for (const c of order) q = q.order(c, { ascending: true })
    const { data, error } = await q.range(from, from + 999)
    if (error) throw new Error(`${table}: ${error.message}`)
    rows.push(...data)
    if (data.length < 1000) return rows
  }
}
const full = p => `${p?.first_name || ''} ${p?.last_name || ''}`.trim()
const nameKey = v => (typeof v === 'string' ? v : '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const [accounts, people, students, holders, instructors] = await Promise.all([
  readAll('accounts', 'id,name,email', ['name']),
  readAll('people', 'id,first_name,last_name,email', ['id']),
  readAll('students', 'id,person_id,account_id', ['id']),
  readAll('account_holders', 'account_id,person_id', ['account_id']),
  readAll('instructors', 'id,person_id', ['id']),
])
const personById = new Map(people.map(p => [p.id, p]))
const peopleByName = new Map()
const peopleByEmail = new Map()
for (const p of people) {
  const k = nameKey(full(p))
  if (k) peopleByName.set(k, [...(peopleByName.get(k) || []), p])
  if (p.email) peopleByEmail.set(p.email.toLowerCase(), [...(peopleByEmail.get(p.email.toLowerCase()) || []), p])
}
const staff = new Set(instructors.map(i => i.person_id))
const withStudents = new Set(students.map(s => s.account_id).filter(Boolean))
const held = new Set(holders.map(h => h.account_id))
const holdersOfPerson = new Map()
for (const h of holders) holdersOfPerson.set(h.person_id, [...(holdersOfPerson.get(h.person_id) || []), h.account_id])

// Held out for the owner: two households share each surname, so which account survives is
// a decision. The staff shell is held out for the same reason. Neither appears in the file.
const HOLD = new Set(['Grayson Tallman', 'Logan Smith', 'Griffin Williams', 'Hazel Malit', 'Andrew Dylan Johnson'])

const targets = []
for (const account of accounts) {
  if (held.has(account.id) || withStudents.has(account.id)) continue
  if (HOLD.has(account.name)) continue
  const email = (account.email || '').toLowerCase()
  const matches = [...new Set([...(peopleByName.get(nameKey(account.name)) || []), ...(email ? peopleByEmail.get(email) || [] : [])].map(p => p.id))]
    .map(id => personById.get(id)).filter(Boolean)
  if (matches.some(p => staff.has(p.id))) continue
  const alreadyHolds = matches.flatMap(p => holdersOfPerson.get(p.id) || []).map(id => accounts.find(a => a.id === id)?.name).filter(Boolean)
  targets.push({ account, alreadyHolds })

const ids = targets.map(t => t.account.id)
const sqlIds = ids.map(id => `'${id}'`).join(',\n    ')
const header = [
  '-- Delete the leftover shells that duplicate a real family account.',
  '--',
  '-- Each of these accounts has no students of its own and no account holders. They are',
  '-- what the roster import made from an account-holder column when the family already',
  '-- existed: the adult is a contact, or is already an account holder of the real family',
  '-- account, and the child is enrolled on that account instead. Several still carry a',
  '-- stale student_accounts row pointing a child at the shell — the same duplication seen',
  "-- from the child's side, which also makes a child appear under the wrong account. Those",
  '-- rows go with the shell.',
  '--',
  `-- ${targets.length} accounts. Held out for a decision, not touched here: Grayson Tallman,`,
  '-- Logan Smith, Griffin Williams, Hazel Malit (two households share each surname) and',
  '-- Andrew Dylan Johnson (staff — Drew Johnson; a shell, but a staff record).',
  '',
  'begin;',
  '',
  'do $$',
  'declare',
  '  v_ids constant uuid[] := array[',
  `    ${sqlIds}`,
  '  ];',
  '  v_account uuid;',
  'begin',
  '  -- Nothing is deleted unless every shell still holds nothing.',
  '  foreach v_account in array v_ids loop',
  '    if exists (select 1 from public.students where account_id = v_account) then',
  "      raise exception 'account % has a student on it; refusing', v_account;",
  '    end if;',
  '    if exists (select 1 from public.account_holders where account_id = v_account) then',
  "      raise exception 'account % has an account holder; refusing', v_account;",
  '    end if;',
  '  end loop;',
  '',
  '  delete from public.student_accounts where account_id = any(v_ids);',
  '  delete from public.accounts where id = any(v_ids);',
  'end $$;',
  '',
  'commit;',
  '',
  '-- What is left across the tenant: accounts with nobody on them, and how many of those',
  '-- still have students (the families that genuinely need an adult).',
  'select count(*) filter (where not exists (select 1 from public.account_holders h where h.account_id = a.id)) as accounts_without_a_holder,',
  '       count(*) filter (where not exists (select 1 from public.account_holders h where h.account_id = a.id)',
  '                          and exists (select 1 from public.students s where s.account_id = a.id)) as of_those_with_students',
  '  from public.accounts a',
  " where a.tenant_id = '00000000-0000-0000-0000-000000000001';",
  '',
].join('\n')

writeFileSync('supabase/data-fixes/20261204_empty_account_shells.sql', header)
console.log(`wrote ${targets.length} accounts to supabase/data-fixes/20261204_empty_account_shells.sql\n`)
for (const t of targets) {
  console.log(`  ${(t.account.name || '(no name)').padEnd(26)} ${t.alreadyHolds.length ? `already a holder on "${t.alreadyHolds[0]}"` : 'shell only'}`)
}

}
