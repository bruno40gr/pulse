/**
 * A small, safe Markdown reader for the saved brand guidance. The school's stored
 * documents use headings, paragraphs, lists, emphasis, links and code; this covers those
 * without a dependency, never renders raw HTML and never shows the source markers.
 */
export type MarkdownInline =
  | { type: 'text'; text: string }
  | { type: 'strong'; text: string }
  | { type: 'em'; text: string }
  | { type: 'code'; text: string }
  | { type: 'link'; text: string; href: string }

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; inline: MarkdownInline[] }
  | { type: 'paragraph'; inline: MarkdownInline[] }
  | { type: 'list'; ordered: boolean; items: MarkdownInline[][] }
  | { type: 'quote'; inline: MarkdownInline[] }
  | { type: 'code'; text: string }
  | { type: 'rule' }

const safeHref = (href: string) => /^(https?:\/\/|mailto:)/i.test(href.trim())

/** Bold, italic, code and links; anything unmatched stays literal text. */
export function parseInline(source: string): MarkdownInline[] {
  const nodes: MarkdownInline[] = []
  let text = ''
  const flush = () => { if (text) { nodes.push({ type: 'text', text }); text = '' } }
  let index = 0
  while (index < source.length) {
    const rest = source.slice(index)
    const code = rest.match(/^`([^`]+)`/)
    if (code) { flush(); nodes.push({ type: 'code', text: code[1] }); index += code[0].length; continue }
    const strong = rest.match(/^\*\*([^*]+)\*\*/) || rest.match(/^__([^_]+)__/)
    if (strong) { flush(); nodes.push({ type: 'strong', text: strong[1] }); index += strong[0].length; continue }
    const link = rest.match(/^\[([^\]]+)\]\(([^)\s]+)\)/)
    if (link && safeHref(link[2])) { flush(); nodes.push({ type: 'link', text: link[1], href: link[2].trim() }); index += link[0].length; continue }
    if (link) { text += link[1]; index += link[0].length; continue }
    const em = rest.match(/^\*([^*\n]+)\*/) || rest.match(/^_([^_\n]+)_/)
    if (em) { flush(); nodes.push({ type: 'em', text: em[1] }); index += em[0].length; continue }
    text += source[index]
    index += 1
  }
  flush()
  return nodes
}

const heading = (line: string): MarkdownBlock | null => {
  const match = line.match(/^(#{1,4})\s+(.*)$/)
  if (!match) return null
  const level = Math.min(4, match[1].length) as 1 | 2 | 3 | 4
  return { type: 'heading', level, inline: parseInline(match[2].trim()) }
}

const listItem = (line: string) => {
  const bullet = line.match(/^\s*[-*+]\s+(.*)$/)
  if (bullet) return { ordered: false, text: bullet[1] }
  const ordered = line.match(/^\s*\d+[.)]\s+(.*)$/)
  if (ordered) return { ordered: true, text: ordered[1] }
  // A saved guide often uses a middot or a dash as a bullet.
  const loose = line.match(/^\s*[·•]\s+(.*)$/)
  return loose ? { ordered: false, text: loose[1] } : null
}

export function parseMarkdown(source: string): MarkdownBlock[] {
  const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n')
  const blocks: MarkdownBlock[] = []
  let paragraph: string[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  let fence: string[] | null = null

  const flushParagraph = () => {
    if (!paragraph.length) return
    blocks.push({ type: 'paragraph', inline: parseInline(paragraph.join(' ').trim()) })
    paragraph = []
  }
  const flushList = () => {
    if (!list) return
    blocks.push({ type: 'list', ordered: list.ordered, items: list.items.map(item => parseInline(item)) })
    list = null
  }
  const flush = () => { flushParagraph(); flushList() }

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      if (fence === null) { flush(); fence = [] } else { blocks.push({ type: 'code', text: fence.join('\n') }); fence = null }
      continue
    }
    if (fence !== null) { fence.push(line); continue }
    if (!line.trim()) { flush(); continue }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { flush(); blocks.push({ type: 'rule' }); continue }
    const head = heading(line)
    if (head) { flush(); blocks.push(head); continue }
    const item = listItem(line)
    if (item) {
      flushParagraph()
      if (list && list.ordered !== item.ordered) flushList()
      list = list ?? { ordered: item.ordered, items: [] }
      list.items.push(item.text)
      continue
    }
    if (/^\s*>\s?/.test(line)) {
      flush()
      blocks.push({ type: 'quote', inline: parseInline(line.replace(/^\s*>\s?/, '')) })
      continue
    }
    if (list) {
      // A wrapped list item continues on the next line.
      list.items[list.items.length - 1] += ` ${line.trim()}`
      continue
    }
    paragraph.push(line.trim())
  }
  if (fence !== null) blocks.push({ type: 'code', text: fence.join('\n') })
  flush()
  return blocks
}

/** The opening of a long guide, cut between blocks so nothing is shown mid-sentence. */
export function excerptMarkdown(source: string, maxChars = 700): { blocks: MarkdownBlock[]; truncated: boolean } {
  const text = String(source ?? '').trim()
  if (text.length <= maxChars) return { blocks: parseMarkdown(text), truncated: false }
  const blocks = parseMarkdown(text)
  const kept: MarkdownBlock[] = []
  let length = 0
  const sizeOf = (block: MarkdownBlock) => {
    if (block.type === 'heading' || block.type === 'paragraph' || block.type === 'quote') return block.inline.map(node => node.text).join('').length
    if (block.type === 'list') return block.items.flat().map(node => node.text).join('').length
    if (block.type === 'code') return block.text.length
    return 0
  }
  for (const block of blocks) {
    const size = sizeOf(block)
    if (kept.length && length + size > maxChars) break
    kept.push(block)
    length += size
  }
  return { blocks: kept.length ? kept : blocks.slice(0, 1), truncated: true }
}

/** Plain words for previews and labels, with the markers removed. */
export function markdownPlainText(source: string, limit = 300) {
  const text = parseMarkdown(source).map(block => {
    if (block.type === 'heading' || block.type === 'paragraph' || block.type === 'quote') {
      return block.inline.map(node => node.text).join('')
    }
    if (block.type === 'list') return block.items.map(item => item.map(node => node.text).join('')).join(' ')
    if (block.type === 'code') return block.text
    return ''
  }).filter(Boolean).join(' ')
  return text.length > limit ? `${text.slice(0, limit).trimEnd()}…` : text
}
