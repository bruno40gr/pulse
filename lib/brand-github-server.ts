import { maxVoiceSourceLength } from '@/lib/brand-portal'
import { limitedBody } from '@/lib/website-content-server'

export function githubBrandFile(input: string) {
  const url = new URL(input)
  if (url.origin !== 'https://github.com' || url.username || url.password || url.search) throw new Error('Use a GitHub file link.')
  const [owner, repo, mode, ref, ...path] = url.pathname.slice(1).split('/').map(decodeURIComponent)
  if (!owner || !repo || !ref || mode !== 'blob' || !path.length ||
    [owner, repo, ref, ...path].some(segment => !segment || segment === '.' || segment === '..' || /[\/\\\x00-\x1f]/.test(segment)) ||
    !/\.(?:md|markdown|txt)$/i.test(path.at(-1) ?? '')) {
    throw new Error('Choose a Markdown or text file on GitHub. For a branch with slashes, use the file’s permalink.')
  }
  const api = new URL('https://api.github.com/repos/' + [owner, repo].map(encodeURIComponent).join('/') + '/contents/' + path.map(encodeURIComponent).join('/'))
  api.searchParams.set('ref', ref)
  url.hash = ''
  return { url, api }
}

export async function loadGithubBrandFile(input: string, token: string) {
  const { url, api } = githubBrandFile(input)
  const response = await fetch(api, {
    headers: { Accept: 'application/vnd.github.raw+json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(response.status === 404
    ? 'GitHub could not open this file. Check its link and repository access.'
    : 'GitHub could not import this file. Check your access or try again.')
  const body = await limitedBody(response, 4 * maxVoiceSourceLength)
  const text = new TextDecoder('utf-8', { fatal: true }).decode(body).trim()
  if (!text || text.length > maxVoiceSourceLength || text.includes('\0')) throw new Error('Choose a non-empty Markdown or text file up to 50,000 characters.')
  return { source: url.href, text }
}
