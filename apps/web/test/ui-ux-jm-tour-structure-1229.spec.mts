import { expect, test, type Page } from '@playwright/test'
import { login, withAssistant } from './support/qa-ica-browser.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

const arrange = (page: Page) => page.getByRole('button', { name: '行程安排', exact: true })
async function frames(page: Page, name: string) {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      const dialog = page.getByRole('dialog', { name: '行程安排' })
      await dialog.evaluate(async (el) => {
        el.scrollTop = 0
        await document.fonts.ready
      })
      await page.screenshot({
        path: test.info().outputPath(name + '-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
      console.log(
        name,
        width,
        colorScheme,
        await dialog.evaluate((el) => ({
          width: el.scrollWidth - el.clientWidth,
          height: el.scrollHeight,
          first: el.querySelector('[data-testid="tour-plan-area-0"]')?.getBoundingClientRect().top,
        })),
      )
      expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    }
  }
}
async function plan(page: Page) {
  await page.getByTestId('narration-task-name').fill('滨海度假村 · 大堂、庭院与泳池的傍晚参观路线')
  await page
    .getByTestId('narration-task-script')
    .fill(
      '从酒店大堂出发，沿着庭院小径，经过玻璃花房，再到泳池边。透过木栅栏能看到海湾，落日照亮了沙滩。'.repeat(
        12,
      ),
    )
  const speed = page.getByRole('button', { name: '语速校准与均衡分段', exact: true })
  await speed.click()
  await page.getByTestId('narration-task-speed').fill('2')
  await page.keyboard.press('Escape')
  await clickAndAwait(page, page.getByTestId('narration-task-save'), 'POST', '/jm/tasks', 201)
  await speed.click()
  await clickAndAwait(page, page.getByTestId('narration-plan'), 'POST', '/plan', 200)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('tour-segment-card-6')).toBeAttached()
  return page.getByTestId('narration-task-item').first().getAttribute('data-task-id')
}

test('JM-007 带看长行程 · 切段、机位、备注和路线重开', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const { group, project } = await h.scenario('jm-style', 'jm')
    await login(page, origin, group.account.cookie)
    const url =
      origin + '/workbench/jm/projects/' + project.id + '/narration?workspaceId=' + group.workspaceId
    const traffic: string[] = []
    page.on('request', (r) => {
      const path = new URL(r.url()).pathname
      if (path.includes('/jm/'))
        traffic.push(
          r.method() +
            ' ' +
            path
              .split('/jm/')
              .pop()!
              .replace(/tasks\/[^/]+/u, 'tasks/:id'),
        )
    })
    await page.goto(url + '&kind=tour')
    await expect(page.getByTestId('narration-loading')).toHaveCount(0)
    await arrange(page).press('Enter')
    await page.getByTestId('tour-theme').selectOption('villa')
    await frames(page, 'empty')
    await page.keyboard.press('Escape')
    await expect(arrange(page)).toBeFocused()
    const id = await plan(page)
    await arrange(page).press('Enter')
    await frames(page, 'planned')
    await editStops(page)
    expect(traffic.filter((r) => r.startsWith('PUT'))).toEqual([])
    await saveRoute(page)
    await expect(page.getByTestId('tour-route-version')).toHaveText('路线 v3')
    await page.keyboard.press('Escape')
    await page.goto(url + '&taskId=' + id)
    await arrange(page).press('Enter')
    await stops(page).nth(1).check()
    await expect(page.getByTestId('tour-plan-camera-1')).toHaveValue('selfie')
    await expect(page.getByTestId('tour-plan-outfit-1')).toHaveValue('pool_water')
    await expect(page.getByTestId('tour-plan-notes-1')).toHaveValue('第二段在水中自拍')
    await stops(page).first().check()
    await expect(page.getByTestId('tour-plan-outfit-0')).toHaveValue('pool_water')
    await expect(page.getByTestId('tour-plan-notes-0')).toHaveValue('镜头沿池边向右移动，保留树影')
    await frames(page, 'reopen')
    await page.getByTestId('tour-history-panel').locator('summary').press('Enter')
    await expect(page.getByTestId('tour-route-versions')).toContainText('路线 v3')
    await expect(page.getByTestId('tour-route-versions')).toContainText('路线 v1')
    expect(traffic.filter((r) => r === 'GET tour/catalog')).toHaveLength(2)
    expect(traffic.filter((r) => r === 'GET tasks/:id/tour')).toHaveLength(4)
    await interruptedRead(page, origin)
    console.log(JSON.stringify(traffic))
    expect(traffic.filter((r) => !r.startsWith('GET'))).toEqual([
      'POST tasks',
      'POST tasks/:id/plan',
      'PUT tasks/:id/tour',
      'PUT tasks/:id/tour',
    ])
    expect(h.modelSimulator.requests.filter((r) => r.method === 'POST')).toEqual([])
  })
})

