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
const registerCopy = '.quickstart #register-an-inbox + .path-tabs__panel button.copy:visible'
const cookieName = 'am_star_copy_v1'
const events = page => page.evaluate(() => window.dataLayer
  .filter(x => x[0] === 'event' && x[1].startsWith('github_star_')).map(x => Array.from(x)))
const event = (action, placement = 'docs_register') => ['event', 'github_star_' + action, { placement }]

async function setup(t) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND']
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' })
  async function checkLifetime(days) {
    const cookies = (await page.context().cookies()).filter(c => c.name === cookieName)
    if (!days) return assert.equal(cookies.length, 0)
    assert.equal(cookies.length, 1)
    const [cookie] = cookies
    assert.equal(cookie.domain, '.atomicmail.ai')
    assert.equal(cookie.secure, true)
    assert.ok(Math.abs(cookie.expires - Date.now() / 1000 - days * 86400) < 10)
  }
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
    window.fallbacks = 0
    document.execCommand = command => {
      if (command === 'copy') window.fallbacks++
      return false
    }
    Object.defineProperty(navigator, 'clipboard', { value: {
      async writeText(text) {
        if (window.delay) await new Promise(resolve => { window.release = resolve })
        if (window.deny) throw new Error('Permission denied')
        window.writes.push(text)
      }
    } })
  })
  await page.goto(base)
  await page.waitForFunction(() => window.dataLayer?.length && document.querySelector('.quickstart'))
  return { page, checkLifetime }
}

test('Quickstart invites only after a confirmed page copy', async t => {
  const { page, checkLifetime } = await setup(t)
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
  await checkLifetime(7)
  assert.equal(await page.evaluate(() => window.writes[1]), await readFile(resolve(dist, 'index.md'), 'utf8'))
  assert.equal(await page.locator(invitation).getAttribute('href'), 'https://github.com/Atomic-Mail/atomic-mail-agentic')
  await page.locator('.am-star-close').click()
  await checkLifetime(365)
  await page.locator(registerCopy).click()
  await page.waitForFunction(() => window.writes.length === 3)
  assert.equal(await page.locator(invitation).count(), 0)
  await page.locator(pageCopy).click()
  await page.waitForFunction(() => window.writes.length === 4)
  assert.equal(await page.locator(invitation).count(), 0)
  assert.deepEqual(await page.evaluate(() => window.dataLayer
    .filter(x => x[0] === 'event' && x[1].startsWith('github_star_'))
    .map(x => [x[1], x[2].placement])), [
      ['github_star_copy_success', 'docs_page'],
      ['github_star_view', 'docs_page'],
      ['github_star_dismiss', 'docs_page'],
      ['github_star_copy_success', 'docs_register'],
      ['github_star_copy_success', 'docs_page']
    ])
  await page.context().clearCookies()
  await page.locator(pageCopy).click()
  await page.locator(invitation).waitFor()
  await checkLifetime(7)
  await page.locator(invitation).evaluate(link => link.addEventListener('click', e => e.preventDefault()))
  await page.locator(invitation).click()
  await checkLifetime(365)
})

test('only Register uses the native code-copy success, once per copy, sharing the page cooldown', async t => {
  const { page, checkLifetime } = await setup(t)
  const button = page.locator(registerCopy)
  await page.locator('.quickstart button.copy:visible').last().click()
  await page.waitForFunction(() => window.writes.length === 1)
  assert.deepEqual(await events(page), [])
  await checkLifetime(0)
  await button.click()
  await page.locator(invitation).waitFor()
  assert.equal(await page.locator(invitation).count(), 1)
  assert.deepEqual(await events(page), [event('copy_success'), event('view')])
  await checkLifetime(7)
  const expected = await button.evaluate(b => b.parentElement.querySelector('pre').textContent.trim())
  assert.deepEqual(await page.evaluate(() => window.writes.slice(1)), [expected])
  // A second native copy can complete before the two-second checkmark resets.
  await button.click()
  await page.waitForFunction(() => window.writes.length === 3)
  assert.equal(await page.locator(invitation).count(), 0)
  await page.locator(pageCopy).click()
  await page.waitForFunction(() => window.writes.length === 4)
  assert.equal(await page.locator(invitation).count(), 0)
  assert.deepEqual(await events(page), [
    event('copy_success'), event('view'), event('copy_success'), event('copy_success', 'docs_page')
  ])
  await checkLifetime(7)
})

test('a rejected write with a failed legacy fallback creates no view, event or cookie', async t => {
  const { page, checkLifetime } = await setup(t)
  await page.evaluate(() => { window.deny = true })
  await page.locator(registerCopy).click()
  // This VitePress version shows a checkmark even if execCommand returned false.
  await page.locator(registerCopy + '.copied').waitFor()
  assert.equal(await page.evaluate(() => window.fallbacks), 1)
  assert.deepEqual(await page.evaluate(() => window.writes), [])
  assert.deepEqual(await events(page), [])
  assert.equal(await page.locator(invitation).count(), 0)
  await checkLifetime(0)
  await page.evaluate(() => { window.deny = false })
  await page.locator(registerCopy).click()
  await page.locator(invitation).waitFor()
  await page.locator(invitation).focus()
  await page.keyboard.press('Escape')
  await checkLifetime(365)
  assert.deepEqual(await events(page), [event('copy_success'), event('view'), event('dismiss')])
})

