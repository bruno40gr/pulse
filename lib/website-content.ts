import { eventThemes, newStudioDraft, publishErrors, supportsFlyer, type StudioDraft } from './content-studio'
import { isFlyerTemplate, maxDesignTemplateNameLength, maxTemplateSuggestedUsesLength, newDesignTemplate, parseTemplateCategories } from './flyer-templates'
import { parseFlyerDirection, parseFlyerStyle, parseFlyerTypography } from './flyer-direction'
import { brandColorPattern } from './brand-portal'
import { parseFlyerOutput } from './flyer-formats'
import { photoCropId, photoPaths } from './student-photos'

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const assetPath = (tenant: string, id: string) => `/api/website-content/assets?tenant=${tenant}&id=${id}`

/**
 * The logo-free master and the provider's raw output are private working records. Their
 * storage folder marks them, so delivery can refuse them by provenance rather than trusting
 * whatever a saved draft claims.
 */
export const privateAssetFolder = 'odeon/studio'
export const privateAssetId = (tenant: string, id: string) => `${privateAssetFolder}/${tenant}/${id}`
export const isPrivateAsset = (publicId: string | null | undefined) =>
  typeof publicId === 'string' && publicId.startsWith(`${privateAssetFolder}/`)

export function contentAssetId(value: string, tenant: string): string | null {
  if (!value.startsWith('/api/website-content/assets?')) return null
  const url = new URL(value, 'https://local.invalid')
  const id = url.searchParams.get('id') || ''
  return url.searchParams.get('tenant') === tenant && uuidPattern.test(id) && value === assetPath(tenant, id) ? id : null
}

