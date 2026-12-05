// Generates the SQL that merges the Tallman and Smith households and removes the shells
// the owner ruled on. Read-only against the database; writes one reviewed file.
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
const full = p => `${p?.first_name || ''} ${p?.last_name || ''}`.trim()
const quote = value => `'${String(value).replace(/'/g, "''")}'`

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
const [accounts, people, students] = await Promise.all([
  readAll('accounts', 'id,name,email,phone', ['name']),
  readAll('people', 'id,first_name,last_name,email', ['id']),
  readAll('students', 'id,person_id,account_id', ['id']),
])
const personById = new Map(people.map(p => [p.id, p]))
const accountByName = new Map(accounts.map(a => [a.name, a]))
const need = name => {
  const account = accountByName.get(name)
  if (!account) throw new Error(`account not found: ${name}`)
  return account
}

// Tallmans: Meredith's account keeps the family; Grayson and Brooklyn come into it.
const tallman = { keep: need('Meredith Tallman'), drop: [need('Scott Tallman'), need('Meredith Card for Brooklyn')] }
// Smiths: Melissa's account carries the contact details and both adults; Logan joins it.
const smith = { keep: need('Melissa Smith'), drop: [need('Nathan Smith')] }
// Shells the owner ruled out: a student's name is not a family, and Drew is unrelated.
const shells = ['Grayson Tallman', 'Logan Smith', 'Griffin Williams', 'Hazel Malit', 'Andrew Dylan Johnson'].map(need)

const describe = account => `"${account.name}" <${account.email || 'no email'}>`
const idsOf = list => list.map(a => `'${a.id}'`).join(', ')

for (const household of [tallman, smith]) {
  console.log(`\nKEEP ${describe(household.keep)}  ${household.keep.id}`)
  for (const drop of household.drop) {
    const kids = students.filter(s => s.account_id === drop.id).map(s => full(personById.get(s.person_id)))
    console.log(`  DROP ${describe(drop)} ${drop.id}  students: ${kids.join(', ') || 'none'}`)
  }
}
console.log(`\nshells: ${shells.map(a => a.name).join(', ')}`)

const block = (label, household) => {
  const dropIds = idsOf(household.drop)
  return [
    `-- ${label}`,
    `--   keep ${describe(household.keep)} (${household.keep.id})`,
    ...household.drop.map(d => `--   fold in ${describe(d)} (${d.id})`),
    'do $$',
    'begin',
    `  if not exists (select 1 from public.accounts where id = '${household.keep.id}' and name = ${quote(household.keep.name)}) then`,
    `    raise exception 'the account to keep is not ${household.keep.name}';`,
    '  end if;',
    ...household.drop.map(d => `  if not exists (select 1 from public.accounts where id = '${d.id}' and name = ${quote(d.name)}) then
    raise exception 'the account to fold in is not ${d.name}';
  end if;`),
    `  if not exists (select 1 from public.account_holders where account_id = '${household.keep.id}') then
    raise exception 'the account to keep holds nobody; refusing';
  end if;`,
    `  update public.students set account_id = '${household.keep.id}' where account_id in (${dropIds});`,
    `  update public.student_accounts set account_id = '${household.keep.id}' where account_id in (${dropIds});`,
    '  -- One link per student per account, whichever row arrived first.',
    `  delete from public.student_accounts a using public.student_accounts b
    where a.account_id = b.account_id and a.student_id = b.student_id and a.ctid > b.ctid;`,
    '  -- Adults who only held the duplicate stay adults of the family; the kept account',
    '  -- already has its primary, so none of these become primary.',
    `  insert into public.account_holders (tenant_id, account_id, person_id, relationship, is_primary)
  select distinct on (h.person_id) h.tenant_id, '${household.keep.id}', h.person_id, h.relationship, false
    from public.account_holders h
    join public.people p on p.id = h.person_id
   where h.account_id in (${dropIds})
     -- A card note imported as a person ("Meredith Card for Brooklyn") is not an adult.
     and (p.first_name || ' ' || coalesce(p.last_name, '')) !~* '(card for|\\()'
     and not exists (select 1 from public.account_holders k
                      where k.account_id = '${household.keep.id}' and k.person_id = h.person_id);`,
    `  delete from public.account_holders where account_id in (${dropIds});`,
    `  delete from public.accounts where id in (${dropIds});`,
    'end $$;',
    '',
  ].join('\n')
}

const shellSql = [
  "-- Remove the shells the owner ruled out: a student's name is not a family account,",
  '-- Hazel is a student under Jill Husband, and Drew Johnson is unrelated to the Johnsons.',
  'do $$',
  'begin',
  ...shells.map(a => `  if exists (select 1 from public.students where account_id = '${a.id}') then
    raise exception '${a.name} now has a student on it; refusing';
  end if;
  if exists (select 1 from public.account_holders where account_id = '${a.id}') then
    raise exception '${a.name} now has an account holder; refusing';
  end if;`),
  `  delete from public.student_accounts where account_id in (${idsOf(shells)});`,
  `  delete from public.accounts where id in (${idsOf(shells)});`,
  'end $$;',
  '',
]

const header = [
  '-- Tallmans are one family, Smiths are one family, and five shells go.',
  '--',
  '-- Decided by the owner on December 4: Tallmans merge, Smiths merge, Griffin Williams and',
  '-- Eva Williams are students under Jenifer Wang, Hazel Malit is a student under Jill',
  '-- Husband, and Drew Johnson is not related to Elsa or Brian Johnson.',
  '--',
  '-- Each household keeps the account that carries the contact details, folds the other',
  "-- students in, and drops the duplicate's holder rows with it. Every block refuses to run",
  '-- if a name, a student or a holder has changed since this file was generated.',
  '',
  'begin;',
  '',
  block("Tallmans: Grayson and Brooklyn join Meredith's account.", tallman),
  block("Smiths: Logan joins Melissa's account.", smith),
  ...shellSql,
  'commit;',
  '',
  '-- The result, per household.',
  "select a.name,",
  "       (select array_agg(p.first_name || ' ' || p.last_name order by h.is_primary desc)",
  '          from public.account_holders h join public.people p on p.id = h.person_id',
  '         where h.account_id = a.id) as holders,',
  "       (select array_agg(p.first_name || ' ' || p.last_name)",
  '          from public.students s join public.people p on p.id = s.person_id',
  '         where s.account_id = a.id) as students',
  '  from public.accounts a',
  ` where a.id in ('${tallman.keep.id}', '${smith.keep.id}')`,
  ' order by a.name;',
  '',
].join('\n')

writeFileSync('supabase/data-fixes/20261204_tallman_smith_merge_and_shells.sql', header)
console.log('\nwrote supabase/data-fixes/20261204_tallman_smith_merge_and_shells.sql')

