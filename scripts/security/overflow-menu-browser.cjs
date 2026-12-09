/* eslint-disable @typescript-eslint/no-require-imports -- Isolated shared-component review. */
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:3289')
assert.equal(base.hostname, '127.0.0.1')
// The isolated host's /menu-review renders the real SlidePanel and OverflowMenu
// with one Remove callback. It has no operational data or API dependencies.
;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      await page.goto(`${base.origin}/menu-review`)
      await page.waitForTimeout(300) // Finish the drawer's deliberate entry animation.
      const trigger = page.getByRole('button', { name: 'Actions for student', exact: true })
      await trigger.click()
      const button = await trigger.boundingBox()
      const menu = await page.getByRole('menu').locator('..').boundingBox()
      assert.ok(button && menu)
      assert.ok(menu.x >= 0 && menu.x + menu.width <= width)
      assert.ok(Math.abs(menu.y - (button.y + button.height + 4)) < 2)
      await page.keyboard.press('Escape')
      assert.equal(await page.getByRole('menu').count(), 0)
      assert.equal(await trigger.evaluate(element => element === document.activeElement), true)
      await trigger.press('ArrowDown')
      await page.keyboard.press('Tab')
      assert.equal(await page.getByRole('menu').count(), 0)
      await trigger.click()
      await page.getByRole('heading', { name: 'Band menu review' }).click()
      assert.equal(await page.getByRole('menu').count(), 0)
      await trigger.click()
      await page.getByRole('menuitem', { name: 'Remove', exact: true }).click()
      await page.getByText('Removed', { exact: true }).waitFor()
      assert.equal(await page.getByRole('dialog').count(), 1)
      console.log(`PASS ${width}px: transformed drawer menu position, Escape/focus, Tab, outside click and action`)
      await page.close()
    }
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })