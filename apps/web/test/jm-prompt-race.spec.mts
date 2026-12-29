import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { configureSegmentReviewBudgets } from './support/jm-001-narration-web-fixtures.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import {
  seedGenerationWebProfiles,
  seedGenerationWebUsage,
  type GenerationEnvelope,
} from './support/jm-010-generation-web-flow.mts'
import {
  openNarrationGenerationFlow,
  submitFirstNarrationSegment,
  extractTailFrameForSecondSegment,
  submitSecondNarrationSegment,
} from './support/jm-010-generation-web-steps.mts'
import { videoBill } from './support/jm-cny-gateway.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

function gate<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { resolve, promise }
}

const custom = '替换提示：第二段更换口播画面并重新生成。'
async function editBeforeRefresh(page: Page, s: NarrationWebServices, id: string) {
  const field = page.getByTestId('narration-prompt-text-2')
  const version = page.getByTestId('narration-task-version')
  let confirmed = false
  page.on('response', (r) => {
    if (r.url().endsWith('/segments/1/confirm') && r.status() === 200) confirmed = true
  })
  const held = gate<number>()
  const release = gate<void>()
  await page.route('**/tasks/' + id, async (route) => {
    if (!confirmed || route.request().method() !== 'GET') return route.continue()
    confirmed = false
    const response = await route.fetch()
    const { task } = (await response.json()) as { task: { version: number } }
    held.resolve(task.version)
    await release.promise
    await route.fulfill({ response })
  })
  const second = submitSecondNarrationSegment(page, s, id)
  const next = await Promise.race([held.promise, second.then(() => held.promise)])
  const read = gate<void>()
  await page.route(
    '**/tasks/' + id + '/prompts',
    async (route) => {
      await read.promise
      await route.continue()
    },
    { times: 1 },
  )
  try {
    await expect(version).toHaveText('v' + (next - 1))
    await field.fill(custom)
    await expect(field).toHaveValue(custom)
    await field.screenshot({ path: test.info().outputPath('typed.png') })
  } finally {
    release.resolve()
  }
  await second
  await expect(version).toHaveText('v' + next)
  try {
    await page.getByTestId('narration-task-save').click()
    await expect(page.getByTestId('narration-notice')).toContainText('提示词修改尚未与当前版本核对')
  } finally {
    read.resolve()
  }
  await expect(field).toBeEnabled()
  await expect(field).toHaveValue(custom)
  await field.screenshot({ path: test.info().outputPath('after-refresh.png') })
  return next
}
async function replace(page: Page, next: number) {
  const saved = await clickAndAwait(page, page.getByTestId('narration-prompts-save'), 'PUT', '/prompts', 200)
  const body = saved.request().postDataJSON() as { expectedVersion: number; edits: unknown[] }
  const { task } = (await saved.json()) as { task: { version: number } }
  const panel = page.getByTestId('narration-generation-panel')
  await expect(panel).toHaveAttribute('data-task-version', String(task.version))
  const res = await clickAndAwait(
    page,
    page.getByTestId('narration-generation-replace-2'),
    'POST',
    '/generation/replace',
    200,
  )
  const { attempt } = (await res.json()) as GenerationEnvelope
  console.log(JSON.stringify({ body, version: task.version, prompt: attempt?.prompt.slice(0, 38) }))
  expect(body.expectedVersion).toBe(next)
  expect(body.edits).toEqual([{ index: 2, text: custom }])
  expect(attempt?.prompt).toBe(custom)
  await expect(page.getByTestId('narration-prompt-text-2')).toHaveValue(custom)
}
test('JM-010 第二段确认回读前已手改，保存和单段替换均使用新提示词', async ({ page }) => {
  const s = await startNarrationWebServices({
    bill: videoBill(),
    media: true,
    partSizeBytes: 16384,
    screenshotDir: test.info().outputPath('screens'),
  })
  const blocked: string[] = []
  const writes: string[] = []
  try {
    await blockExternal(page, s.webBase, blocked, [s.assetsBase])
    await configureSegmentReviewBudgets(s)
    seedGenerationWebProfiles(s)
    await seedGenerationWebUsage(s)
    const id = await openNarrationGenerationFlow(page, s)
    const panel = page.getByTestId('narration-generation-panel')
    const first = await submitFirstNarrationSegment(page, s, id, panel)
    await extractTailFrameForSecondSegment(page, s, id, panel, first)
    page.on('request', (r) => {
      const path = new URL(r.url()).pathname
      if (r.method() === 'PUT' && path.endsWith('/' + id)) writes.push('PUT task')
      if (r.method() !== 'GET' && /\/(prompts|replace|submit)$/u.test(path))
        writes.push(r.method() + ' ' + path.split('/').pop())
    })
    const next = await editBeforeRefresh(page, s, id)
    await replace(page, next)
    expect(writes).toEqual(['POST submit', 'PUT prompts', 'POST replace'])
    expect(blocked).toEqual([])
  } finally {
    console.log({ writes, blocked })
    await s.close()
  }
})
