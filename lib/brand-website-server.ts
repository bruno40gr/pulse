import { Resolver } from 'node:dns/promises'
import { get } from 'node:https'
import { BlockList } from 'node:net'
import { brandWebsiteUrl, type BrandTypeRole } from '@/lib/brand-portal'
import { parseBrandFontLink } from '@/lib/brand-fonts'
import type { WebsiteIdentity } from '@/lib/brand-website'

const blocked = new BlockList()
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) blocked.addSubnet(address, bits)

async function publicPage(url: URL, type: 'text/html' | 'text/css', remaining = 2): Promise<{ url: URL; text: string; headers: Record<string, string | string[] | undefined> }> {
  const resolver = new Resolver({ timeout: 2000, tries: 1 })
  const addresses = await resolver.resolve4(url.hostname)
  if (!addresses.length || addresses.some(address => blocked.check(address))) throw new Error('Use a public website.')
  // Pin the socket to the validated address while keeping the hostname for TLS and the Host header.
  const result = await new Promise<{ text: string; headers: Record<string, string | string[] | undefined>; redirect?: string }>((resolve, reject) => {
    const request = get(url, {
      family: 4,
      agent: false,
      lookup: (_hostname, _options, callback) => callback(null, addresses[0], 4),
      signal: AbortSignal.timeout(5000),
      headers: { Accept: type, 'Accept-Encoding': 'identity' },
    }, response => {
      const { headers, statusCode = 0 } = response
      if ([301, 302, 303, 307, 308].includes(statusCode) && typeof headers.location === 'string') {
        response.destroy()
        return resolve({ text: '', headers, redirect: headers.location })
      }
      if (statusCode !== 200 || !headers['content-type']?.toLowerCase().startsWith(type) ||
        (headers['content-encoding'] && headers['content-encoding'] !== 'identity')) {
        response.destroy()
        return reject(new Error('The website did not return a readable page.'))
      }
      const chunks: Buffer[] = []
      let bytes = 0
      response.on('error', reject)
      response.on('data', (chunk: Buffer) => {
        bytes += chunk.length
        if (bytes > 750_000) response.destroy(new Error('The website response is too large.'))
        else chunks.push(chunk)
      })
      response.on('end', () => resolve({ text: Buffer.concat(chunks).toString('utf8'), headers }))
    })
    request.on('error', reject)
  })
  if (!result.redirect) return { url, ...result }
  const next = brandWebsiteUrl(new URL(result.redirect, url).href)
  if (!next || remaining === 0) throw new Error('The website redirects to an unavailable page.')
  return publicPage(next, type, remaining - 1)
}

const cssFonts = (css: string) => [...css.replace(/var\([^()]*\)\s*,?\s*/g, '').replace(/var\([^()]*\)\s*,?\s*/g, '').matchAll(/font-family\s*:\s*["']?([a-z][a-z\d -]{0,98}?)(?=["',;}\n]|$)/gi)]
  .map(match => match[1].trim())
  .filter(name => !/^(inherit|initial|unset|revert|var)$/i.test(name))

function paintColors(value: string) {
  const hex = [...value.matchAll(/#(?:[\da-f]{6}|[\da-f]{3})(?![\da-f\w-])\b/gi)].map(match => {
    const color = match[0].toUpperCase()
    return color.length === 4 ? '#' + [...color.slice(1)].map(char => char + char).join('') : color
  })
  const rgb = [...value.matchAll(/rgba?\(\s*(\d{1,3})(?:\s*,\s*|\s+)(\d{1,3})(?:\s*,\s*|\s+)(\d{1,3})(?:\s*[,/]\s*(?:1(?:\.0+)?|100%))?\s*\)/gi)]
    .map(match => match.slice(1).map(Number)).filter(channels => channels.every(channel => channel <= 255))
    .map(channels => '#' + channels.map(channel => channel.toString(16).padStart(2, '0').toUpperCase()).join(''))
  return [...hex, ...rgb]
}

const decodeHtml = (value: string) => value.replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&#x27;|&apos;/gi, "'")
function attributes(tag: string) {
  return Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)]
    .map(match => [match[1].toLowerCase(), decodeHtml(match[2] ?? match[3] ?? match[4])]))
}