test('changing path or navigating away discards pending and visible registration invitations', async t => {
  const { page, checkLifetime } = await setup(t)
  const button = page.locator(registerCopy)
  await page.evaluate(() => { window.delay = true })
  await button.click()
  await page.waitForFunction(() => !!window.release)
  await page.getByRole('tab', { name: 'MCP' }).click()
  await page.evaluate(() => { window.release(); window.release = undefined })
  await page.waitForFunction(() => window.writes.length === 1)
  assert.deepEqual(await events(page), [])
  await checkLifetime(0)
  await button.click()
  await page.waitForFunction(() => !!window.release)
  await page.locator('a[href="/getting-started"]:visible').first().click()
  await page.waitForURL(base + 'getting-started')
  await page.locator('.quickstart').waitFor({ state: 'detached' })
  await page.evaluate(() => { window.release(); window.delay = false })
  await page.waitForFunction(() => window.writes.length === 2)
  await page.locator('.vp-doc button.copy:visible').first().click()
  await page.waitForFunction(() => window.writes.length === 3)
  assert.equal(await page.locator(invitation).count(), 0)
  assert.deepEqual(await events(page), [])
  await checkLifetime(0)
  await page.goBack()
  await button.click()
  await page.locator(invitation).waitFor()
  await page.getByRole('tab', { name: 'REST' }).click()
  assert.equal(await page.locator(invitation).count(), 0)
  await checkLifetime(7)
  await page.context().clearCookies()
  await button.click()
  await page.locator(invitation).waitFor()
  await page.locator('a[href="/getting-started"]:visible').first().click()
  await page.waitForURL(base + 'getting-started')
  await page.locator(invitation).waitFor({ state: 'detached' })
  assert.deepEqual(await events(page), [
    event('copy_success'), event('view'), event('copy_success'), event('view')
  ])
})

test('invitation fits the existing space between steps on mobile and desktop', async t => {
  const { page, checkLifetime } = await setup(t)
  const button = page.locator(registerCopy)
  const geometry = () => button.evaluate(b => {
    const box = el => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return { x, y: y + window.scrollY, width, height }
    }
    return {
      button: box(b), code: box(b.parentElement),
      next: box(document.getElementById('send-a-message')),
      width: document.documentElement.scrollWidth,
    }
  })
  for (const [width, path] of [[320, 'AgentSkill'], [390, 'MCP'], [768, 'REST'], [1440, 'AgentSkill']]) {
    await page.context().clearCookies()
    await page.setViewportSize({ width, height: 900 })
    await page.getByRole('tab', { name: path }).click()
    await button.evaluate(b => b.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await page.evaluate(() => document.fonts.ready)
    const before = await geometry()
    await button.click()
    await page.locator(invitation).waitFor()
    assert.deepEqual(await geometry(), before)
    const box = await page.locator('.quickstart .am-invite').boundingBox()
    const y = box.y + box.height / 2 + await page.evaluate(() => window.scrollY)
    assert.ok(y > before.code.y + before.code.height && y < before.next.y)
    assert.ok(box.x >= 0 && box.x + box.width <= width)
    await checkLifetime(7)
    if (process.env.QA_SHOTS) {
      await page.screenshot({ animations: 'disabled', path: resolve(process.env.QA_SHOTS, 'register-' + width + '.png') })
    }
    await page.locator(invitation).evaluate(a => a.addEventListener('click', e => e.preventDefault()))
    await page.locator(invitation).click()
    await checkLifetime(365)
    await page.locator(invitation).waitFor({ state: 'detached' })
  }
  assert.deepEqual(await events(page), Array.from({ length: 4 }, () =>
    [event('copy_success'), event('view'), event('click')]).flat())
})

test('a copy near the bottom edge keeps the link visible and clear of the code', async t => {
  const { page, checkLifetime } = await setup(t)
  const button = page.locator(registerCopy)
  for (const width of [320, 390, 1280]) {
    await page.context().clearCookies()
    await page.setViewportSize({ width, height: 720 })
    await page.evaluate(() => document.fonts.ready)
    await button.evaluate(b => {
      const top = b.getBoundingClientRect().top + scrollY - innerHeight + 75
      scrollTo({ top, behavior: 'instant' })
    })
    const scrollY = await page.evaluate(() => window.scrollY)
    await button.click()
    await page.locator(invitation).waitFor()
    const box = await page.locator('.quickstart .am-invite').boundingBox()
    const title = await page.locator('#register-an-inbox').boundingBox()
    assert.equal(await page.evaluate(() => window.scrollY), scrollY)
    assert.ok(box.y > 110 && box.y + box.height < 720)
    assert.ok(box.x >= 0 && box.x + box.width <= width)
    if (width <= 390) assert.ok(box.y + box.height / 2 < title.y)
    else assert.ok(box.x > title.x + 200)
    await checkLifetime(7)
    if (process.env.QA_SHOTS) {
      await page.screenshot({ animations: 'disabled', path: resolve(process.env.QA_SHOTS, 'register-edge-' + width + '.png') })
    }
    await page.locator('.am-star-close').click()
    await checkLifetime(365)
  }
})

