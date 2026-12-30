import { assertFieldReplay } from './support/field-replay.mts'
import type { NarrationUpdatePayload } from '../lib/narration-types.ts'
import { expect, test, type Page } from '@playwright/test'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import {
  applyJm015Library,
  createJm015Task,
  getJm015Task,
  getJm015Prompts,
  jm015DraftStatus,
  openJm015Task,
  openJm015Workspace,
  saveJm015Task,
  waitJm015DraftBackup,
} from './support/jm-015-web-flow.mts'

const line = '第七段沿着步道向前走。'
const prompt = '第二段换成清晨的光线。'
async function backup(page: Page, s: NarrationWebServices) {
  const segments = Array.from({ length: 7 }, (_, i) => ({
    index: i + 1,
    text: '沿着步道观察第' + (i + 1) + '处风景。',
    duration: 5,
  }))
  const original = await createJm015Task(s, {
    script: segments.map((r) => r.text).join(''),
    segments,
    speed: 4,
    budget_cny: { currency: 'CNY', amount: '100' },
  })
  const task = await applyJm015Library(s, original.id, s.authorizedLibraryId)
  const { blocked } = await openJm015Workspace(page, s)
  await openJm015Task(page, task.id)
  await waitJm015DraftBackup(page, task.id, () => page.getByTestId('narration-prompt-text-2').fill(prompt))
  await waitJm015DraftBackup(page, task.id, () => page.getByLabel('分镜 07 台词').fill(line))
  return { task, blocked }
}

async function saveAndReadRequest(page: Page, taskId: string) {
  const [request] = await Promise.all([
    page.waitForRequest(
      (r) => r.method() === 'PUT' && new URL(r.url()).pathname.endsWith('/jm/tasks/' + taskId),
    ),
    saveJm015Task(page, taskId),
  ])
  return request.postDataJSON() as NarrationUpdatePayload
}

test('JM-015 恢复第七段与手改提示词，核对完成才可显式保存一次', async ({ page }) => {
  const s = await startNarrationWebServices({ screenshotDir: test.info().outputPath('screens') })
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  try {
    const { task, blocked } = await backup(page, s)
    await page.reload()
    const writes: string[] = []
    page.on('request', (r) => {
      const path = new URL(r.url()).pathname
      if (r.method() !== 'GET' && path.includes('/jm/tasks/') && !path.endsWith('/draft'))
        writes.push(r.method() + ' ' + path.split('/').pop())
    })
    await page.route(
      '**/tasks/' + task.id + '/prompts',
      async (route) => {
        await gate
        await route.continue()
      },
      { times: 1 },
    )
    await openJm015Task(page, task.id)
    await expect(jm015DraftStatus(page)).toHaveAttribute('data-state', 'restored')
    await expect(page.getByLabel('分镜 07 台词')).toHaveValue(line)
    const save = page.getByTestId('narration-task-save')
    await save.scrollIntoViewIfNeeded()
    await page.screenshot({ path: test.info().outputPath('restoring.png') })
    await expect(save).toBeDisabled()
    await expect(save).toContainText('核对提示词')
    release()
    await expect(save).toBeEnabled()
    await expect(page.getByTestId('narration-prompt-text-2')).toHaveValue(prompt)
    expect(writes).toEqual([])
    const edited = await page.getByLabel('分镜 07 台词').inputValue()
    const request = await saveAndReadRequest(page, task.id)
    expect(request.expectedVersion).toBe(task.version)
    expect(request.prompt_edits).toContainEqual({ index: 2, text: prompt })
    await expect(jm015DraftStatus(page)).toHaveAttribute('data-state', 'saved')
    const stored = await getJm015Task(s, task.id)
    expect(stored.version).toBe(task.version + 1)
    assertFieldReplay(task.segments[6]?.text, line, {
      edited,
      request: request.segments?.[6]?.text,
      stored: stored.segments[6]?.text,
    })
    const data = (await getJm015Prompts(s, task.id)) as { segments: { prompt_override: string | null }[] }
    expect(data.segments[1]?.prompt_override).toBe(prompt)
    expect(writes).toEqual(['PUT ' + task.id])
    expect(s.simulator.operations).toHaveLength(0)
    expect(blocked).toEqual([])
    await page.screenshot({ path: test.info().outputPath('saved.png') })
  } finally {
    release()
    await s.close()
  }
})

test('JM-015 提示词读取失败可重试，重试不自动保存或派单', async ({ page }) => {
  const s = await startNarrationWebServices({ screenshotDir: test.info().outputPath('screens') })
  try {
    const { task, blocked } = await backup(page, s)
    await page.reload()
    await page.route(
      '**/tasks/' + task.id + '/prompts',
      (route) => route.fulfill({ status: 503, json: { code: 'UNAVAILABLE', message: '服务暂不可用' } }),
      { times: 1 },
    )
    await openJm015Task(page, task.id)
    const save = page.getByTestId('narration-task-save')
    const retry = page.getByRole('button', { name: '重试核对提示词' })
    await expect(retry).toBeVisible()
    await expect(save).toBeDisabled()
    await retry.scrollIntoViewIfNeeded()
    await page.screenshot({ path: test.info().outputPath('retry.png') })
    await retry.press('Enter')
    await expect(save).toBeEnabled()
    await expect(page.getByLabel('分镜 07 台词')).toHaveValue(line)
    await expect(page.getByTestId('narration-prompt-text-2')).toHaveValue(prompt)
    expect((await getJm015Task(s, task.id)).version).toBe(task.version)
    expect(s.simulator.operations).toHaveLength(0)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