export function extractWebsiteIdentity(html: string, sheets: string[], source = '') {
  html = html.replace(/<(?:script|template)\b[^>]*>[\s\S]*?<\/(?:script|template)\s*>/gi, '')
  const inline = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map(match => match[1]).join('\n')
  const pageClasses = new Set([...html.matchAll(/\bclass\s*=\s*["']([^"']*)["']/gi)].flatMap(match => match[1].split(/\s+/)))
  let css = [inline, ...sheets].join('\n').replace(/\/\*[\s\S]*?\*\//g, '')
  // Conditional variants and unused page modules must not override the homepage's defaults.
  css = css.replace(/@(?:media|supports|container|keyframes)\b[^{}]*\{/gi, match => `\u0000${match}`)
  while (css.includes('\u0000')) {
    const start = css.indexOf('\u0000')
    let end = css.indexOf('{', start) + 1
    let depth = 1
    while (end < css.length && depth) { if (css[end] === '{') depth++; if (css[end] === '}') depth--; end++ }
    css = css.slice(0, start) + css.slice(end)
  }
  css = css.replace(/([^{}]+)\{([^{}]*)\}/g, (rule, selector) =>
    source && [...String(selector).matchAll(/\.([\w-]+)/g)].some(match => !pageClasses.has(match[1])) ? '' : rule)
  const variables = new Map([...css.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+)/g)].map(match => [match[1], match[2].trim()]))
  const resolveVariables = (value: string) => {
    for (let pass = 0; pass < 8; pass++) value = value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]+))?\)/g, (original, key, fallback) => variables.get(key) ?? fallback ?? original)
    return value
  }
  css = resolveVariables(css)
  const paint = /(?:--[\w-]+|(?:background|border)(?:-[\w-]+)?|color|fill|stroke)\s*:\s*([^;{}]+)/gi
  const declarationValues = [...css.matchAll(paint)].map(match => match[1].replace(/url\([^)]*\)/gi, ''))
  for (const tag of html.matchAll(/<[a-z][^>]*>/gi)) {
    const style = resolveVariables(attributes(tag[0]).style ?? '')
    declarationValues.push(...[...style.matchAll(paint)].map(match => match[1].replace(/url\([^)]*\)/gi, '')))
  }
  const theme = [...html.matchAll(/<meta\b[^>]*>/gi)].find(match => /\bname\s*=\s*["']theme-color["']/i.test(match[0]))
    ?.[0].match(/\bcontent\s*=\s*["']([^"']*)/i)?.[1]
  const prioritized = paintColors(theme ?? '')[0]
  const hexCodes = [...(prioritized ? [prioritized] : []), ...declarationValues.flatMap(paintColors)]
  const frequency = new Map<string, number>()
  for (const color of hexCodes) frequency.set(color, (frequency.get(color) ?? 0) + 1)
  const colors = [...frequency].sort(([first, a], [second, b]) => Number(second === prioritized) - Number(first === prioritized) || b - a)
    .slice(0, 8).map(([color]) => color)
  const rules = css.replace(/@font-face\s*\{[^}]*\}/gi, '').split('}').flatMap(rule => {
    const split = rule.lastIndexOf('{')
    return split < 0 ? [] : [{ selector: rule.slice(0, split), declarations: rule.slice(split + 1) }]
  })
  const headingTag = html.match(/<h1\b[^>]*>/i)?.[0]
  const headingAttributes = attributes(headingTag ?? '')
  const headingClasses = (headingAttributes.class ?? '').split(/\s+/).filter(Boolean)
  const present = (selector: string) => !selector.includes(':') && [...selector.matchAll(/\.([\w-]+)/g)].every(match => pageClasses.has(match[1])) &&
    [...selector.matchAll(/#([\w-]+)/g)].every(match => html.includes(`id="${match[1]}"`) || html.includes(`id='${match[1]}'`))
  const headingRules = rules.filter(rule => rule.selector.split(',').some(selector => present(selector) &&
    (/(?:^|[\s>])h1(?:[.#][\w-]+)*\s*$/i.test(selector) ||
      headingClasses.some(name => selector.trim().endsWith(`.${name}`)))))
  const bodyRules = rules.filter(rule => rule.selector.split(',').some(selector => /^(?:body|html|:root)$/i.test(selector.trim())))
  const lastFont = (items: typeof rules) => items.flatMap(rule => cssFonts(rule.declarations)).at(-1)
  const heading = cssFonts(resolveVariables(headingAttributes.style ?? '')).at(-1) || lastFont(headingRules)
  const body = lastFont(bodyRules)
  const specificFont = (name: string | undefined) => name && !/^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|inherit|initial)$/i.test(name) ? name : ''
  const headingFont = specificFont(heading || body)
  const bodyFont = specificFont(body || heading)
  const semanticColor = (pattern: RegExp) => [...variables].filter(([key]) => pattern.test(key)).flatMap(([, value]) => paintColors(resolveVariables(value)))[0]
  const neutral = (hex: string) => {
    const channels = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16))
    return Math.max(...channels) - Math.min(...channels) < 45
  }
  const actionColors = rules.filter(rule => rule.selector.split(',').some(selector => present(selector) && /button|\bcta\b/i.test(selector) && !/hover|focus|disabled|secondary/i.test(selector)))
    .flatMap(rule => [...rule.declarations.matchAll(/(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/gi)].flatMap(match => paintColors(match[1])))
  const primary = (!source ? prioritized : undefined) || semanticColor(/(?:^|[-_])(?:brand|primary)(?:[-_](?:color|[456]00))?$/i) ||
    actionColors.find(color => !neutral(color)) || (prioritized && !neutral(prioritized) ? prioritized : undefined) || colors.find(color => !neutral(color))
  const accent = semanticColor(/(?:^|[-_])accent(?:[-_]color)?$/i)
  const background = bodyRules.flatMap(rule => [...rule.declarations.matchAll(/(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/gi)].flatMap(match => paintColors(match[1]))).at(-1)
  const rankedColors = [...new Set([primary, background, accent, ...colors].filter((color): color is string => !!color))].slice(0, 8)
  const roles: BrandTypeRole[] = []
  for (const [key, face, items] of [['display', 'expressive', headingRules], ['body', 'body', bodyRules]] as const) {
    const declarations = [...items.map(rule => rule.declarations), ...(key === 'display' && headingAttributes.style ? [headingAttributes.style] : [])].join(';')
    const read = (property: string) => [...declarations.matchAll(new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;{}]+)`, 'gi'))].at(-1)?.[1].trim()
    const weightText = read('font-weight')
    const weight = weightText === 'bold' ? 700 : weightText === 'normal' ? 400 : Number(weightText)
    const size = Number(read('font-size')?.match(/^([\d.]+)px$/)?.[1])
    const line = read('line-height')
    const leading = line?.endsWith('%') ? Number(line.slice(0, -1)) / 100 : line?.endsWith('px') && size ? Number(line.slice(0, -2)) / size : Number(line)
    const letter = read('letter-spacing')
    const tracking = letter === 'normal' ? 0 : letter?.endsWith('em') ? Number(letter.slice(0, -2)) : letter?.endsWith('px') && size ? Number(letter.slice(0, -2)) / size : NaN
    // Keep only complete, observed metrics. Missing CSS values must not become invented brand rules.
    if (weight >= 300 && weight <= 900 && weight % 100 === 0 && leading >= 0.8 && leading <= 2 && tracking >= -0.05 && tracking <= 0.2) roles.push({
      key, face, weight, leading, tracking, transform: read('text-transform') === 'uppercase' ? 'uppercase' : 'none', purpose: '',
    })
  }
  const logos: NonNullable<WebsiteIdentity['logos']> = []
  const fontLinks: NonNullable<WebsiteIdentity['fontLinks']> = []
  const navImages = new Set([...html.matchAll(/<(?:header|nav)\b[^>]*>[\s\S]*?<\/(?:header|nav)\s*>/gi)]
    .flatMap(match => [...match[0].matchAll(/<img\b[^>]*>/gi)].map(image => image[0])))
  const homeImages = new Set<string>()
  for (const match of html.matchAll(/<a\b[^>]*>[\s\S]*?<\/a\s*>/gi)) {
    const anchor = attributes(match[0].slice(0, match[0].indexOf('>') + 1))
    if (anchor.href === '/' || (source && anchor.href === source)) for (const image of match[0].matchAll(/<img\b[^>]*>/gi)) { navImages.add(image[0]); homeImages.add(image[0]) }
  }
  const tags = [...html.matchAll(/<(?:link|img|meta)\b[^>]*>/gi)].map(match => ({ tag: match[0], attrs: attributes(match[0]) }))
  for (const { tag, attrs } of tags) {
    if (/^<link/i.test(tag) && /stylesheet/i.test(attrs.rel ?? '') && attrs.href) {
      try { fontLinks.push(parseBrandFontLink(new URL(attrs.href, source || undefined).href)) } catch { /* Ordinary site CSS is never injected into the portal. */ }
    }
    if (/^<img/i.test(tag) && navImages.has(tag) && (homeImages.has(tag) || /logo|brand|wordmark/i.test(`${attrs.alt ?? ''} ${attrs.class ?? ''} ${attrs.id ?? ''} ${attrs.src ?? ''}`)) &&
      !/partner|customer|client|sponsor/i.test(`${attrs.alt ?? ''} ${attrs.class ?? ''} ${attrs.id ?? ''} ${attrs.src ?? ''}`) && attrs.src && source) {
      try {
        const url = brandWebsiteUrl(new URL(attrs.src, source).href)
        if (url && !logos.some(logo => logo.url === url.href) && logos.length < 4) logos.push({ url: url.href, label: (attrs.alt || 'Website logo').slice(0, 100) })
      } catch { /* Invalid assets are omitted. */ }
    }
  }
  // Providers may be loaded by a site's stylesheet rather than by an HTML link.
  for (const match of css.matchAll(/(?:https:)?\/\/(?:fonts\.googleapis\.com|use\.typekit\.net)\/[^\s"')<>;]+/gi)) {
    try {
      const link = parseBrandFontLink(decodeHtml(match[0].startsWith('//') ? `https:${match[0]}` : match[0]))
      if (!fontLinks.some(saved => saved.url === link.url)) fontLinks.push(link)
    } catch { /* Only provider stylesheets with valid paths are retained. */ }
  }
  const layoutRules = [headingFont ? `Headlines use ${headingFont}.` : '', bodyFont ? `Body text uses ${bodyFont}.` : '',
    primary ? `Detected website highlight color: ${primary}.` : '',
    ...roles.map(role => `${role.key === 'display' ? 'Headlines' : 'Body text'}: weight ${role.weight}, line height ${role.leading}, letter spacing ${role.tracking}em.`),
    background ? `The page background is ${background}.` : '',
  ].filter(Boolean).join('\n')
  return { colors: rankedColors, heading: headingFont, body: bodyFont, roles, logos, fontLinks, layoutRules }
}

export function websiteImportUrl(input: string) {
  const address = input.trim()
  return brandWebsiteUrl(/^[a-z][a-z\d+.-]*:/i.test(address) ? address : `https://${address}`)
}

export async function inspectBrandWebsite(input: string) {
  const url = websiteImportUrl(input)
  if (!url) throw new Error('Use a public HTTPS website URL.')
  const page = await publicPage(url, 'text/html')
  const stylesheets = [...page.text.matchAll(/<link\b[^>]*>/gi)].map(match => attributes(match[0]))
    .filter(attrs => (attrs.rel ?? '').split(/\s+/).includes('stylesheet')).map(attrs => attrs.href).filter(Boolean).slice(0, 6)
  const sheets = await Promise.allSettled(stylesheets.map(async href => {
    const stylesheet = brandWebsiteUrl(new URL(href, page.url).href)
    return stylesheet ? await publicPage(stylesheet, 'text/css', 1) : null
  }))
  const loaded = sheets.flatMap(sheet => sheet.status === 'fulfilled' && sheet.value ? [sheet.value] : [])
  // One bounded import level covers provider CSS and site font sheets; use each sheet's final URL.
  const imports = loaded.flatMap(sheet => [...sheet.text.matchAll(/@import\s+(?:url\(\s*)?["']([^"']+)["']/gi)].map(match => {
    try { return brandWebsiteUrl(new URL(decodeHtml(match[1]), sheet.url).href) } catch { return null }
  })).filter((url): url is URL => !!url)
  const imported = await Promise.allSettled([...new Map(imports.map(url => [url.href, url])).values()].slice(0, 6)
    .map(url => publicPage(url, 'text/css', 1)))
  const policy = String(page.headers['content-security-policy'] ?? '')
  const canEmbed = !page.headers['x-frame-options'] && !/(?:^|;)\s*frame-ancestors\b/i.test(policy)
  const identity = extractWebsiteIdentity(page.text, [...loaded.map(sheet => sheet.text),
    ...imported.flatMap(sheet => sheet.status === 'fulfilled' ? [sheet.value.text] : [])], page.url.href)
  const warnings: string[] = []
  if ([...sheets, ...imported].some(sheet => sheet.status === 'rejected')) warnings.push('Some website styles could not be read.')
  if (!identity.heading || !identity.body) warnings.push('Some fonts could not be identified from the website styles.')
  if ((identity.heading || identity.body) && !identity.fontLinks.length) warnings.push('Font names were found, but no Google or Adobe font source was found.')
  if (!identity.colors.length) warnings.push('No colors were found in the website styles.')
  if (!identity.logos.length) warnings.push('No logo image was identified. Your saved logos will stay unchanged.')
  return { url: page.url.href, canEmbed, ...identity, warnings }
}
