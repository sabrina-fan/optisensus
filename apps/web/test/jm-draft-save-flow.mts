import { expect, test, type Page } from '@playwright/test'
import { screenSizes } from './support/ui-ux-block-sizes.mts'

function observeSaves(page: Page) {
  const writes: string[] = []
  const updates: unknown[] = []
  const backups: unknown[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (!path.includes('/jm/tasks') || request.method() === 'GET') return
    if (path.endsWith('/draft')) {
      backups.push(request.postDataJSON())
      return
    }
    const update = /\/jm\/tasks\/[^/]+$/u.test(path)
    if (update) updates.push(request.postDataJSON())
    writes.push(request.method() + ' ' + (update ? 'task' : path.split('/').at(-1)))
  })
  return async () => {
    await test.info().attach('writes', {
      body: JSON.stringify({ writes, updates, backups }),
      contentType: 'application/json',
    })
    expect(writes).toEqual(['POST tasks', 'POST plan', 'PUT tour', 'PUT task', 'PUT task'])
    expect(updates[0]).toMatchObject({
      expectedVersion: 3,
      name: '改名并保存路线',
      prompt_edits: [{ index: 2, text: '保留第二段手稿' }],
    })
    expect(updates[1]).toEqual(updates[0])
    expect(backups.at(-1)).toMatchObject({ pending: false })
  }
}

async function reopen(page: Page) {
  await page.reload()
  await page.getByTestId('narration-task-item').first().click()
}

async function retrySave(page: Page, refresh: boolean) {
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  const prompts = '**/jm/tasks/*/prompts'
  await page.route(
    prompts,
    async (route) => {
      await pending
      await route.continue()
    },
    { times: 1 },
  )
  await page.route('**/jm/tasks/*', (route) => route.fulfill({ status: 503, json: {} }), { times: 1 })
  const save = page.getByTestId('narration-task-save')
  const notice = page.getByTestId('narration-notice')
  try {
    const loading = page.waitForRequest(prompts)
    await save.click()
    await expect(notice).toContainText('路线已保存，任务其他修改未保存')
    await loading
    await expect(page.getByTestId('narration-task-version')).toHaveText('v3')
    if (refresh) {
      await expect(page.getByTestId('narration-draft-status')).toHaveAttribute('data-state', 'backed_up')
      release()
      await reopen(page)
      await expect(notice).toContainText('已恢复未保存的编辑草稿（v3）')
      await expect(page.getByTestId('narration-prompt-text-2')).toHaveValue('保留第二段手稿')
      await expect(page.getByTestId('tour-plan-notes-1')).toHaveValue('第二段先经过门厅')
    }
    await expect(page.getByTestId('narration-task-name')).toHaveValue('改名并保存路线')
    await save.click()
    await expect(page.getByTestId('narration-task-item').filter({ hasText: '改名并保存路线' })).toBeVisible()
    await expect(notice).toHaveText('草稿已保存（v4）')
  } finally {
    release()
  }
}

export async function verifyDraftSave(
  page: Page,
  plan: (page: Page, theme: string) => Promise<void>,
  refresh = false,
) {
  const checkWrites = observeSaves(page)
  await plan(page, 'factory')
  const notes = page.getByTestId('tour-plan-notes-1')
  const segment = page.getByTestId('narration-segment-text-1')
  const original = await segment.inputValue()
  expect(original).toContain('傍晚潮水')
  await notes.fill('第二段先经过门厅')
  const prompt = page.getByTestId('narration-prompt-text-2')
  await prompt.fill('保留第二段手稿')
  await page.getByTestId('narration-task-name').fill('改名并保存路线')
  await retrySave(page, refresh)
  await reopen(page)
  await expect(page.getByTestId('narration-task-version')).toHaveText('v4')
  await expect(page.getByTestId('narration-task-name')).toHaveValue('改名并保存路线')
  await expect(segment).toHaveValue(original)
  await expect(notes).toHaveValue('第二段先经过门厅')
  await expect(prompt).toBeEditable()
  if (!refresh) {
    for await (const { width, colorScheme } of screenSizes(page)) {
      await prompt.scrollIntoViewIfNeeded()
      await page.screenshot({
        path: test.info().outputPath(width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
    }
    await page.setViewportSize({ width: 1180, height: 760 })
  }
  await checkWrites()
  await expect(prompt).toHaveValue('保留第二段手稿')
}