export function contentCommand(body: unknown, tenant: string) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid content command.')
  const input = body as Record<string, unknown>
  if (!Number.isSafeInteger(input.revision) || Number(input.revision) < 0) throw new Error('Reload the workspace before saving.')
  if (!['save', 'publish', 'unpublish', 'archive'].includes(String(input.action))) throw new Error('Invalid content action.')
  const raw = input.item as Record<string, unknown> | undefined
  if (!raw || !uuidPattern.test(String(raw.id))) throw new Error('Invalid content identifier.')
  if (!['event', 'deadline', 'announcement', 'article', 'design'].includes(String(raw.kind))) throw new Error('This content type is not enabled for website publishing yet.')
  const item = newStudioDraft(raw.kind as StudioDraft['kind'])
  if (raw.slug !== undefined && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(raw.slug))) throw new Error('Use a lowercase, hyphenated article URL.')
  item.id = String(raw.id)
  if (raw.flyerGenerated !== undefined) {
    if (item.kind !== 'design' || typeof raw.flyerGenerated !== 'boolean') throw new Error('Invalid design generation state.')
    item.flyerGenerated = raw.flyerGenerated
  }
  if (item.kind === 'design' && input.action === 'publish') throw new Error('Download your design from Studio.')
  if (item.kind === 'design' && raw.designReview !== undefined) {
    if (raw.designReview !== 'draft' && raw.designReview !== 'approved') throw new Error('Invalid design review state.')
    item.designReview = raw.designReview
  }
  if (item.kind === 'design' && raw.designVersion !== undefined) {
    const version = raw.designVersion as Partial<NonNullable<StudioDraft['designVersion']>> | null
    if (typeof version?.originalId !== 'string' || !uuidPattern.test(version.originalId) ||
      version.originalId.toLowerCase() === item.id.toLowerCase() || typeof version.number !== 'number' ||
      !Number.isSafeInteger(version.number) || version.number < 2) throw new Error('Invalid design version.')
    item.designVersion = { originalId: version.originalId, number: version.number }
  }
  for (const key of ['title', 'summary', 'body', 'date', 'time', 'location', 'expires', 'category', 'credit', 'image', 'imageAlt', 'artworkImage', 'artworkAlt', 'ctaLabel', 'ctaUrl'] as const) {
    if (raw[key] !== undefined && typeof raw[key] !== 'string') throw new Error(`Invalid ${key}.`)
    const value = String(raw[key] ?? '').trim()
    if (value.length > (key === 'body' ? 40000 : key === 'summary' ? 4000 : 1000)) throw new Error(`${key} is too long.`)
    item[key] = value
  }
  item.artwork = raw.artwork === 'upload' && item.kind !== 'design' ? 'upload' : 'template'
  for (const key of ['imageFileName', 'artworkFileName', 'imageFileType', 'artworkFileType'] as const) {
    if (raw[key] === undefined) continue
    if (typeof raw[key] !== 'string' || raw[key].length > 255) throw new Error(`Invalid ${key}.`)
    if (key.endsWith('Type') && raw[key] && !['image/jpeg', 'image/png', 'image/webp'].includes(raw[key])) throw new Error(`Invalid ${key}.`)
    item[key] = raw[key].trim()
  }
  if (supportsFlyer(item.kind)) {
    if (raw.flyerOutput !== undefined) item.flyerOutput = parseFlyerOutput(raw.flyerOutput)
    if (raw.flyerDirection !== undefined) item.flyerDirection = parseFlyerDirection(raw.flyerDirection)
    if (raw.flyerTypography !== undefined) item.flyerTypography = parseFlyerTypography(raw.flyerTypography)
    if (raw.flyerStyle !== undefined) item.flyerStyle = parseFlyerStyle(raw.flyerStyle)
    if (raw.flyerPhotoShare !== undefined) {
      if (typeof raw.flyerPhotoShare !== 'number' || !Number.isInteger(raw.flyerPhotoShare) || raw.flyerPhotoShare < 25 || raw.flyerPhotoShare > 65) throw new Error('Choose a valid photo share.')
      item.flyerPhotoShare = raw.flyerPhotoShare
    }
    for (const key of ['flyerBackgroundColor', 'flyerAccentColor'] as const) {
      const color = raw[key]
      if (color === undefined) continue
      if (typeof color !== 'string' || !brandColorPattern.test(color)) throw new Error('Choose a six-digit hex color.')
      item[key] = color.toUpperCase()
    }
    if (raw.flyerTemplate !== undefined) {
      if (!isFlyerTemplate(raw.flyerTemplate) && !(typeof raw.flyerTemplate === 'string' && uuidPattern.test(raw.flyerTemplate))) {
        throw new Error('Choose an available flyer template.')
      }
      item.flyerTemplate = raw.flyerTemplate
    }
    if (raw.designId !== undefined) {
      const theme = eventThemes.find(theme => theme.id === raw.designId)
      if (!theme) throw new Error('Choose an available flyer layout.')
      item.designId = theme.id
    }
    if (raw.imageLayout === 'separate' || raw.imageLayout === 'overlay') item.imageLayout = raw.imageLayout
    if (item.kind === 'design' && raw.studioPaletteKey !== undefined) {
      if (typeof raw.studioPaletteKey !== 'string' || raw.studioPaletteKey.length > 600) throw new Error('Invalid design palette.')
      item.studioPaletteKey = raw.studioPaletteKey
    }
    if (item.kind === 'design' && raw.logoSize !== undefined) {
      if (raw.logoSize !== 'smaller' && raw.logoSize !== 'standard' && raw.logoSize !== 'larger') throw new Error('Choose a valid logo size.')
      item.logoSize = raw.logoSize
    }
    if (raw.logoReserve !== undefined) {
      if (typeof raw.logoReserve !== 'number' || !Number.isInteger(raw.logoReserve) || raw.logoReserve < 15 || raw.logoReserve > 35) throw new Error('Choose a valid logo reserve.')
      item.logoReserve = raw.logoReserve
    }
    if (typeof raw.includeLogo === 'boolean') item.includeLogo = raw.includeLogo
    for (const [key, limit] of [['flyerHeadline', 100], ['flyerSupportingText', 240]] as const) {
      if (raw[key] === undefined) continue
      const value = raw[key]
      if (typeof value !== 'string' || value.length > limit) throw new Error('The flyer text is too long.')
      item[key] = value.trim()
    }
    for (const key of ['flyerPhotoX', 'flyerPhotoY'] as const) {
      if (raw[key] === undefined) continue
      const value = raw[key]
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 100) throw new Error('Choose a valid flyer crop position.')
      item[key] = value
    }
  }
  if (raw.artworkBrief !== undefined) {
    if (typeof raw.artworkBrief !== 'string' || raw.artworkBrief.length > 6000) throw new Error('Invalid artwork brief.')
    item.artworkBrief = raw.artworkBrief
  }
  // The logo-free master and the provider's raw output stay private, and only a stored
  // asset of this tenant may be recorded as either.
  for (const key of ['artworkMaster', 'artworkRaw'] as const) {
    const value = raw[key]
    if (value === undefined) continue
    if (typeof value !== 'string' || (value !== '' && !contentAssetId(value, tenant))) throw new Error('Choose a stored Studio artwork.')
    item[key] = value
  }
  if (raw.artworkAttempt !== undefined) {
    if (typeof raw.artworkAttempt !== 'string' || (raw.artworkAttempt !== '' && !uuidPattern.test(raw.artworkAttempt))) {
      throw new Error('Invalid Studio generation reference.')
    }
    item.artworkAttempt = raw.artworkAttempt
  }
  if (item.kind === 'design' && raw.isDesignTemplate === true) {
    if (!item.title || item.title.length > maxDesignTemplateNameLength) throw new Error(`Enter a template name up to ${maxDesignTemplateNameLength} characters.`)
    const template = newDesignTemplate(item, item.title)
    if (raw.templateCategories !== undefined) template.templateCategories = parseTemplateCategories(raw.templateCategories)
    if (raw.templateApproval === 'draft') template.templateApproval = 'draft'
    if (raw.templateReference !== undefined) {
      const reference = raw.templateReference as Partial<NonNullable<StudioDraft['templateReference']>> | null
      if (!reference || typeof reference.id !== 'string' || !uuidPattern.test(reference.id) ||
          typeof reference.revision !== 'string' || !uuidPattern.test(reference.revision) ||
          typeof reference.title !== 'string' || reference.title.length > 120 ||
          typeof reference.observations !== 'string' || reference.observations.length > 4000 ||
          typeof reference.prompt !== 'string' || reference.prompt.length > 4000 ||
          (reference.suggestedUses !== undefined && (typeof reference.suggestedUses !== 'string' || reference.suggestedUses.length > maxTemplateSuggestedUsesLength))) throw new Error('Choose a valid template reference.')
      template.templateReference = { id: reference.id, revision: reference.revision,
        title: reference.title, observations: reference.observations, prompt: reference.prompt,
        ...(reference.suggestedUses?.trim() ? { suggestedUses: reference.suggestedUses.trim() } : {}) }
    }
    return { action: input.action as string, revision: input.revision as number,
      item: { ...template, id: item.id, slug: `template-${item.id}` } }
  }
  if (raw.publicationDate) {
    if (typeof raw.publicationDate !== 'string' || !validDate(raw.publicationDate)) throw new Error('Choose a valid publication date.')
    item.publicationDate = raw.publicationDate
  }
  if (raw.bodyImages !== undefined) {
    if (!Array.isArray(raw.bodyImages) || raw.bodyImages.length > 10) throw new Error('Use at most ten article images.')
    item.bodyImages = raw.bodyImages.map(value => {
      if (!value || typeof value.src !== 'string' || typeof value.alt !== 'string' || !value.alt.trim() || value.alt.length > 1000 || (value.caption && (typeof value.caption !== 'string' || value.caption.length > 1000))) throw new Error('Describe each article image.')
      return { src: value.src, alt: value.alt, ...(value.caption ? { caption: value.caption } : {}) }
    })
  }
  for (const image of photoPaths(item)) {
    // Existing approved Cloudinary records may be imported; new uploads stay tenant-scoped.
    if (image && !contentAssetId(image, tenant) && !photoCropId(image, tenant) && !/^https:\/\/res\.cloudinary\.com\/diy08lj9x\/image\/upload\/[A-Za-z0-9_.,/\-]+$/.test(image)) throw new Error('Choose an uploaded academy image.')
  }
  // A private working record can never double as a picture the item shows or delivers.
  for (const key of ['artworkMaster', 'artworkRaw'] as const) {
    const value = item[key]
    if (value && photoPaths(item).includes(value)) throw new Error('Choose the delivered artwork, not a Studio working file.')
  }
  if (item.expires && !validDate(item.expires)) throw new Error('Choose a valid expiration date.')
  if (input.action === 'publish') {
    // The logo-free master, the raw provider output and the attempt reference are private
    // working records. They are never part of a published snapshot.
    delete item.artworkMaster
    delete item.artworkRaw
    delete item.artworkAttempt
    if (item.artwork === 'template' && item.flyerOutput) throw new Error('The Studio graphic is preview-only. Select “Use this artwork” to attach the Studio graphic before publishing.')
    if (item.kind !== 'article' && item.artwork !== 'upload') throw new Error('Upload finished flyer artwork to publish. Generated templates are preview-only for now.')
    const errors = publishErrors(item)
    if (errors.length) throw new Error(errors.join(' '))
  }
  const slug = raw.slug ? String(raw.slug) : `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'story'}-${item.id.slice(0, 8)}`
  return { action: input.action as string, revision: input.revision as number, item: { ...item, slug } }
}

function validDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`)
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

// Academy-local wall time -> UTC, including Pacific DST. Never use the server's time zone.
export function academyInstant(date: string, time = '00:00') {
  const target = Date.parse(`${date}T${time}:00Z`)
  let result = target
  const formatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(result)).map(part => [part.type, part.value]))
    const local = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`)
    result += target - local
  }
  const parts = Object.fromEntries(formatter.formatToParts(new Date(result)).map(part => [part.type, part.value]))
  if (`${parts.year}-${parts.month}-${parts.day}` !== date || `${parts.hour}:${parts.minute}` !== time) throw new Error('This local time does not exist. Choose a different event time.')
  return new Date(result).toISOString()
}
