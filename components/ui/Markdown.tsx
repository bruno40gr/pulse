import { Fragment } from 'react'
import { parseMarkdown, type MarkdownBlock, type MarkdownInline } from '@/lib/markdown'
import { colors, radius, spacing, typography } from '@/lib/tokens'

const inlineNodes = (nodes: MarkdownInline[]) => nodes.map((node, index) => {
  if (node.type === 'strong') return <strong key={index} style={{ fontWeight: typography.weightSemibold, color: colors.text }}>{node.text}</strong>
  if (node.type === 'em') return <em key={index}>{node.text}</em>
  if (node.type === 'code') return <code key={index} style={{
    fontFamily: typography.fontMono, fontSize: '0.92em', background: colors.surfaceMuted,
    borderRadius: radius.sm, padding: `1px ${spacing.xs}`,
  }}>{node.text}</code>
  if (node.type === 'link') return <a key={index} href={node.href} target="_blank" rel="noreferrer"
    style={{ color: colors.link, textDecoration: 'underline', overflowWrap: 'anywhere' }}>{node.text}</a>
  return <Fragment key={index}>{node.text}</Fragment>
})

const headingStyle = (level: 1 | 2 | 3 | 4) => ({
  fontSize: level <= 2 ? typography.size15 : typography.sizeBase,
  fontFamily: typography.fontDisplay ?? typography.fontSans,
  fontWeight: typography.weightSemibold,
  color: colors.text,
  margin: `${spacing.md} 0 0`,
  lineHeight: 1.35,
})

/** Saved guidance as formatted content: headings, paragraphs, lists, quotes, links. */
export function MarkdownBlocks({ blocks }: { blocks: MarkdownBlock[] }) {
  return <div style={{ display: 'grid', gap: spacing.sm, minWidth: 0, overflowWrap: 'anywhere' }}>
    {blocks.map((block, index) => {
      if (block.type === 'heading') {
        const level = block.level <= 2 ? 3 : 4
        const Heading = `h${level}` as 'h3' | 'h4'
        return <Heading key={index} style={headingStyle(block.level)}>{inlineNodes(block.inline)}</Heading>
      }
      if (block.type === 'list') {
        const List = block.ordered ? 'ol' : 'ul'
        return <List key={index} style={{
          margin: 0, paddingLeft: spacing.lg, display: 'grid', gap: spacing.xs,
          ...typography.body, color: colors.text, lineHeight: 1.65,
        }}>{block.items.map((item, position) => <li key={position}>{inlineNodes(item)}</li>)}</List>
      }
      if (block.type === 'quote') return <blockquote key={index} style={{
        margin: 0, paddingLeft: spacing.md, borderLeft: `2px solid ${colors.border}`,
        ...typography.body, color: colors.textSecondary, lineHeight: 1.65,
      }}>{inlineNodes(block.inline)}</blockquote>
      if (block.type === 'code') return <pre key={index} style={{
        margin: 0, padding: spacing.md, background: colors.surfaceMuted, borderRadius: radius.md,
        overflowX: 'auto', fontFamily: typography.fontMono, fontSize: typography.sizeSm, color: colors.text,
      }}>{block.text}</pre>
      if (block.type === 'rule') return <hr key={index} style={{ border: 0, borderTop: `1px solid ${colors.borderLight}`, margin: 0 }} />
      return <p key={index} style={{ margin: 0, ...typography.body, color: colors.text, lineHeight: 1.65 }}>{inlineNodes(block.inline)}</p>
    })}
  </div>
}

export function Markdown({ text }: { text: string }) {
  return <MarkdownBlocks blocks={parseMarkdown(text)} />
}
