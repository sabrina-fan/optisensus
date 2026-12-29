import { expect, test, type Page, type Route } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const origin = 'http://127.0.0.1:38125'
const evidence = resolve('../../.cache/ui-state-foundation-1229')
const entry = fileURLToPath(new URL('./hypit-lifecycle-entry.tsx', import.meta.url))
let bundle = ''
let fileName = ''

test.beforeAll(async () => {
  mkdirSync(evidence, { recursive: true })
  const source = `
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useHypitRun } from '../app/ic-010/assistant-lab/use-hypit-run.ts'

function App() {
  const [version, setVersion] = useState(1)
  const checked = {
    turnKey: 'turn-1',
    projectId: 'prj-1',
    expectedVersion: version,
    images: { 'rounded.png': 'node-1' },
  }
  const state = useHypitRun({
    workspaceId: 'ws-1',
    projectId: 'prj-1',
    canvasId: 'canvas-1',
    version,
    checked,
  })
  return (
    <main>
      <button type="button" onClick={state.prepare}>预检</button>
      <button type="button" onClick={() => setVersion((value) => value + 1)}>切换版本</button>
      <output data-testid="version">{String(version)}</output>
      <output data-testid="selection">{state.selection?.draft.target ?? ''}</output>
      <output data-testid="busy">{String(state.busy)}</output>
      {state.error ? <p role="alert">{state.error}</p> : null}
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
`
  const result = await build({
    configFile: false,
    envFile: false,
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    oxc: { jsx: { runtime: 'automatic' } },
    plugins: [
      {
        name: 'hypit-lifecycle-entry',
        resolveId: (id) => (id === entry ? id : null),
        load: (id) => (id === entry ? source : null),
      },
    ],
    build: { write: false, rolldownOptions: { input: entry } },
  })
  if (Array.isArray(result) || !('output' in result)) throw Error('Hypit 生命周期样例构建失败')
  const output = result.output.find((item) => item.type === 'chunk')
  if (output?.type !== 'chunk') throw Error('缺少 Hypit 生命周期脚本')
  bundle = output.code
  fileName = output.fileName
})

async function mount(page: Page, prepare: (route: Route) => Promise<void>) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/') {
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module" src="/${fileName}"></script>`,
      })
    }
    if (url.pathname.endsWith('/' + fileName))
      return route.fulfill({ contentType: 'text/javascript', body: bundle })
    if (url.pathname.endsWith('/hypit/builds/prepare')) return prepare(route)
    return route.abort()
  })
  await page.goto(origin)
}

function draft() {
  return {
    draftId: 'draft-1',
    canvasId: 'canvas-1',
    canvasVersion: 1,
    snapshotSha256: 'a'.repeat(64),
    target: '旧工程',
    width: 320,
    height: 180,
    frameRate: 24,
    frameCount: 12,
    durationSeconds: 0.5,
    canSubmit: true,
    blockedCode: null,
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  }
}

test('IC-010 Hypit 切换作用域后丢弃迟到预检回执', async ({ page }) => {
  let release = () => {}
  const gate = new Promise<void>((resolveGate) => {
    release = resolveGate
  })
  let calls = 0
  await mount(page, async (route) => {
    calls += 1
    await gate
    return route.fulfill({ json: { status: 'ok', draft: draft() } })
  })

  await page.getByRole('button', { name: '预检' }).click()
  await expect.poll(() => calls).toBe(1)
  await expect(page.getByTestId('busy')).toHaveText('true')
  await page.getByRole('button', { name: '切换版本' }).click()
  await expect(page.getByTestId('version')).toHaveText('2')
  try {
    await expect(page.getByTestId('busy')).toHaveText('false')
  } finally {
    release()
  }
  await page.waitForTimeout(80)
  await expect(page.getByTestId('selection')).toHaveText('')
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(calls).toBe(1)
  await page.screenshot({ path: resolve(evidence, 'hypit-scope-stale.png'), fullPage: true })
})

test('IC-010 Hypit 同步连续预检只发送一次', async ({ page }) => {
  let release = () => {}
  const gate = new Promise<void>((resolveGate) => {
    release = resolveGate
  })
  let calls = 0
  await mount(page, async (route) => {
    calls += 1
    await gate
    return route.fulfill({ json: { status: 'ok', draft: draft() } })
  })

  await page.getByRole('button', { name: '预检' }).evaluate((button) => {
    const target = button as HTMLButtonElement
    target.click()
    target.click()
  })
  await expect.poll(() => calls).toBe(1)
  await expect(page.getByTestId('busy')).toHaveText('true')
  try {
    await page.waitForTimeout(80)
    expect(calls).toBe(1)
  } finally {
    release()
  }
  await expect(page.getByTestId('busy')).toHaveText('false')
  await expect(page.getByTestId('selection')).toHaveText('旧工程')
})
