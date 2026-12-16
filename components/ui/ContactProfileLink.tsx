'use client'

import type { ComponentPropsWithoutRef, CSSProperties } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { ControlButton } from './ControlButton'
import { spacing } from '@/lib/tokens'

type ContactProfileLinkProps = { name: string } & (
  | ({ href: string } & Omit<ComponentPropsWithoutRef<'a'>, 'children'>)
  | ({ href?: never } & Omit<ComponentPropsWithoutRef<'button'>, 'children'>)
)

/** Contextual profile opener. Tables retain their own plain name controls. */
export function ContactProfileLink({ name, style, ...props }: ContactProfileLinkProps) {
  const appearance: CSSProperties = {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-start',
    gap: spacing.xs, minWidth: 0, maxWidth: '100%', textAlign: 'left',
    font: 'inherit', color: 'inherit', textDecoration: 'none', ...style,
  }
  const content = <><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{name}</span><ArrowUpRight size={14} style={{ flexShrink: 0 }} aria-hidden="true" /></>
  const label = `View contact for ${name}`
  if (props.href !== undefined) return <a aria-label={label} {...props} style={appearance}>{content}</a>
  return <ControlButton kind="name" type="button" aria-label={label} {...props} style={appearance}>{content}</ControlButton>
}