/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic API fixtures; no live writes. */
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
;(async () => {
  const interactive = process.env.BAND_INTERACTIVE === 'true'
  const browser = await chromium.launch({ channel: 'chrome', headless: !interactive })
  try {
    for (const width of interactive ? [1440] : [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } })
      const errors = [], patches = [], drafts = []
      let includeSavedDraft = true
      page.on('pageerror', error => errors.push(error.message))
      const band = { name: 'SunKast', status: 'active', coach: 'Bruno Wong', coaches: [{ person_id: 'coach', name: 'Bruno Wong' }],
        image_url: 'https://res.cloudinary.com/diy08lj9x/image/upload/v1791905631/f2aa92fc-daca-46be-b2af-2e12189091a5.png', members: [
        ['breannah', 'Breannah Gonzalez', ['Voice']], ['brooks', 'Brooks Henderson', []], ['harper', 'Harper Cole', ['Drums']], ['rhett', 'Rhett Walde', []],
      ].map(([person_id, name, instruments]) => ({ person_id, name, instruments, membership: 'confirmed', source: 'enrollment' })) }
      await page.route('**/api/**', async route => {
        const url = new URL(route.request().url())
        let body = {}
        if (url.pathname === '/api/bands/members' && route.request().method() === 'PATCH') {
          const patch = route.request().postDataJSON(); patches.push(patch)
          band.members.find(row => row.person_id === patch.person_id).instruments = patch.instruments
          body = { saved: true }
        } else if (url.pathname === '/api/bands') body = { bands: [band, ...(includeSavedDraft ? [{ name: 'Saved draft', status: 'draft', coach: null, members: [] }] : [])] }
        else if (url.pathname === '/api/leads/tentative-bands/groups') body = { groups: [] }
        else if (url.pathname === '/api/bands/drafts' && route.request().method() === 'PUT') {
          const saved = route.request().postDataJSON()
          drafts.splice(0, drafts.length, { id: saved.draft.id, revision: saved.revision + 1, state: saved.draft })
          body = { revision: saved.revision + 1, completed: false }
        } else if (url.pathname === '/api/bands/drafts' && route.request().method() === 'DELETE') {
          const target = route.request().postDataJSON()
          const index = drafts.findIndex(row => row.id === target.id)
          if (index >= 0) drafts.splice(index, 1)
          body = { deleted: index >= 0 }
        } else if (url.pathname === '/api/bands/drafts') body = { drafts }
        else if (url.pathname === '/api/contacts' || url.pathname === '/api/staff') body = []
        else if (/^\/api\/contacts\/[0-9a-z-]+$/i.test(url.pathname)) {
          // The portable Contacts panel opens in place; this is its person payload.
          return route.fulfill({ json: { id: url.pathname.split('/').pop(), tenant_id: '00000000-0000-0000-0000-000000000001',
            first_name: 'Harper', last_name: 'Cole', email: 'harper@example.test', phone: null, is_student: true },
            headers: { 'X-Contacts-Can-Edit': 'true', 'X-Contacts-Can-Read-Notes': 'true', 'X-Contacts-Can-Edit-Notes': 'true' } })
        }
        else if (url.pathname === '/api/communications/recipients') {
          const request = route.request().postDataJSON()
          body = { selectedCount: request.contactIds.length, version: 'review-audience', excluded: [],
            recipients: request.contactIds.map(id => ({ destination: request.channel === 'email' ? 'parent@example.test' : '+15555550123', name: 'Review Parent', contactIds: [id] })) }
        } else if (url.pathname === '/api/communications/senders') body = { senders: [{ email: 'band@example.test', name: 'BandOS', mine: true }] }
        else if (url.pathname === '/api/conversations/signature') body = { name: 'BandOS', title: '', personal: false }
        else if (url.pathname === '/api/conversations/templates') body = { templates: [] }
        else if (url.pathname === '/api/contacts/check-sensitive') body = { sensitive: false }
        else if (url.pathname.startsWith('/api/notifications')) body = { notifications: [], unreadCount: 0 }
        else if (url.pathname === '/api/leads' || url.pathname === '/api/inbox') body = { count: 0 }
        await route.fulfill({ json: body })
      })
      await page.goto(process.env.BAND_ROSTER_REVIEW_URL || 'http://127.0.0.1:3271/dashboard/bands')
      await page.getByRole('button', { name: 'Saved draft', exact: true }).filter({ visible: true }).waitFor()
      assert.equal(await page.getByRole('heading', { name: 'Band drafts', exact: true }).count(), 0)
      assert.equal(await page.getByText('No bands being formed', { exact: true }).count(), 0)
      assert.equal(await page.getByRole('textbox', { name: 'Search bands' }).count(), 0)
      await page.getByRole('button', { name: 'Form a band', exact: true }).click()
      await page.getByRole('heading', { name: 'Form a band', exact: true }).waitFor()
      // Forming a band starts with its name, not a group type, and staff come from the database.
      assert.equal(await page.getByText('Group type', { exact: true }).count(), 0)
      await page.getByLabel('Staff', { exact: true }).waitFor()
      await page.getByRole('heading', { name: 'Add band members', exact: true }).waitFor()
      const nameInput = page.getByRole('textbox', { name: /name/i }).first()
      await nameInput.fill('Resumable review draft')
      await page.getByRole('button', { name: 'Save & close', exact: true }).click()
      await page.getByRole('button', { name: 'Resumable review draft', exact: true }).filter({ visible: true }).click()
      await page.getByRole('textbox', { name: /name/i }).first().waitFor()
      assert.equal(await page.getByRole('textbox', { name: /name/i }).first().inputValue(), 'Resumable review draft')
      await page.getByRole('button', { name: 'Save & close', exact: true }).click()
      await page.getByRole('button', { name: 'Saved draft', exact: true }).filter({ visible: true }).click()
      await page.getByRole('heading', { name: 'Saved draft', exact: true, level: 1 }).waitFor()
      await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('button', { name: 'BandOS', exact: true }).waitFor()
      await page.getByRole('button', { name: 'Edit band', exact: true }).waitFor()
      assert.equal(await page.getByRole('dialog').count(), 0, 'the band profile is a page, not the quick-view panel')
      await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('button', { name: 'BandOS', exact: true }).click()
      await page.getByRole('heading', { name: 'BandOS', exact: true, level: 1 }).waitFor()
      await page.getByRole('button', { name: 'SunKast', exact: true }).click()
      await page.getByRole('heading', { name: 'SunKast', exact: true, level: 1 }).waitFor()
      const poster = page.getByRole('article', { name: 'Band details', exact: true })
      await poster.waitFor()
      const picture = poster.getByRole('img', { name: 'SunKast', exact: true })
      await picture.waitFor()
      const ratio = await picture.evaluate(img => { const box = img.getBoundingClientRect(); return box.width / box.height })
      assert.ok(Math.abs(ratio - 4 / 3) < 0.05, 'the band picture keeps a 4:3 ratio')
      // Poster order: name, picture, members, then the facts — and no cards or fields to fill in.
      const nameTop = (await poster.getByRole('heading', { name: 'SunKast', level: 2 }).boundingBox()).y
      const pictureTop = (await picture.boundingBox()).y
      const membersTop = (await poster.getByRole('region', { name: 'Band members' }).boundingBox()).y
      assert.ok(nameTop < pictureTop && pictureTop < membersTop, 'the poster keeps name, picture, members order')
      assert.equal(await poster.getByRole('textbox').count(), 0, 'the details page is read-only')
      await page.getByRole('button', { name: 'Members', exact: true }).click()
      await page.getByText('Roster (5)', { exact: true }).waitFor()
      for (const name of ['Breannah Gonzalez', 'Brooks Henderson', 'Harper Cole', 'Rhett Walde', 'Bruno Wong']) {
        assert.ok((await page.locator('body').innerText()).includes(name), name)
      }
      await page.getByRole('button', { name: 'Harper Cole', exact: true }).click()
      await page.getByRole('dialog').first().waitFor()
      await page.getByRole('dialog').first().getByText('Harper Cole', { exact: true }).waitFor()
      await page.screenshot({ path: `/tmp/band-member-panel-${width}.png` })
      await page.keyboard.press('Escape')
      const instrument = page.getByRole('button', { name: 'Instruments for Harper Cole' }).filter({ visible: true })
      await instrument.click()
      const option = page.getByRole('option', { name: 'Voice', exact: true })
      await option.click()
      await page.waitForFunction(() => document.body.innerText.includes('Voice, Drums'))
      assert.deepEqual(patches.at(-1).instruments, ['Voice', 'Drums'])
      await page.keyboard.press('Escape')
      assert.equal(await page.getByRole('listbox').count(), 0)
      assert.equal(await page.getByText('Roster (5)', { exact: true }).count(), 1)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await page.screenshot({ path: `/tmp/band-roster-${width}.png` })
      // A row shortcut opens the same composer the Communications tab uses, with a breadcrumb trail.
      await page.getByRole('button', { name: 'Actions for Harper Cole', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Send SMS', exact: true }).click()
      await page.getByRole('heading', { name: 'Compose message', exact: true, level: 1 }).waitFor()
      await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('button', { name: 'SunKast', exact: true }).waitFor()
      await page.getByText('Actual SMS recipients', { exact: true }).waitFor()
      await page.goBack()
      const memberRow = page.getByRole('checkbox', { name: 'Breannah Gonzalez', exact: true })
      await memberRow.waitFor()
      const beforeSelection = await memberRow.boundingBox()
      await page.getByLabel('Select all band members', { exact: true }).check()
      const afterSelection = await memberRow.boundingBox()
      assert.ok(beforeSelection && afterSelection && Math.abs(beforeSelection.y - afterSelection.y) < 1, 'selection must not move member rows')
      assert.equal(await page.getByRole('region', { name: 'Table results and actions' }).evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(0, 190, 223)')
      await page.getByRole('button', { name: 'Send email', exact: true }).click()
      await page.getByLabel('Send email from', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Back to recipients', exact: true }).click()
      await page.getByRole('region', { name: 'Table results and actions' }).getByRole('button', { name: 'Clear selection', exact: true }).click()
      await page.getByLabel('Select all band members', { exact: true }).waitFor()
      await page.screenshot({ path: `/tmp/band-communications-${width}.png` })
      // Back to the list before exercising the form and the forming-band actions.
      await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('button', { name: 'BandOS', exact: true }).click()
      await page.getByRole('button', { name: 'Form a band', exact: true }).waitFor()
      // Opening the form and closing it untouched must not create a draft.
      await page.getByRole('button', { name: 'Form a band', exact: true }).click()
      await page.getByRole('heading', { name: 'Form a band', exact: true }).waitFor()
      const draftsBefore = drafts.length
      await page.getByRole('button', { name: 'Save & close', exact: true }).click()
      await page.getByRole('button', { name: 'Form a band', exact: true }).waitFor()
      assert.equal(drafts.length, draftsBefore, 'an untouched form must not save a draft')
      // A forming band can be deleted.
      await page.getByRole('button', { name: 'Actions for Resumable review draft', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Delete forming band', exact: true }).click()
      await page.getByRole('button', { name: 'Delete', exact: true }).click()
      await page.getByRole('button', { name: 'Resumable review draft', exact: true }).waitFor({ state: 'detached' })
      assert.equal(await page.getByRole('button', { name: 'Resumable review draft', exact: true }).count(), 0)
      drafts.length = 0
      includeSavedDraft = false
      await page.reload()
      // A populated list must never claim nothing is being formed.
      await page.getByRole('button', { name: 'SunKast', exact: true }).waitFor()
      assert.equal(await page.getByText('No bands being formed', { exact: true }).count(), 0)
      assert.equal(await page.getByRole('heading', { name: 'Band drafts', exact: true }).count(), 0)
      assert.equal(await page.getByText('No unfinished wizard drafts.', { exact: true }).count(), 0)
      assert.deepEqual(errors, [])
      console.log(`PASS ${width}px: single saved draft listing, no empty draft container/search, creation save/resume, correct empty copy, five-person roster, shared multi-select save/reload, Escape, no page overflow, page breadcrumbs, row messaging shortcut, in-place selection bar, untouched form not saved and forming band deleted`)
      if (interactive) {
        console.log('LOCAL REVIEW READY: this Chrome window keeps synthetic API adapters active; no production connection. Close the window to end the review.')
        await page.waitForEvent('close', { timeout: 0 })
      }
      await page.close()
    }
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
