'use client'

import { useEffect, useRef, useState } from 'react'
import { brandColorPattern, type BrandContext } from '@/lib/brand-portal'
import { eventTreatment, type StudioDraft } from '@/lib/content-studio'
import { flyerFormat } from '@/lib/flyer-formats'
import { flyerContrast } from '@/lib/headliner-flyer'
import styles from './studio.module.css'

type Box = { x: number; y: number; width: number; height: number }

function loadImage(src?: string) {
  if (!src) return Promise.resolve(null)
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    if (new URL(src, window.location.href).protocol === 'https:' && new URL(src, window.location.href).origin !== window.location.origin) image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('A flyer image could not be loaded. Check the photo or the school logo.'))
    image.src = src
  })
}

function fillPhoto(ctx: CanvasRenderingContext2D, image: HTMLImageElement, box: Box, x: number, y: number) {
  const scale = Math.max(box.width / image.width, box.height / image.height)
  const width = box.width / scale
  const height = box.height / scale
  ctx.drawImage(image, (image.width - width) * x / 100, (image.height - height) * y / 100, width, height,
    box.x, box.y, box.width, box.height)
}

function wrap(ctx: CanvasRenderingContext2D, value: string, width: number) {
  const lines: string[] = []
  for (const paragraph of value.split(/\r?\n/)) {
    let line = ''
    for (const word of paragraph.trim().split(/\s+/).filter(Boolean)) {
      const combined = line ? `${line} ${word}` : word
      if (ctx.measureText(combined).width <= width) { line = combined; continue }
      if (line) lines.push(line)
      line = ''
      for (const character of word) {
        if (line && ctx.measureText(line + character).width > width) { lines.push(line); line = '' }
        line += character
      }
    }
    lines.push(line)
  }
  return lines
}