const copyEvents = page => page.evaluate(() => window.dataLayer
  .filter(x => x[0] === 'event' && x[1].startsWith('copy_'))
  .map(x => [x[1], x[2]]))
const copyEvent = (name, kind, slot, status) => ['copy_' + name, {
  copy_surface: 'docs', copy_kind: kind, copy_slot: String(slot),
  copy_version: 'copy_v1', ...(status ? { copy_status: status } : {})
}]

test('analytics count page and code on installation, with no prompt or copy contents', async t => {
  const { page, checkLifetime } = await setup(t)
  await page.goto(base + 'skill-install')
  await page.locator(pageCopy).click()
  await page.waitForFunction(() => window.writes.length === 1)
  await page.evaluate(() => { window.deny = true })
  await page.locator(pageCopy).click()
  await page.getByText('Try again', { exact: true }).waitFor()
  await page.locator('.vp-doc button.copy:visible').first().click()
  await page.waitForFunction(() => window.fallbacks === 1)
  await page.evaluate(() => { window.deny = false })
  await page.locator('.vp-doc button.copy:visible').first().click()
  await page.waitForFunction(() => window.writes.length === 2)
  assert.deepEqual((await copyEvents(page)).filter(([n]) => n !== 'copy_visible'), [
    copyEvent('attempt', 'page', 'page'), copyEvent('result', 'page', 'page', 'success'),
    copyEvent('attempt', 'page', 'page'), copyEvent('result', 'page', 'page', 'failed'),
    copyEvent('attempt', 'code', 1), copyEvent('result', 'code', 1, 'unconfirmed'),
    copyEvent('attempt', 'code', 1), copyEvent('result', 'code', 1, 'success')
  ])
  assert.deepEqual(await events(page), [])
  await checkLifetime(0)
})

test('views require a second in a visible tab and do not duplicate on path or SPA changes', async t => {
  const { page } = await setup(t)
  const button = page.locator(registerCopy)
  const center = () => button.evaluate(b => b.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const registrationViews = async () => (await copyEvents(page)).filter(([n, params]) =>
    n === 'copy_visible' && params.copy_kind === 'register')
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await center()
  await page.waitForTimeout(1150)
  assert.deepEqual(await registrationViews(), [])
  await page.evaluate(() => {
    delete document.visibilityState
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForTimeout(400)
  assert.deepEqual(await registrationViews(), [])
  await page.waitForTimeout(800)
  await button.click()
  await page.locator(invitation).waitFor()
  await page.getByRole('tab', { name: 'MCP' }).click()
  await center()
  await page.waitForTimeout(1150)
  await page.getByRole('tab', { name: 'AgentSkill' }).click()
  await center()
  await page.waitForTimeout(1150)
  assert.deepEqual(await registrationViews(), [
    copyEvent('visible', 'register', 4), copyEvent('visible', 'register', 5)
  ])
  await page.locator('a[href="/getting-started"]:visible').first().click()
  await page.waitForURL(base + 'getting-started')
  await page.locator('.quickstart').waitFor({ state: 'detached' })
  await page.locator('.vp-doc button.copy:visible').first().click()
  await page.waitForFunction(() => window.writes.length === 2)
  assert.deepEqual((await copyEvents(page)).filter(([n]) => n !== 'copy_visible'), [
    copyEvent('attempt', 'register', 4), copyEvent('result', 'register', 4, 'success'),
    copyEvent('attempt', 'code', 1), copyEvent('result', 'code', 1, 'success')
  ])
})

test('copy keeps working when the analytics script throws', async t => {
  const { page } = await setup(t)
  await page.evaluate(() => { window.gtag = () => { throw new Error('blocked') } })
  await page.locator(registerCopy).click()
  await page.locator(invitation).waitFor()
  await page.locator(pageCopy).click()
  await page.waitForFunction(() => window.writes.length === 2)
})

test('missing Clipboard API never counts as confirmed, even if the native UI reports copied', async t => {
  const { page, checkLifetime } = await setup(t)
  await page.evaluate(() => { navigator.clipboard.writeText = undefined })
  await page.locator(pageCopy).click()
  await page.getByText('Try again', { exact: true }).waitFor()
  await page.locator(registerCopy).click()
  await page.locator(registerCopy + '.copied').waitFor()
  assert.deepEqual((await copyEvents(page)).filter(([n]) => n !== 'copy_visible'), [
    copyEvent('attempt', 'page', 'page'), copyEvent('result', 'page', 'page', 'unsupported'),
    copyEvent('attempt', 'register', 4), copyEvent('result', 'register', 4, 'unconfirmed')
  ])
  await checkLifetime(0)
})
