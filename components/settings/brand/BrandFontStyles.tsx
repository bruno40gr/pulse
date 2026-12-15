'use client'

import { useEffect } from 'react'
import { parseBrandFontLink, type BrandFontLink } from '@/lib/brand-fonts'

/** Shared loading for saved brand specimens and their editable draft. */
export function BrandFontStyles({ links }: { links: BrandFontLink[] }) {
  const sources = JSON.stringify(links.map(link => link.url))
  useEffect(() => {
    const nodes: HTMLLinkElement[] = []
    for (const url of JSON.parse(sources) as string[]) {
      try {
        const link = parseBrandFontLink(url)
        const node = document.createElement('link')
        node.rel = 'stylesheet'
        node.href = link.url
        document.head.appendChild(node)
        nodes.push(node)
      } catch { /* Old unsafe URLs are never loaded. */ }
    }
    return () => nodes.forEach(node => node.remove())
  }, [sources])
  return null
}