const stops = (page: Page) => page.getByRole('radiogroup', { name: '选择行程段' }).getByRole('radio')
async function editStops(page: Page) {
  const rail = stops(page)
  await expect(rail).toHaveCount(12)
  await expect(page.getByTestId('tour-plan-area-0')).toBeInViewport()
  await rail.last().check()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(rail.last()).toBeChecked()
  await rail.first().check()
  await page.getByTestId('tour-plan-area-0').selectOption('pool_edge')
  await expect(page.getByTestId('tour-plan-camera-0')).toBeDisabled()
  await expect(page.getByTestId('tour-plan-camera-0')).toHaveValue('follow')
  await expect(page.getByTestId('tour-plan-outfit-0')).toHaveValue('base')
  await expect(page.getByTestId('tour-plan-save')).toBeDisabled()
  await expect(page.getByText('当前服装不适用于此区域，请重新选择本段服装。')).toBeVisible()
  await page.getByTestId('tour-plan-notes-0').fill('镜头沿池边向右移动，保留树影')
  await rail.first().press('ArrowRight')
  await expect(rail.nth(1)).toBeFocused()
  await page.getByTestId('tour-plan-outfit-1').selectOption('custom')
  await page.getByTestId('tour-plan-outfit-custom-1').fill('蓝色泳装')
  await page.getByTestId('tour-plan-area-1').selectOption('pool_inside')
  await expect(page.getByTestId('tour-plan-outfit-1')).toHaveValue('custom')
  await expect(page.getByTestId('tour-plan-outfit-custom-1')).toHaveValue('蓝色泳装')
  await expect(page.getByTestId('tour-plan-camera-1')).toBeDisabled()
  await page.getByTestId('tour-plan-notes-1').fill('第二段在水中自拍')
  await page.getByTestId('tour-plan-outfit-1').selectOption('pool_water')
  await expect(page.getByTestId('tour-plan-save')).toBeDisabled()
  await rail.first().check()
  await page.getByTestId('tour-plan-area-0').scrollIntoViewIfNeeded()
  await page.screenshot({ path: test.info().outputPath('notes.png') })
  await page.getByTestId('tour-plan-outfit-0').selectOption('pool_water')
  await expect(page.getByTestId('tour-plan-save')).toBeEnabled()
}
async function saveRoute(page: Page) {
  await page.getByText('段落动线与连贯方式', { exact: true }).click()
  await page.getByTestId('tour-plan-cut-policy-0').selectOption('long_action')
  await clickAndAwait(page, page.getByTestId('tour-plan-save'), 'PUT', '/tour', 400)
  await expect(page.getByTestId('tour-plan-notes-0')).toHaveValue('镜头沿池边向右移动，保留树影')
  await page.getByTestId('tour-plan-cut-policy-0').selectOption('continuous')
  await stops(page).nth(1).check()
  await expect(page.getByTestId('tour-plan-notes-1')).toHaveValue('第二段在水中自拍')
  await clickAndAwait(page, page.getByTestId('tour-plan-save'), 'PUT', '/tour', 200)
}

async function interruptedRead(page: Page, origin: string) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    origin + '/**/tour?history=summary',
    async (route) => {
      await gate
      await route.fulfill({ status: 503, json: { message: '暂时无法读取行程' } })
    },
    { times: 1 },
  )
  try {
    await page.reload()
    await arrange(page).press('Enter')
    await expect(page.getByTestId('tour-detail-loading')).toBeVisible()
    await expect(page.getByTestId('tour-plan-save')).toBeDisabled()
  } finally {
    release()
  }
  await expect(page.getByTestId('tour-detail-error')).toBeVisible()
  await expect(page.getByTestId('tour-plan-save')).toBeDisabled()
  await page.screenshot({ path: test.info().outputPath('error.png') })
  await page.reload()
  await arrange(page).press('Enter')
  await expect(page.getByTestId('tour-plan-notes-0')).toHaveValue('镜头沿池边向右移动，保留树影')
  await expect(page.getByTestId('tour-plan-save')).toBeEnabled()
}
