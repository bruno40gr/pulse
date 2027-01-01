'use client'

import { useEffect, useRef, useState } from 'react'
import { Bell, Link2, MessageCircle, X, Play } from 'lucide-react'
import { Avatar, Button, DenseSectionPanel, EmptyState, Input, Textarea } from '@/components/academy/ui'
import { NoteLinkPreview } from '@/components/ui/NoteLinkPreview'
import { formatNoteTimestamp } from '@/lib/presentation-date'
import type { FamilyPreviewData, PreviewAccount } from '@/lib/academy/academy-family-preview'
import { previewStudentName, type PreviewNote } from '@/lib/academy/academy-student-preview'
import { validatedNoteAttachments, youtubeVideoId, type NoteAttachment } from '@/lib/note-links'
import { colors, interaction, radius, spacing, typography } from '@/lib/tokens'
import { isUnreadParentNote, parentNoteEntries, parentNoteThreads, unreadParentNoteCount, type ParentNoteEntry } from '@/lib/academy/parent-note-feed'
import { PortalHeading, StudentSelector } from './ParentPortalSections'

type Save = (studentId: string, text: string, id?: string, links?: NoteAttachment[], replyTo?: string) => boolean | Promise<boolean>
type Props = { selected: string; onSelect: (id: string) => void; operational?: boolean; readOnly?: boolean; data: FamilyPreviewData; account: PreviewAccount; notes: Record<string, PreviewNote[]>; drafts: Record<string, string>; onDraft: (key: string, text: string) => void; onSave: Save; onRead?: (studentId: string, noteId: string) => Promise<boolean> }
const stack = { display: 'flex', flexDirection: 'column', gap: spacing.md, minWidth: 0 } as const
const row = { display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' } as const
const body = { ...typography.body, margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } as const
const meta = { ...typography.helper, color: colors.textSecondary } as const

function Attachment({ link }: { link: NoteAttachment }) {
  const [opened, setOpened] = useState(false)
  const safe = validatedNoteAttachments([link])?.[0]
  if (!safe) return null
  const media = new URL(safe.url)
  const youtube = safe.kind === 'youtube' && ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'].includes(media.hostname) ? youtubeVideoId(safe.url) : null
  const image = /\.(png|jpe?g|gif|webp|avif)$/i.test(media.pathname)
  const video = /\.(mp4|webm|mov)$/i.test(media.pathname)
  const audio = /\.(mp3|wav|m4a|ogg)$/i.test(media.pathname)
  const playable = media.protocol === 'https:' && (youtube || image || video || audio)
  return <div style={stack}>
    <NoteLinkPreview link={{ ...safe, title: link.title }} />
    {playable && !opened && <div><Button type="button" variant="secondary" size="sm" onClick={() => setOpened(true)}><Play size={14} aria-hidden="true" />{image ? 'View image' : 'Play here'}</Button></div>}
    {playable && opened && (youtube
      ? <iframe title="YouTube video" src={'https://www.youtube-nocookie.com/embed/' + youtube} referrerPolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen style={{ width: '100%', aspectRatio: '16 / 9', border: 0, borderRadius: radius.md }} />
      : image ? <img src={safe.url} alt={link.title || 'Attached image'} referrerPolicy="no-referrer" style={{ maxWidth: '100%', maxHeight: '60vh', objectFit: 'contain', borderRadius: radius.md }} />
      : video ? <video src={safe.url} controls preload="none" style={{ width: '100%', maxHeight: '60vh' }} />
      : <audio src={safe.url} controls preload="none" style={{ width: '100%' }} />)}
  </div>
}

function Composer({ text, onChange, onCancel, onSubmit, editing = false, reply = false, maxLength = 5000 }: { text: string; onChange: (text: string) => void; onCancel: () => void; onSubmit: (text: string, links: NoteAttachment[]) => Promise<boolean>; editing?: boolean; reply?: boolean; maxLength?: number }) {
  const [links, setLinks] = useState<NoteAttachment[]>([])
  const [link, setLink] = useState('')
  const [adding, setAdding] = useState(false)
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState('')
  async function submit() {
    if (!text.trim() || pending.current || adding) return
    pending.current = true; setSaving(true); setError('')
    try {
      if (await onSubmit(text.trim(), links)) onChange('')
      else setError('Unable to save. Your draft is retained.')
    } catch { setError('Unable to save. Your draft is retained.') }
    finally { pending.current = false; setSaving(false) }
  }
  function attach() {
    const validated = validatedNoteAttachments([{ url: link }])
    if (!validated?.length || links.length >= 8) { setError('Enter a valid web link (up to 8 attachments).'); return }
    const next = validated[0]
    setLinks(current => current.some(item => item.url === next.url) ? current : [...current, next])
    setAdding(false); setLink(''); setError('')
  }
  return <div style={stack}>
    <Textarea aria-label={editing ? 'Edit note' : reply ? 'Write a reply' : 'Write a note'} placeholder={reply ? 'Write a reply…' : 'Write a note…'} value={text} onChange={event => onChange(event.target.value)} rows={3} maxLength={maxLength} disabled={saving} />
    {links.map(item => <div key={item.url} style={row}><div style={{ flex: 1, minWidth: 0 }}><NoteLinkPreview link={item} /></div><Button variant="ghost" size="sm" aria-label="Remove attachment" onClick={() => setLinks(current => current.filter(value => value.url !== item.url))} disabled={saving}><X size={16} /></Button></div>)}
    {adding && <div style={row}><div style={{ flex: 1, minWidth: 0 }}><Input aria-label="Link URL" placeholder="Paste a link" value={link} onChange={event => setLink(event.target.value)} /></div><Button size="sm" variant="secondary" onClick={attach}>Add link</Button><Button size="sm" variant="ghost" onClick={() => { setAdding(false); setLink('') }}>Cancel</Button></div>}
    {error && <p role="alert" style={{ ...meta, color: colors.error, margin: 0 }}>{error}</p>}
    <div style={{ ...row, justifyContent: 'space-between' }}>
      {!editing && !adding && links.length < 8 && <Button type="button" variant="ghost" size="sm" onClick={() => setAdding(true)} disabled={saving}><Link2 size={15} aria-hidden="true" />Attach link</Button>}
      <div style={{ ...row, marginLeft: 'auto' }}>
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={saving}>Cancel</Button>
        <Button size="sm" disabled={saving || adding || !text.trim()} onClick={() => void submit()}>{saving ? 'Saving…' : editing ? 'Save changes' : reply ? 'Send reply' : 'Save note'}</Button>
      </div>
    </div>
  </div>
}

function NoteContent({ entry, holderId, onRead, readOnly, onSave, drafts, onDraft, reply = false }: Pick<Props, 'onRead' | 'onSave' | 'drafts' | 'onDraft' | 'readOnly'> & { entry: ParentNoteEntry; holderId: string; reply?: boolean }) {
  const { note, student } = entry
  const [editing, setEditing] = useState(false)
  const [marking, setMarking] = useState(false)
  const [error, setError] = useState('')
  const unread = Boolean(onRead) && isUnreadParentNote(entry, holderId)
  const editKey = entry.key + ':edit'
  const attachments = validatedNoteAttachments(note.links) || []
  const name = (note.actor_name || 'Staff').trim().split(/\s+/)
  return <div style={stack} data-parent-note={note.id} tabIndex={-1}>
    <div style={{ ...row, justifyContent: 'space-between' }}>
      <div style={{ ...row, flexWrap: 'nowrap', minWidth: 0 }}>
        <Avatar firstName={name[0] || 'Staff'} lastName={name.slice(1).join(' ')} size={reply ? 28 : 40} />
        <div style={{ minWidth: 0 }}>
          <strong style={{ ...typography.body, fontWeight: typography.weightSemibold, overflowWrap: 'anywhere' }}>{note.actor_id === holderId ? 'You' : note.actor_name || 'Staff'}</strong>
          <div style={meta}>{[!reply && previewStudentName(student), !reply && note.program, formatNoteTimestamp(note.timestamp)].filter(Boolean).join(' · ')}</div>
        </div>
      </div>
      <div style={row}>
        {unread && <span style={{ ...meta, color: interaction.selectedText, background: interaction.selectedSurface, padding: spacing.xs, borderRadius: radius.sm }}>New</span>}
        {unread && onRead && <Button variant="ghost" size="sm" disabled={marking} onClick={async () => { setMarking(true); try { setError(await onRead(student.id, note.id) ? '' : 'Unable to mark as read. Try again.') } finally { setMarking(false) } }}>Mark as read</Button>}
        {!readOnly && note.actor_id === holderId && note.id && !editing && <Button variant="ghost" size="sm" onClick={() => { onDraft(editKey, note.text); setEditing(true) }}>Edit</Button>}
      </div>
    </div>
    {editing ? <Composer editing text={drafts[editKey] ?? note.text} onChange={value => onDraft(editKey, value)} onCancel={() => setEditing(false)} onSubmit={async text => { const saved = await onSave(student.id, text, note.id); if (saved) setEditing(false); return saved }} /> : <p style={body}>{note.text}</p>}
    {attachments.length ? <div style={stack}>{attachments.map((link, index) => <Attachment key={link.url + index} link={link} />)}</div> : null}
    {error && <p role="alert" style={{ ...meta, color: colors.error }}>{error}</p>}
  </div>
}

export function ParentNotes({ selected, onSelect, operational, readOnly, data, account, notes, drafts, onDraft, onSave, onRead }: Props) {
  const [newNote, setNewNote] = useState(false)
  const [newStudent, setNewStudent] = useState('')
  const [openReply, setOpenReply] = useState<string | null>(null)
  const feed = useRef<HTMLDivElement>(null)
  const students = data.students.map(student => ({ id: student.id, name: previewStudentName(student) }))
  const entries = parentNoteEntries(data.students, notes, Boolean(operational))
  const threads = parentNoteThreads(entries.filter(entry => !selected || entry.student.id === selected))
  const unread = onRead ? unreadParentNoteCount(entries, account.holderId) : 0
  useEffect(() => {
    const query = new URLSearchParams(window.location.search).get('note')
    if (!query) return
    const target = Array.from(feed.current?.querySelectorAll<HTMLElement>('[data-parent-note]') || []).find(node => node.dataset.parentNote === query)
    if (target) { target.scrollIntoView({ block: 'center' }); target.focus({ preventScroll: true }) }
  }, [selected])
  const studentId = students.some(student => student.id === newStudent) ? newStudent : students.length === 1 ? students[0].id : ''
  return <>
    <PortalHeading title="Notes" right={<div style={row}>
      {unread > 0 && <span style={{ ...row, ...meta, color: interaction.selectedText }}><Bell size={16} aria-hidden="true" />{unread} new</span>}
      {!readOnly && students.length > 0 && !newNote && <Button onClick={() => { setNewStudent(selected); setNewNote(true) }}>Add note</Button>}
    </div>}>
      {students.length > 1 && <StudentSelector students={students} selected={selected} onSelect={onSelect} />}
    </PortalHeading>
    <div ref={feed} style={{ ...stack, width: '100%', maxWidth: '48rem', alignSelf: 'center' }}>
      {newNote && !readOnly && <DenseSectionPanel title="New note" contentStyle={stack}>
        <StudentSelector all={false} students={[{ id: '', name: 'Choose student' }, ...students]} selected={studentId} onSelect={setNewStudent} />
        {studentId && <Composer key={studentId} text={drafts[studentId] || ''} onChange={text => onDraft(studentId, text)} onCancel={() => setNewNote(false)} onSubmit={async (text, links) => { const ok = await onSave(studentId, text, undefined, links); if (ok) setNewNote(false); return ok }} />}
        {!studentId && <Button variant="ghost" size="sm" onClick={() => setNewNote(false)}>Cancel</Button>}
      </DenseSectionPanel>}
      {!threads.length && <EmptyState icon={<MessageCircle />} title="No shared notes yet" />}
      {threads.map(thread => {
        const replyKey = thread.key + ':reply'
        return <DenseSectionPanel key={thread.key} contentStyle={stack}>
          <NoteContent entry={thread} holderId={account.holderId} {...{ readOnly, onRead, onSave, drafts, onDraft }} />
          {thread.replies.length > 0 && <div style={{ ...stack, borderTop: '1px solid ' + colors.border, paddingTop: spacing.md, paddingLeft: spacing.md }}>
            {thread.replies.map(reply => <NoteContent key={reply.key} entry={reply} holderId={account.holderId} reply {...{ readOnly, onRead, onSave, drafts, onDraft }} />)}
          </div>}
          {!readOnly && thread.note.id && (openReply === thread.key
            ? <Composer reply text={drafts[replyKey] || ''} onChange={value => onDraft(replyKey, value)} onCancel={() => setOpenReply(null)} onSubmit={async (text, links) => { const ok = await onSave(thread.student.id, text, undefined, links, thread.note.id); if (ok) setOpenReply(null); return ok }} />
            : <div><Button variant="ghost" size="sm" onClick={() => setOpenReply(thread.key)}><MessageCircle size={16} aria-hidden="true" />Reply{thread.replies.length ? ' · ' + thread.replies.length : ''}</Button></div>)}
        </DenseSectionPanel>
      })}
    </div>
  </>
}
