import { Resolver } from 'node:dns/promises'
import { get } from 'node:https'
import { BlockList } from 'node:net'
import { brandWebsiteUrl } from '@/lib/brand-portal'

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

const cssFonts = (css: string) => [...css.matchAll(/font-family\s*:\s*["']?([a-z][a-z\d -]{0,98}?)(?=["',;}\n])/gi)]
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

export function extractWebsiteIdentity(html: string, sheets: string[]) {
  const inline = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>|\bstyle\s*=\s*["']([^"']*)["']/gi)]
    .map(match => match[1] || match[2]).join('\n')
  const css = [inline, ...sheets].join('\n').replace(/\/\*[\s\S]*?\*\//g, '')
  const paint = /(?:--[\w-]+|(?:background|border)(?:-[\w-]+)?|color|fill|stroke)\s*:\s*([^;{}]+)/gi
  const declarationValues = [...css.matchAll(paint)].map(match => match[1].replace(/url\([^)]*\)/gi, ''))
  const theme = [...html.matchAll(/<meta\b[^>]*>/gi)].find(match => /\bname\s*=\s*["']theme-color["']/i.test(match[0]))
    ?.[0].match(/\bcontent\s*=\s*["']([^"']*)/i)?.[1]
  const prioritized = paintColors(theme ?? '')[0]
  const hexCodes = [...(prioritized ? [prioritized] : []), ...declarationValues.flatMap(paintColors)]
  const frequency = new Map<string, number>()
  for (const color of hexCodes) frequency.set(color, (frequency.get(color) ?? 0) + 1)
  const colors = [...frequency].sort(([first, a], [second, b]) => Number(second === prioritized) - Number(first === prioritized) || b - a)
    .slice(0, 8).map(([color]) => color)
  const rules = css.split('}').flatMap(rule => {
    const split = rule.lastIndexOf('{')
    return split < 0 ? [] : [{ selector: rule.slice(0, split), declarations: rule.slice(split + 1) }]
  })
  const heading = rules.filter(rule => /\bh[1-6]\b/i.test(rule.selector)).flatMap(rule => cssFonts(rule.declarations))[0]
  const body = rules.filter(rule => /\bbody\b/i.test(rule.selector)).flatMap(rule => cssFonts(rule.declarations))[0]
  const fonts = cssFonts(css)
  return { colors, heading: heading || body || fonts[0] || '', body: body || fonts.find(name => name !== heading) || heading || '' }
}

export async function inspectBrandWebsite(input: string) {
  const url = brandWebsiteUrl(input)
  if (!url) throw new Error('Use a public HTTPS website URL.')
  const page = await publicPage(url, 'text/html')
  const stylesheets = [...page.text.matchAll(/<link\b[^>]*>/gi)]
    .filter(match => /\brel\s*=\s*["']stylesheet["']/i.test(match[0]))
    .map(match => match[0].match(/\bhref\s*=\s*["']([^"']*)/i)?.[1])
    .filter((href): href is string => !!href)
    .slice(0, 3)
  const sheets = await Promise.allSettled(stylesheets.map(async href => {
    const stylesheet = brandWebsiteUrl(new URL(href, page.url).href)
    return stylesheet ? (await publicPage(stylesheet, 'text/css', 1)).text : ''
  }))
  const policy = String(page.headers['content-security-policy'] ?? '')
  const canEmbed = !page.headers['x-frame-options'] && !/(?:^|;)\s*frame-ancestors\b/i.test(policy)
  return { url: page.url.href, canEmbed, ...extractWebsiteIdentity(page.text, sheets.flatMap(sheet => sheet.status === 'fulfilled' ? [sheet.value] : [])) }
}
