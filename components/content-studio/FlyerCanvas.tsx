'use client'

import { useEffect, useRef, useState } from 'react'
import { brandColorPattern, brandFontStack, brandTypeRole, type BrandContext } from '@/lib/brand-portal'
import { eventTreatment, type StudioDraft } from '@/lib/content-studio'
import { flyerFormat } from '@/lib/flyer-formats'
import { defaultFlyerDirection, defaultFlyerStyle } from '@/lib/flyer-direction'
import { contrastRatio, flyerContrast } from '@/lib/headliner-flyer'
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
  const date = (draft.kind === 'event' || draft.kind === 'deadline') && /^\d{4}-\d{2}-\d{2}$/.test(draft.date)
    ? new Date(`${draft.date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) : ''
  const time = draft.kind === 'event' && /^\d{2}:\d{2}$/.test(draft.time)
    ? new Date(`2000-01-01T${draft.time}:00Z`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }) : ''
  return [
    draft.flyerHeadline?.trim() || draft.title.slice(0, 100) || 'Your headline',
    [date, time].filter(Boolean).join(' · '),
    draft.flyerSupportingText ?? draft.summary.slice(0, 240),
    draft.location,
    draft.ctaLabel.trim(),
  ]
}

export function flyerColors(draft: StudioDraft, brand?: BrandContext) {
  const theme = eventTreatment(draft)
  const { panel } = draft.flyerDirection ?? defaultFlyerDirection
  const palette = [brand?.design.primaryColor ?? '', brand?.design.secondaryColor ?? '', ...(brand?.design.extraColors ?? []).map(color => color.hex)]
    .filter(color => brandColorPattern.test(color))
  const primary = brand?.design.primaryColor ?? ''
  const base = brandColorPattern.test(primary) ? primary : theme.background
  const customBackground = draft.flyerBackgroundColor && brandColorPattern.test(draft.flyerBackgroundColor) ? draft.flyerBackgroundColor : undefined
  const background = customBackground ?? (panel === 'brand' ? base : palette.find(color => flyerContrast(color) === (panel === 'light' ? '#000000' : '#FFFFFF'))
    ?? (panel === 'light' ? '#FFFFFF' : '#171717'))
  const accents = draft.flyerAccentColor ?? brand?.design.accentColor ?? ''
  const accent = brandColorPattern.test(accents) ? accents : theme.foreground
  return { palette, background, accent, customBackground }
}

export default function FlyerCanvas({ draft, brand, thumbnail = false, scaledPreview = false, placeholderPhoto = thumbnail }: {
  draft: StudioDraft
  brand?: BrandContext
  thumbnail?: boolean
  scaledPreview?: boolean
  placeholderPhoto?: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const format = flyerFormat(draft.flyerOutput)
  const previewScale = scaledPreview && format ? Math.min(1, 420 / Math.max(format.width, format.height)) : 1
  const width = thumbnail ? 160 : Math.round((format?.width ?? 0) * previewScale)
  const height = thumbnail ? 200 : Math.round((format?.height ?? 0) * previewScale)
  const theme = eventTreatment(draft)
  const { composition, headline, cta } = draft.flyerDirection ?? defaultFlyerDirection
  const photoLed = composition === 'photo-led'
  const { palette, background, accent, customBackground } = flyerColors(draft, brand)
  const paletteKey = JSON.stringify(palette)
  const overlay = draft.imageLayout === 'overlay' && (!!draft.image || placeholderPhoto)
  const foreground = overlay && !customBackground ? '#FFFFFF' : flyerContrast(background)
  const logo = draft.includeLogo === false ? '' : foreground === '#FFFFFF'
    ? brand?.logos.onDark || brand?.logos.onWhite : brand?.logos.onWhite || brand?.logos.onDark
  const headingFontName = brand?.design.headingFont ?? ''
  const bodyFontName = brand?.design.bodyFont ?? ''
  // Saved type roles shape the artwork; per-design typography still adjusts it.
  const displayRole = brand ? brandTypeRole(brand.design, 'display') : undefined
  const headingRole = brand ? brandTypeRole(brand.design, 'heading') : undefined
  const bodyRole = brand ? brandTypeRole(brand.design, 'body') : undefined
  const kerning = brand?.design.typography?.kerning ?? ''
  const contentKey = JSON.stringify(flyerText(draft))
  const renderedArtwork = draft.kind === 'design' && draft.flyerGenerated ? draft.artworkImage : undefined
  const photo = draft.image
  const photoX = draft.flyerPhotoX ?? 50
  const photoY = draft.flyerPhotoY ?? 50
  const photoShare = draft.flyerPhotoShare
  const layout = theme.layout
  const lineSpacing = (draft.flyerTypography?.lineSpacing ?? 100) / 100
  const letterSpacing = (draft.flyerTypography?.letterSpacing ?? 0) / 100
  const textGap = (draft.flyerTypography?.textGap ?? 100) / 100
  const artStyle = (draft.flyerStyle ?? defaultFlyerStyle) / 100

  useEffect(() => {
    let active = true
    setReady(false)
    setError('')
    const target = canvas.current
    if (!target || !width || !height) return
    async function draw() {
      try {
        if (!target) return
        if (renderedArtwork) {
          const [artwork, mark] = await Promise.all([loadImage(renderedArtwork), loadImage(logo)])
          if (!active) return
          if (!artwork) throw new Error('The generated artwork could not be loaded.')
          const context = target.getContext('2d')
          if (!context) throw new Error('This browser could not draw the artwork.')
          context.drawImage(artwork, 0, 0, width, height)
          if (mark) {
            const logoWidth = Math.min(width * 0.27, height * 0.2 * mark.width / mark.height)
            context.drawImage(mark, width * 0.06, height * 0.035, logoWidth, logoWidth * mark.height / mark.width)
          }
          setReady(true)
          return
        }
        const css = getComputedStyle(target)
        const headingFont = brandFontStack(headingFontName, 'sans-serif', css)
        const bodyFont = brandFontStack(bodyFontName, 'sans-serif', css)
        const headlineWeight = displayRole?.weight ?? (photoLed ? 800 : 700)
        const [image, mark] = await Promise.all([
          loadImage(photo), loadImage(logo),
          Promise.allSettled([
            document.fonts.load(headlineWeight + ' 24px ' + headingFont.split(',')[0]),
            document.fonts.load((bodyRole?.weight ?? 500) + ' 18px ' + bodyFont.split(',')[0]),
          ]),
        ])
        if (!active) return
        const ctx = target.getContext('2d')
        if (!ctx) throw new Error('This browser could not draw the flyer.')
        ctx.fillStyle = background
        ctx.fillRect(0, 0, width, height)
        const edge = Math.min(width, height)
        const pad = Math.round(edge * 0.078)
        const values = JSON.parse(contentKey) as string[]
        const ctaText = values[4]
        const location = values[3]
        const band = cta === 'band' && !!(ctaText || location)
        const footerHeight = band ? height * 0.14 : 0
        const artworkBottom = height - footerHeight
        const landscape = width > height
        const hasPhoto = !!image || placeholderPhoto
        const side = hasPhoto && !overlay && (landscape || (!photoLed && layout === 'portrait'))
        const photoOnTop = hasPhoto && !overlay && !side && !photoLed && layout === 'workshop'
        // The photo's share of the artwork is adjustable, so the layout can follow the picture.
        const share = Math.min(65, Math.max(25, photoShare ?? (side ? (photoLed ? 49 : 44) : photoLed ? 58 : 41)))
        const split = side ? width * (1 - share / 100) : artworkBottom * (1 - share / 100)
        const photoBox: Box = overlay ? { x: 0, y: 0, width, height: artworkBottom } :
          side ? { x: split, y: 0, width: width - split, height: artworkBottom } :
            { x: 0, y: photoOnTop ? 0 : split, width, height: artworkBottom - split }
        const playful = Math.max(0, 2 * artStyle - 1)
        ctx.save()
        if (image) fillPhoto(ctx, image, photoBox, photoX, photoY)
        else if (placeholderPhoto) {
          ctx.save()
          ctx.fillStyle = flyerContrast(background)
          ctx.globalAlpha = overlay ? 0.2 : 0.12
          ctx.fillRect(photoBox.x, photoBox.y, photoBox.width, photoBox.height)
          ctx.restore()
        }
        ctx.restore()
        if (hasPhoto && photoLed && !side && !overlay) {
          const curve = edge * 0.09 * artStyle
          ctx.fillStyle = background
          ctx.beginPath()
          ctx.moveTo(0, 0)
          ctx.lineTo(width, 0)
          ctx.lineTo(width, split)
          ctx.quadraticCurveTo(width / 2, split + curve * 2, 0, split)
          ctx.fill()
        }
        if (overlay) {
          const gradient = ctx.createLinearGradient(0, 0, 0, artworkBottom)
          const tint = customBackground ?? '#000000'
          gradient.addColorStop(0, `${tint}DD`)
          gradient.addColorStop(0.6, `${tint}${customBackground ? 'AA' : '99'}`)
          gradient.addColorStop(1, `${tint}DD`)
          ctx.fillStyle = gradient
          ctx.fillRect(0, 0, width, artworkBottom)
        }
        if (!photoLed) {
          ctx.fillStyle = accent
          const rule = Math.max(3, edge * 0.009)
          if (playful) {
            ctx.beginPath()
            ctx.moveTo(0, 0)
            ctx.lineTo(width, 0)
            ctx.lineTo(width, rule)
            ctx.bezierCurveTo(width * 0.68, rule + edge * 0.04 * playful, width * 0.3, rule, 0, rule + edge * 0.025 * playful)
            ctx.fill()
          } else ctx.fillRect(0, 0, width, rule)
        }
        const textWidth = (side ? photoBox.x : width) - pad * 2
        const contentTop = photoOnTop ? photoBox.height + pad : pad
        const contentBottom = hasPhoto && !overlay && !side && !photoOnTop ? photoBox.y - pad : artworkBottom - pad
        const centered = !photoLed && !side && ['instruments', 'ensemble'].includes(layout)
        const markWidth = mark ? Math.min(textWidth * 0.56, edge * 0.38) : 0
        const markHeight = mark ? Math.min(edge * 0.11, mark.height / mark.width * markWidth) : 0
        const logoSpacing = markHeight ? markHeight + pad * 0.5 : 0

        if (headline === 'accent-last-line') {
          const title = values[0].toUpperCase()
          values[0] = /\r?\n/.test(title) ? title : title.replace(/\s+(\S+)$/, '\n$1')
        }
        const ratios = [(photoLed ? 0.138 : 0.103) * (0.94 + 0.12 * artStyle), 0.042, 0.036, 0.034, 0.034]
        const setLetterSpacing = (value: number) => { if ('letterSpacing' in ctx) ctx.letterSpacing = `${value}px` }
        const kerned = ctx as CanvasRenderingContext2D & { fontKerning?: string }
        if (kerning && 'fontKerning' in kerned) kerned.fontKerning = kerning
        const textBlocks = (scale: number) => values.flatMap((value, index) => {
          if (!value || (band && index >= 3)) return []
          const size = Math.max(5, ratios[index] * edge * scale)
          const font = `${index === 0 ? headlineWeight : index === 1 ? headingRole?.weight ?? 700 : bodyRole?.weight ?? 500} ${size}px ${index < 2 ? headingFont : bodyFont}`
          ctx.font = font
          const tracking = index === 0 ? size * ((displayRole?.tracking ?? 0) + letterSpacing) : 0
          setLetterSpacing(tracking)
          return [{ index, font, tracking, lines: wrap(ctx, value, textWidth), lineHeight: size * (index === 0 ? (displayRole?.leading ?? (photoLed ? 1.04 : 1.08)) * lineSpacing : 1.32),
            gap: edge * (index === 0 ? (photoLed ? 0.026 : 0.038) : 0.022) * scale * textGap }]
        })
        const available = contentBottom - contentTop - logoSpacing
        let scale = 1
        let blocks = textBlocks(scale)
        const sizeOf = () => blocks.reduce((height, block) => height + block.lineHeight * block.lines.length + block.gap, 0)
        while (scale > 0.18 && sizeOf() > available) { scale *= 0.9; blocks = textBlocks(scale) }
        if (sizeOf() > available) throw new Error('The flyer text does not fit. Shorten it or choose a larger aspect ratio.')
        const accentInk = !overlay && contrastRatio(accent, background) >= 3 ? accent : foreground
        let y = contentTop + (photoLed ? logoSpacing : 0)
        ctx.textAlign = centered ? 'center' : 'left'
        ctx.textBaseline = 'top'
        for (const block of blocks) {
          ctx.font = block.font
          setLetterSpacing(block.tracking)
          block.lines.forEach((line, index) => {
            ctx.fillStyle = headline === 'accent-last-line' && block.index === 0 && index === block.lines.length - 1 ? accentInk : foreground
            ctx.fillText(line, centered ? pad + textWidth / 2 : pad, y)
            y += block.lineHeight
          })
          y += block.gap
        }
        setLetterSpacing(0)
        if (mark) {
          const fittedWidth = Math.min(markWidth, mark.width / mark.height * markHeight)
          ctx.drawImage(mark, centered ? pad + (textWidth - fittedWidth) / 2 : pad,
            photoLed ? contentTop : contentBottom - markHeight, fittedWidth, markHeight)
        }
        if (band) {
          const footer = (JSON.parse(paletteKey) as string[]).find(color => flyerContrast(color) === '#FFFFFF') ?? '#171717'
          ctx.fillStyle = footer
          ctx.fillRect(0, artworkBottom, width, footerHeight)
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          if (ctaText) {
            const pillHeight = footerHeight * (location ? 0.61 : 0.72)
            const pillTop = artworkBottom + (footerHeight - pillHeight) * (location ? 0.16 : 0.5)
            ctx.fillStyle = contrastRatio(accent, footer) >= 1.3 ? accent : '#FFFFFF'
            const pillBackground = ctx.fillStyle
            ctx.beginPath()
            ctx.roundRect(pad, pillTop, width - 2 * pad, pillHeight, pillHeight * Math.min(0.5, artStyle))
            ctx.fill()
            ctx.font = `800 ${Math.min(edge * 0.046, pillHeight * 0.57)}px ${headingFont}`
            ctx.fillStyle = contrastRatio('#FFFFFF', pillBackground) >= 3 ? '#FFFFFF' : flyerContrast(pillBackground)
            ctx.fillText(ctaText.toUpperCase(), width / 2, pillTop + pillHeight / 2, width - 3 * pad)
          }
          if (location) {
            ctx.font = `600 ${Math.min(edge * 0.03, footerHeight * 0.2)}px ${bodyFont}`
            ctx.fillStyle = flyerContrast(footer)
            ctx.fillText(location, width / 2, artworkBottom + footerHeight * (ctaText ? 0.81 : 0.5), width - 2 * pad)
          }
        }
        setReady(true)
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : 'This browser could not draw the flyer.')
      }
    }
    void draw()
    return () => { active = false }
  }, [renderedArtwork, width, height, layout, background, customBackground, accent, foreground, overlay, logo, headingFontName, bodyFontName, displayRole, headingRole, bodyRole, kerning, contentKey, photo, photoX, photoY, photoShare, photoLed, headline, cta, paletteKey, placeholderPhoto, lineSpacing, letterSpacing, textGap, artStyle])

  if (!format) return <p role="status">Enter valid flyer dimensions to see the preview.</p>
  return <>
    {!thumbnail && error && <p role="alert">{error}</p>}
    <canvas ref={canvas} width={width} height={height} className={styles.flyerCanvas}
      style={{ aspectRatio: `${width} / ${height}`, visibility: ready ? 'visible' : 'hidden' }}
      data-event-flyer={!thumbnail && !scaledPreview ? (ready ? 'ready' : 'loading') : undefined}
      role={!thumbnail ? 'img' : undefined}
      aria-label={!thumbnail ? [...flyerText(draft), draft.imageAlt].filter(Boolean).join('. ') : undefined} />
  </>
}
