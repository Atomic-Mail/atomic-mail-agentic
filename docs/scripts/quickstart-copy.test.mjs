// Run after a docs build. Requires Playwright and its Chromium binary.
// No real network, clipboard, or analytics calls are made.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve, sep } from 'node:path'

const { chromium } = createRequire(import.meta.url)('playwright')
const dist = fileURLToPath(new URL('../.vitepress/dist/', import.meta.url))
const base = 'https://docs.atomicmail.ai/'
const pageCopy = '.page-actions__btn'
const invitation = '.am-star-link'

test('Quickstart invites only after a confirmed page copy', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== new URL(base).origin) return route.abort()
    let path = url.pathname.slice(1) || 'index.html'
    if (!path.includes('.')) path += '.html'
    const file = resolve(dist, path)
    if (!file.startsWith(resolve(dist) + sep)) return route.abort()
    return route.fulfill({ path: file })
  })
  await page.addInitScript(() => {
    window.writes = []
    Object.defineProperty(navigator, 'clipboard', { value: {
      async writeText(text) {
        if (window.deny) throw new Error('Permission denied')
        window.writes.push(text)
      }
    } })
  })
  await page.goto(base)
  await page.waitForFunction(() => window.dataLayer?.length && document.querySelector('.quickstart'))
  await page.evaluate(() => { window.deny = true })
  await page.locator(pageCopy).click()
  await page.getByText('Try again', { exact: true }).waitFor()
  assert.equal(await page.locator(invitation).count(), 0)
  await page.evaluate(() => { window.deny = false })
  await page.locator('.quickstart button.copy:visible').first().click()
  await page.waitForFunction(() => window.writes.length === 1)
  assert.equal(await page.locator(invitation).count(), 0)
  await page.locator(pageCopy).click()
  await page.locator(invitation).waitFor()
  assert.equal(await page.evaluate(() => window.writes[1]), await readFile(resolve(dist, 'index.md'), 'utf8'))
  assert.equal(await page.locator(invitation).getAttribute('href'), 'https://github.com/Atomic-Mail/atomic-mail-agentic')
  await page.locator('.am-star-close').click()
  await page.locator(pageCopy).click()
  await page.waitForFunction(() => window.writes.length === 3)
  assert.equal(await page.locator(invitation).count(), 0)
  assert.deepEqual(await page.evaluate(() => window.dataLayer
    .filter(x => x[0] === 'event' && x[1].startsWith('github_star_'))
    .map(x => [x[1], x[2].placement])), [
      ['github_star_copy_success', 'docs_page'],
      ['github_star_view', 'docs_page'],
      ['github_star_dismiss', 'docs_page'],
      ['github_star_copy_success', 'docs_page']
    ])
})
