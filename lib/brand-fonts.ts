export type BrandFontLink = { kind: 'google' | 'adobe'; url: string; family: string }

/** Accept provider stylesheets only; never load a submitted arbitrary stylesheet into the app. */
export function parseBrandFontLink(value: string): BrandFontLink {
  const input = value.trim()
  if (/^[a-z0-9]{7}$/i.test(input)) return { kind: 'adobe', url: `https://use.typekit.net/${input}.css`, family: '' }
  let url: URL
  try { url = new URL(input) } catch { throw new Error('Enter a Google Fonts link or Adobe web project link.') }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('Use an HTTPS font link.')
  if (url.hostname === 'fonts.google.com' && /^\/specimen\/[^/]+\/?$/.test(url.pathname)) {
    const family = decodeURIComponent(url.pathname.split('/')[2]).replace(/\+/g, ' ')
    url = new URL('https://fonts.googleapis.com/css2')
    url.searchParams.set('family', `${family}:wght@300;400;500;600;700;800;900`)
    url.searchParams.set('display', 'swap')
  }
  if (url.hostname === 'fonts.googleapis.com' && /^\/css2?$/.test(url.pathname)) {
    const families = url.searchParams.getAll('family').flatMap(value => value.split('|')).map(value => value.split(':')[0].trim())
    if (!families.length || families.some(name => !name || name.length > 100 || /[<>;{}]/.test(name))) throw new Error('The Google Fonts link needs a font family.')
    // A text subset from the source site cannot supply arbitrary new artwork copy.
    url.searchParams.delete('text')
    url.searchParams.set('display', 'swap')
    url.hash = ''
    return { kind: 'google', url: url.href, family: families.join(', ').slice(0, 100) }
  }
  if (url.hostname === 'use.typekit.net' && /^\/[a-z0-9]{7}\.css$/i.test(url.pathname) && !url.search) {
    return { kind: 'adobe', url: `${url.origin}${url.pathname}`, family: '' }
  }
  throw new Error('Use a Google Fonts family link or an Adobe web project CSS link.')
}