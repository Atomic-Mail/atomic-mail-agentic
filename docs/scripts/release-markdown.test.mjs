// Run after a VitePress build.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'

test('all generated release pages have matching copyable Markdown', async () => {
  const dir = new URL('../.vitepress/dist/changelog/', import.meta.url)
  const pages = (await readdir(dir)).filter(path => path.endsWith('.html'))
  assert.ok(pages.length > 0)
  for (const page of pages) {
    const version = page.slice(0, -5)
    const md = await readFile(new URL(version + '.md', dir), 'utf8')
    assert.ok(md.startsWith('# ' + version + '\n\nReleased '), page)
    assert.ok(md.split('\n').slice(4).join('\n').trim().length > 0, page)
    assert.doesNotMatch(md, /\$params\.|<!-- @content -->|<ReleaseNav/)
  }
})
