import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { build } from 'vite'
import { createNarrationApi, openNarrationSession } from '../lib/narration-api.ts'
import { sha256HexOf } from '../lib/upload-stream.ts'
import { writeResult } from './support/jm-007-tour-model-fixtures.mts'

const actor = sha256HexOf(new TextEncoder().encode('alice'))
const task = writeResult().task
const original = globalThis.fetch
test.afterEach(() => {
  globalThis.fetch = original
})

test('非法授权用途不能升级为下载', async () => {
  const requests: unknown[] = []
  globalThis.fetch = async (url) => {
    requests.push(url)
    return Response.error()
  }
  const api = createNarrationApi('w', task.projectId)
  await expect(api.readGrant(task.id, 'final', 'transfer' as 'download')).rejects.toThrow()
  expect(requests).toEqual([])
})

for (const change of ['before', 'during', 'never']) {
  test('真实剪辑稿导出前后核验账号 ' + change, async () => {
    const session = openNarrationSession('w', task.projectId, actor, () => {})
    const api = createNarrationApi('w', task.projectId)
    let exports = 0
    let checks = 0
    globalThis.fetch = async (url) => {
      if (url === '/api/workbench') {
        checks++
        const changed = change === 'before' || (change === 'during' && exports > 0)
        return Response.json({ user: { id: changed ? 'bob' : 'alice' } })
      }
      expect(url).toMatch(/\/edit-script$/u)
      exports++
      const schema = 'jm.edit-script.export.v1'
      return Response.json({
        status: 'ok',
        file_name: '稿件.json',
        schema_version: schema,
        export: {
          schema_version: schema,
          task_id: task.id,
          task_version: task.version,
          round: { number: 1, key: 'r1' },
          planned_segments: [],
          history: [],
        },
      })
    }
    try {
      if (change === 'never')
        await expect(api.editScript(task)).resolves.toMatchObject({ fileName: '稿件.json' })
      else await expect(api.editScript(task)).rejects.toThrow()
      expect(exports).toBe(change === 'before' ? 0 : 1)
      expect(checks).toBe(change === 'before' ? 1 : 2)
    } finally {
      session.release()
    }
  })
}

async function browserEntry() {
  const entry = fileURLToPath(new URL('../lib/business-api/jm.ts', import.meta.url))
  const output = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'error',
    build: { write: false, lib: { entry, name: 'jm', formats: ['iife'] } },
  })
  const bundle = (Array.isArray(output) ? output : [output])
    .flatMap((result) => ('output' in result ? result.output : []))
    .find((item) => item.type === 'chunk' && item.isEntry)
  if (bundle?.type !== 'chunk') throw new Error('缺少 JM 入口')
  return bundle.code
}

test('浏览器解绑后新工厂不能降级为无会话写入', async ({ page }) => {
  const writes: string[] = []
  await page.route('**/*', (route) => {
    if (route.request().method() === 'POST') writes.push(route.request().url())
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
  })
  await page.goto('http://127.0.0.1/')
  await page.addScriptTag({ content: await browserEntry() })
  await page.evaluate(async (fingerprint) => {
    const { narration, form } = (window as unknown as { jm: typeof import('../lib/business-api/jm.ts') }).jm
    narration.openNarrationSession('w', 'p', fingerprint, () => {}).release()
    const api = narration.createNarrationApi('w', 'p')
    await api.save(null, { ...form.emptyNarrationForm(), name: '合成' }, []).catch(() => undefined)
  }, actor)
  expect(writes).toEqual([])
})

test('JM-007 同标签刷新不重发，用户重试时沿用原键，读取最新可见版', async ({ page }) => {
  const code = await browserEntry()
  const keys: string[] = []
  await page.route('**/*', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== 'http://127.0.0.1') return route.abort()
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
    if (url.pathname === '/api/workbench') return route.fulfill({ json: { user: { id: 'alice' } } })
    if (request.method() !== 'POST' || !url.pathname.endsWith('/jm/tasks')) return route.abort()
    keys.push((request.postDataJSON() as { idempotencyKey: string }).idempotencyKey)
    if (keys.length === 1) return route.abort('connectionreset')
    return route.fulfill({ status: 201, json: { status: 'ok', task: { ...task, version: 7 } } })
  })
  const submit = () =>
    page.evaluate(
      async ({ fingerprint, project }) => {
        const { narration, form } = (window as unknown as { jm: typeof import('../lib/business-api/jm.ts') })
          .jm
        const session = narration.openNarrationSession('w', project, fingerprint, () => {})
        try {
          const draft = {
            ...form.emptyNarrationForm(),
            kind: 'tour' as const,
            name: '合成带看',
            script: '样例文案',
          }
          const saved = await narration.createNarrationApi('w', project).save(null, draft, [])
          return saved.version
        } finally {
          session.release()
        }
      },
      { fingerprint: actor, project: task.projectId },
    )
  await page.goto('http://127.0.0.1/')
  await page.addScriptTag({ content: code })
  await expect(submit()).rejects.toThrow()
  expect(keys).toHaveLength(1)
  await page.reload()
  await page.addScriptTag({ content: code })
  expect(keys).toHaveLength(1)
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toMatch(/合成带看|样例文案|alice/u)
  expect(await submit()).toBe(7)
  expect(keys[0]).toMatch(/^[A-Za-z0-9_-]{16,96}$/u)
  expect(keys).toEqual([keys[0], keys[0]])
})
