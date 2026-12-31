// Shared fictional lesson rules for the MCP tools and local Agent workspace.
const minute=60000
const stamp=s=>Date.parse(s+':00Z')
const human=ms=>new Date(ms).toISOString().slice(0,16)
const end=l=>stamp(l.start)+l.minutes*minute
const clashes=(a,b)=>stamp(a.start)<end(b)&&stamp(b.start)<end(a)
export const denied={outcome:'unavailable',message:'Request unavailable. Check access or contact the school.'}
export function seed(now){
  const base={school:'studio',account:'example',subject:'Piano',teacher:'Alex',room:'Blue',site:'Main',minutes:30,revision:1}
  return {origin:now,grants:{staff:true},policy:{hours:24,feeCents:0,creditsUsed:0,revision:1},
    lessons:[
      {...base,id:'sarah-piano',student:'Sarah',start:'2027-01-14T16:00'},
      {...base,id:'leo-piano',student:'Leo',start:'2027-01-13T10:00'},
      {...base,id:'other',account:'other',student:'Robin',start:'2027-01-15T16:00'}],
    breaks:[{teacher:'Alex',start:'2027-01-15T17:30',minutes:30}],
    requests:[],events:[]}
}
const visible=({student,subject,teacher,site,room,minutes,start})=>({student,subject,teacher,site,room,minutes,start})
export function teacherBooked(s,l,start) {
  return s.lessons.some(b=>b.school===l.school && b.id!==l.id && b.teacher===l.teacher && clashes({...l,start},b))
}
export function preview(s,l,start,clock){
  const target={...l,start}
  const day=start.slice(0,10)
  const at=stamp(start)
  if(!Number.isFinite(at)||human(at)!==start||day<'2027-01-12'||day>'2027-01-15'||
     at<=clock||stamp(l.start)<=clock||start===l.start||start.slice(11)<'09:00'||end(target)>stamp(day+'T19:00')||
     s.breaks.some(b=>b.teacher===l.teacher&&clashes(target,b))||
     s.lessons.some(b=>b.school===l.school&&b.id!==l.id&&clashes(target,b)&&
       (b.teacher===l.teacher||(b.room===l.room&&b.site===l.site)||(b.account===l.account&&b.student===l.student)))) return null
  const policy=s.policy
  if(!Number.isSafeInteger(policy.hours)||policy.hours<0||policy.feeCents!==0||policy.creditsUsed!==0) return null
  const review=stamp(l.start)-clock<policy.hours*60*minute
  return {original:visible(l),proposed:visible(target),revision:l.revision,policy:{...policy},currency:'USD',
    noticeDeadline:human(stamp(l.start)-policy.hours*60*minute),action:review?'Submit for review':'Confirm change',
    consequence:review?'Short notice. Staff approval required. The original lesson stays booked until approval.':
      'Confirmation moves this lesson only. The weekly schedule stays unchanged.',
    tuitionChangeCents:0,held:false}
}

// Staff actions belong to the local workspace. No parent credentials or queue.
export function run(s, role, input, now) {
  if (role !== 'staff' || s.grants.staff !== true) return denied
  const clock = stamp('2027-01-12T12:00') + now - s.origin
  const lesson = id => s.lessons.find(l => l.id === id && l.school === 'studio' && l.account === 'example')
  function record(request, status) {
    request.status = status
    s.events.push({ reference: request.reference, status, actor: role, at: now })
    return { outcome: status, reference: request.reference, review: request.review, current: lesson(request.lesson) }
  }
  if (input.tool === 'preview_move') {
    const current = lesson(input.lesson)
    if (!current || input.scope !== 'once') return denied
    const review = preview(s, current, input.start, clock)
    if (!review) return denied
    for (const old of s.requests) {
      if (old.lesson === current.id && old.status === 'preview') record(old, 'withdrawn')
    }
    const request = { reference: crypto.randomUUID(), lesson: current.id, requester: role, review, expires: now + 15 * minute }
    s.requests.push(request)
    return record(request, 'preview')
  }
  const request = s.requests.find(r => r.reference === input.reference && r.requester === role)
  if (!request || request.status !== 'preview') return denied
  if (input.tool === 'withdraw_move') return record(request, 'withdrawn')
  if (input.tool !== 'confirm_move' || input.decision !== request.review.action) return denied
  if (now >= request.expires) return record(request, 'expired')
  const current = lesson(request.lesson)
  if (!current || JSON.stringify(preview(s, current, request.review.proposed.start, clock)) !== JSON.stringify(request.review))
    return record(request, 'stale')
  if (request.review.action === 'Submit for review') return record(request, 'pending')
  current.start = request.review.proposed.start
  current.revision++
  return record(request, 'approved')
}
