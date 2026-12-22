/* eslint-disable @typescript-eslint/no-require-imports -- Isolated Chromium fixture. */
// Run from the repository root with PLAYWRIGHT_MODULE and ESBUILD_MODULE set if installed externally.
const assert = require('node:assert/strict'),
  { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright'),
  esbuild = require(process.env.ESBUILD_MODULE || 'esbuild')
const bundle = esbuild.buildSync({
  stdin: {
    contents: `import {createRoot} from 'react-dom/client'; import SessionPause from './components/account/SessionPause'; import LogoutButton from './components/layout/LogoutButton'; createRoot(document.getElementById('root')).render(<><SessionPause/><textarea/><LogoutButton/></>)`,
    resolveDir: process.cwd(),
    loader: 'tsx',
  },
  outfile: 'app.js',
  bundle: true,
  jsx: 'automatic',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
}).outputFiles[0].text
;(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE })
  try {
    for (const width of [1366, 390]) {
      const c = await b.newContext({ viewport: { width, height: 844 } })
      const other = await b.newContext()
      let saves = 0,
        failLogout = true,
        expire = false
      async function open(ctx) {
        const p = await ctx.newPage()
        p.setDefaultTimeout(3500)
        p.on('pageerror', console.error)
        await p.route('**/*', (r) => {
          const url = new URL(r.request().url())
          if (url.hostname === 'res.cloudinary.com' && process.env.LOGIN_LOGO)
            return r.fulfill({ path: process.env.LOGIN_LOGO })
          if (url.hostname !== 'fixture.invalid') return r.abort()
          switch (url.pathname) {
            case '/':
              return r.fulfill({
                contentType: 'text/html',
                body: '<style>*{box-sizing:border-box}body{margin:0;font-family:Arial}</style><div id="root"></div>',
              })
            case '/api/access/logout':
              if (failLogout) {
                failLogout = false
                return r.fulfill({ status: 503, json: {} })
              }
              return r.fulfill({ json: { success: true } })
            case '/api/account/session':
              return r.fulfill({ json: { workspace: 'member', expiresAt: expire ? Date.now() + 100 : null } })
            case '/api/access/teachers':
              return r.fulfill({
                json: [
                  { instructorId: 'a', displayName: 'Staff A', accountClaimed: true },
                  { instructorId: 'b', displayName: 'Staff B', accountClaimed: true },
                ],
              })
            case '/api/access/login': {
              const d = r.request().postDataJSON()
              assert.equal(d.expectedWorkspace, 'member')
              return d.instructorId === 'a'
                ? r.fulfill({ json: {} })
                : r.fulfill({ status: 403, json: { error: 'Sign in with the account that opened this workspace.' } })
            }
            case '/api/save':
              saves++
              assert.equal(r.request().headers()['x-pulse-workspace'], 'member')
              return r.fulfill({ status: 401, headers: { 'X-Pulse-Session': 'required' }, json: {} })
            case '/api/mail':
              return r.fulfill({ status: 401, json: {} })
            default:
              return r.fulfill({ json: {} })
          }
        })
        await p.goto('https://fixture.invalid/')
        const ready = p.waitForResponse('**/api/account/session')
        await p.addScriptTag({ content: bundle })
        await ready
        await p.fill('textarea', 'pending')
        return p
      }
      const p = await open(c),
        q = await open(c),
        z = await open(other)
      const form = p.locator('select')
      const login = async (id) => {
        await form.selectOption(id)
        await p.fill('input', 'fixture')
        await p.getByText('Sign in', { exact: true }).click()
      }
      await p.evaluate(() => fetch('/api/mail'))
      assert.equal(await form.count(), 0)
      await p.evaluate(() => fetch('/api/save', { method: 'PATCH' }))
      await form.waitFor()
      await p.keyboard.press('Escape')
      await login('b')
      await p.locator('[role=alert]').waitFor()
      await p.getByRole('button', { name: 'Sign in' }).waitFor()
      if (process.env.SCREENSHOTS) await p.screenshot({ path: `${process.env.SCREENSHOTS}/ode114-${width}.png` })
      assert.ok(await p.evaluate(() => document.querySelector('#root').inert))
      await p.evaluate(() => fetch('/api/save', { method: 'PATCH' }))
      await login('a')
      await form.waitFor({ state: 'hidden' })
      assert.equal(await p.inputValue('textarea'), 'pending')
      assert.equal(saves, 1)
      await p.getByText('Log out').click()
      await p.getByText('Could not log out. Retry').click()
      await q.locator('select').waitFor()
      await form.waitFor()
      assert.equal(await z.locator('select').count(), 0)
      await login('a')
      await form.waitFor({ state: 'hidden' })
      assert.equal(await p.inputValue('textarea'), 'pending')
      expire = true
      await p.evaluate(() => window.dispatchEvent(new Event('focus')))
      await form.waitFor()
      expire = false
      await login('a')
      await form.waitFor({ state: 'hidden' })
      assert.equal(await p.inputValue('textarea'), 'pending')
      console.log(width, 'passed')
      await c.close()
      await other.close()
    }
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