function flyerText(draft: StudioDraft) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(draft.date)
    ? new Date(`${draft.date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) : ''
  const time = /^\d{2}:\d{2}$/.test(draft.time)
    ? new Date(`2000-01-01T${draft.time}:00Z`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }) : ''
  return [
    draft.flyerHeadline?.trim() || draft.title.slice(0, 100) || 'Your headline',
    [date, time].filter(Boolean).join(' · '),
    draft.flyerSupportingText ?? draft.summary.slice(0, 240),
    draft.location,
    draft.ctaLabel.trim(),
  ]
}

export default function FlyerCanvas({ draft, brand }: { draft: StudioDraft; brand?: BrandContext }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const format = flyerFormat(draft.flyerOutput)
  const width = format?.width ?? 0
  const height = format?.height ?? 0
  const theme = eventTreatment(draft)
  const primary = brand?.design.primaryColor || ''
  const background = brandColorPattern.test(primary) ? primary : theme.background
  const accents = brand?.design.accentColor || ''
  const accent = brandColorPattern.test(accents) ? accents : theme.foreground
  const overlay = draft.imageLayout === 'overlay' && !!draft.image
  const foreground = overlay ? '#FFFFFF' : flyerContrast(background)
  const logo = draft.includeLogo === false ? '' : foreground === '#FFFFFF'
    ? brand?.logos.onDark || brand?.logos.onWhite : brand?.logos.onWhite || brand?.logos.onDark
  const headingFont = brand?.design.headingFont ? `${JSON.stringify(brand.design.headingFont)}, sans-serif` : 'sans-serif'
  const bodyFont = brand?.design.bodyFont ? `${JSON.stringify(brand.design.bodyFont)}, sans-serif` : 'sans-serif'
  const contentKey = JSON.stringify(flyerText(draft))
  const photo = draft.image
  const photoX = draft.flyerPhotoX ?? 50
  const photoY = draft.flyerPhotoY ?? 50
  const layout = theme.layout

  useEffect(() => {
    let active = true
    setReady(false)
    setError('')
    const target = canvas.current
    if (!target || !width || !height) return
    async function draw() {
      try {
        const [image, mark] = await Promise.all([loadImage(photo), loadImage(logo), document.fonts.ready])
        if (!active || !target) return
        const ctx = target.getContext('2d')
        if (!ctx) throw new Error('This browser could not draw the flyer.')
        ctx.fillStyle = background
        ctx.fillRect(0, 0, width, height)
        const edge = Math.min(width, height)
        const pad = Math.round(edge * 0.078)
        const landscape = width > height
        const side = !!image && !overlay && (landscape || layout === 'portrait')
        const photoOnTop = !!image && !overlay && !side && layout === 'workshop'
        const photoBox: Box = overlay ? { x: 0, y: 0, width, height } :
          side ? { x: width * 0.56, y: 0, width: width * 0.44, height } :
            { x: 0, y: photoOnTop ? 0 : height * 0.59, width, height: height * 0.41 }
        if (image) fillPhoto(ctx, image, photoBox, photoX, photoY)
        if (overlay) {
          const gradient = ctx.createLinearGradient(0, 0, 0, height)
          gradient.addColorStop(0, '#000D')
          gradient.addColorStop(0.6, '#0009')
          gradient.addColorStop(1, '#000D')
          ctx.fillStyle = gradient
          ctx.fillRect(0, 0, width, height)
        }
        ctx.fillStyle = accent
        ctx.fillRect(0, 0, width, Math.max(3, edge * 0.009))
        const textWidth = (side ? photoBox.x : width) - pad * 2
        const contentTop = photoOnTop ? photoBox.height + pad : pad
        const contentBottom = image && !overlay && !side && !photoOnTop ? photoBox.y - pad : height - pad
        const centered = !side && ['instruments', 'ensemble'].includes(layout)
        const markWidth = mark ? Math.min(textWidth * 0.56, edge * 0.38) : 0
        const markHeight = mark ? Math.min(edge * 0.11, mark.height / mark.width * markWidth) : 0
        const values = JSON.parse(contentKey) as string[]
        const ratios = [0.103, 0.042, 0.036, 0.034, 0.034]
        const textBlocks = (scale: number) => values.flatMap((value, index) => {
          if (!value) return []
          const size = Math.max(5, ratios[index] * edge * scale)
          const font = `${index < 2 ? 700 : 500} ${size}px ${index < 2 ? headingFont : bodyFont}`
          ctx.font = font
          return [{ font, lines: wrap(ctx, value, textWidth), lineHeight: size * (index === 0 ? 1.08 : 1.32), gap: edge * (index === 0 ? 0.038 : 0.022) * scale }]
        })
        const available = contentBottom - contentTop - (markHeight ? markHeight + pad * 0.5 : 0)
        let scale = 1
        let blocks = textBlocks(scale)
        const sizeOf = () => blocks.reduce((height, block) => height + block.lineHeight * block.lines.length + block.gap, 0)
        while (scale > 0.18 && sizeOf() > available) { scale *= 0.9; blocks = textBlocks(scale) }
        if (sizeOf() > available) throw new Error('The flyer text does not fit. Shorten it or choose a larger aspect ratio.')
        let y = contentTop
        ctx.textAlign = centered ? 'center' : 'left'
        ctx.textBaseline = 'top'
        ctx.fillStyle = foreground
        for (const block of blocks) {
          ctx.font = block.font
          for (const line of block.lines) {
            ctx.fillText(line, centered ? pad + textWidth / 2 : pad, y)
            y += block.lineHeight
          }
          y += block.gap
        }
        if (mark) {
          const fittedWidth = Math.min(markWidth, mark.width / mark.height * markHeight)
          ctx.drawImage(mark, centered ? pad + (textWidth - fittedWidth) / 2 : pad, contentBottom - markHeight, fittedWidth, markHeight)
        }
        setReady(true)
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : 'This browser could not draw the flyer.')
      }
    }
    void draw()
    return () => { active = false }
  }, [width, height, layout, background, accent, foreground, overlay, logo, headingFont, bodyFont, contentKey, photo, photoX, photoY])

  if (!format) return <p role="status">Enter valid flyer dimensions to see the preview.</p>
  return <>
    {error && <p role="alert">{error}</p>}
    <canvas ref={canvas} width={width} height={height} className={styles.flyerCanvas}
      style={{ aspectRatio: `${width} / ${height}`, visibility: ready ? 'visible' : 'hidden' }}
      data-event-flyer={ready ? 'ready' : 'loading'} role="img"
      aria-label={[...flyerText(draft), draft.imageAlt].filter(Boolean).join('. ')} />
  </>
}
