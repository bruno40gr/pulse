'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Search, X } from 'lucide-react'
import { Input } from './Input'
import { ButtonBase } from './ButtonBase'
import { ControlButton } from './ControlButton'
import { colors, radius, shadows, spacing, typography } from '@/lib/tokens'

export type SearchSelectOption = { value: string; label: string; content?: ReactNode; disabled?: boolean }

/** Search-first single-selection dropdown. Parent owns opening and dismissal. */
export function SearchSelect({ label, options, onSelect, onClose, closeLabel = 'Close options', defaultOpen = true, fieldLabel, value, disabled }: {
  label: string
  options: SearchSelectOption[]
  onSelect: (value: string) => void
  onClose?: () => void
  closeLabel?: string
  defaultOpen?: boolean
  fieldLabel?: string
  /** A persistent dropdown. The parent stores the selected option ID. */
  value?: string
  disabled?: boolean
}) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(-1)
  const [open, setOpen] = useState(defaultOpen)
  const persistent = value !== undefined
  const selected = persistent ? options.find(option => option.value === value) : undefined
  const dismiss = () => { setOpen(false); setActive(-1); if (persistent) setQuery(''); onClose?.() }
  const choose = (id: string) => {
    setOpen(false)
    if (persistent) { setActive(-1); setQuery('') }
    onSelect(id)
  }
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const matches = options.filter(option => option.label.toLowerCase().includes(query.trim().toLowerCase()))
  useEffect(() => {
    if (persistent && !open) return
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) { setOpen(false); setActive(-1); if (persistent) setQuery(''); onClose?.() } }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [onClose, persistent, open])
  useEffect(() => { if (active >= 0) root.current?.querySelector(`#${CSS.escape(`${id}-option-${active}`)}`)?.scrollIntoView({ block: 'nearest' }) }, [active, id])
  return <div ref={root} data-handles-escape={persistent && open ? '' : undefined} style={{ position: 'relative', minWidth: 0 }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) dismiss() }} onKeyDown={event => {
    if (event.key === 'Escape' && (open || !persistent)) { event.preventDefault(); event.stopPropagation(); dismiss() }
  }}>
    {fieldLabel && <label htmlFor={`${id}-input`} style={{ ...typography.label, color: colors.text, display: 'block', marginBottom: spacing.xs }}>{fieldLabel}</label>}
    <div style={{ position: 'relative', minWidth: 0 }}>
        {persistent ? !open && <ChevronDown size={16} aria-hidden="true" style={{ position: 'absolute', right: 12, top: 13, color: colors.textSecondary, pointerEvents: 'none' }} /> : <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: 12, top: 13, color: colors.textSecondary }} />}
        <Input id={`${id}-input`} autoFocus={defaultOpen} role="combobox" disabled={disabled} autoComplete={persistent ? 'off' : undefined} aria-label={persistent && fieldLabel ? fieldLabel : label} placeholder={label} aria-autocomplete="list" aria-expanded={open} aria-controls={open ? `${id}-list` : undefined} aria-activedescendant={open && active >= 0 ? `${id}-option-${active}` : undefined} value={persistent && !open ? selected?.label ?? '' : query}
          style={{ paddingLeft: persistent ? spacing.md : 36, paddingRight: 44, textOverflow: 'ellipsis' }}
          onFocus={event => { if (persistent) event.currentTarget.select() }} onClick={() => setOpen(true)} onChange={event => { if (selected) onSelect(''); setQuery(event.target.value); setActive(-1); setOpen(true) }} onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
            const enabled = matches.map((option, index) => option.disabled ? -1 : index).filter(index => index >= 0)
            if (enabled.length) {
              const position = enabled.indexOf(active)
              setActive(position < 0 ? enabled[event.key === 'ArrowDown' ? 0 : enabled.length - 1] : enabled[(position + (event.key === 'ArrowDown' ? 1 : enabled.length - 1)) % enabled.length])
            }
          }
          if (event.key === 'Enter') {
            event.preventDefault()
            if (persistent && !open) setOpen(true)
            else if (open && active >= 0 && matches[active] && !matches[active].disabled) choose(matches[active].value)
          }
        }} />
      {open && <ControlButton style={{ position: 'absolute', right: 5, top: 5 }} type="button" kind="icon" aria-label={closeLabel} onClick={dismiss}><X size={17} aria-hidden="true" /></ControlButton>}
    </div>
    {open && <div style={{ position: defaultOpen || persistent ? 'relative' : 'absolute', zIndex: 10, width: '100%', boxSizing: 'border-box', marginTop: 4, background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: radius.md, boxShadow: shadows.sm, maxHeight: 240, overflowY: 'auto' }}>
      <div role="listbox" id={`${id}-list`} aria-label={`${label} results`}>
        {matches.map((option, index) => <ButtonBase key={option.value} id={`${id}-option-${index}`} type="button" role="option" aria-selected={persistent ? value === option.value : active === index} aria-disabled={option.disabled || undefined} disabled={option.disabled} tabIndex={-1} onPointerDown={event => event.preventDefault()} onMouseEnter={() => { if (!option.disabled) setActive(index) }} onClick={() => { choose(option.value) }} style={{ width: '100%', display: 'block', textAlign: 'left', border: 0, padding: `${spacing.sm} ${spacing.md}`, background: active === index ? colors.surfaceMuted : colors.surface, color: colors.text, fontFamily: typography.fontSans, fontSize: typography.sizeBase, opacity: option.disabled ? .5 : 1, cursor: option.disabled ? 'default' : 'pointer' }}>{option.content || option.label}</ButtonBase>)}
      </div>
      {!matches.length && <div role="status" style={{ padding: spacing.md, fontSize: typography.sizeSm, color: colors.textSecondary }}>No matches</div>}
    </div>}
  </div>
}
