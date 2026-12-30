import { test, expect } from '@playwright/test'

test('JM-001 离线侧栏按创建日分组，保留原索引、文案和折叠选择', async ({ page }) => {
  const requests: string[] = []
  await page.route(/^https?:/, (route) => {
    requests.push(route.request().url())
    return route.abort()
  })
  await page.addInitScript(() => {
    const tasks = [
      { name: '清晨', createdAt: '2026-04-09T23:00:00-08:00', updatedAt: '2026-04-11', text: '清晨原稿' },
      { name: '黄昏', updatedAt: '2026-04-10', text: '黄昏原稿' },
      { name: '夜色', createdAt: '2026-04-10', text: '夜色原稿' },
    ]
    sessionStorage.setItem('optisensus:jmTasks', JSON.stringify(tasks))
  })
  await page.goto(new URL('../../../docs/prototypes/redesign/jm.html', import.meta.url).href)
  const groups = page.locator('#taskList button[aria-expanded]')
  await expect(groups).toHaveCount(2)
  await expect(groups.first()).toContainText('2026-04-10')
  await expect(groups.last()).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('.task-item:visible b')).toHaveText(['黄昏', '夜色'])
  await groups.last().click()
  await expect(page.locator('.task-item[aria-current]')).toContainText('清晨')
  await page.locator('[data-task="2"]').click()
  const script = page.locator('#script')
  await expect(script).toHaveValue('夜色原稿')
  await script.fill('未保存 777')
  await page.getByRole('button', { name: '全部折叠任务' }).click()
  await expect(page.locator('.task-item:visible')).toHaveCount(0)
  await expect(script).toHaveValue('未保存 777')
  await page.reload()
  await page.getByRole('button', { name: '全部展开任务' }).click()
  await page.reload()
  await expect(page.locator('.task-item:visible')).toHaveCount(3)
  await page.locator('.jm-side').screenshot({ path: '../../.cache/jm/groups-html.png' })
  expect(requests).toEqual([])
})
