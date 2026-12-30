import { expect, type Page, type TestInfo } from '@playwright/test'

export async function expectSelection(page: Page, text: string) {
  const stage = page.getByTestId('director-stage')
  await expect(stage.locator('header').getByText(text, { exact: true })).toBeVisible()
  await expect(
    stage.getByRole('complementary', { name: '场景与素材' }).getByText(text, { exact: true }),
  ).toBeVisible()
}

async function members(page: Page) {
  return page
    .getByTestId('director-edit-object')
    .locator('option')
    .evaluateAll((options) =>
      options.map((o) => (o as HTMLOptionElement).value).filter((id) => id.startsWith('crowd_')),
    )
}

async function adjust(page: Page, reopen: () => Promise<void>) {
  const by = (key: string) => page.getByTestId('director-' + key)
  const [first, second] = await members(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(by('body')).toHaveValue('broad')
  await expect(by('pose')).toHaveValue('wave')
  await expect(by('scale-y')).toHaveValue('1.1')
  await page.getByLabel('平移 X').fill('2')
  await button('移动所选').click()
  await page.getByLabel('批量朝向').fill('45')
  await button('应用朝向').click()
  await page.getByLabel('批量姿势').selectOption('t')
  await button('应用姿势').click()
  await expect(by('position-x')).toHaveValue('0.8')
  await expect(by('pose')).toHaveValue('t')
  await expect(by('rotation-y')).toHaveValue('45')
  await by('edit-object').selectOption(first!)
  await by('joint-angle').fill('32')
  await by('rotation-y').fill('10')
  await reopen()
  await by('edit-object').selectOption(first!)
  await expect(by('joint-angle')).toHaveValue('32')
  await expect(by('rotation-y')).toHaveValue('10')
  await by('edit-object').selectOption(second!)
  await expect(by('position-x')).toHaveValue('2')
  await expect(by('rotation-y')).toHaveValue('45')
  await expect(by('pose')).toHaveValue('t')
  await expect(by('joint-angle')).toHaveValue('0')
  await by('object-' + first)
    .getByRole('button')
    .click()
  await expectSelection(page, '已选 9 项')
}

async function sample(page: Page) {
  const result: string[][] = []
  for (const id of await members(page)) {
    await page.getByTestId('director-edit-object').selectOption(id)
    result.push(
      await Promise.all(
        ['body', 'pose', 'scale-y'].map((key) => page.getByTestId('director-' + key).inputValue()),
      ),
    )
  }
  return result
}

async function createArray(page: Page, scenario: string) {
  const field = (name: string) => page.getByLabel(name, { exact: true })
  await page.getByRole('button', { name: '添加群众阵列' }).click()
  if (scenario === '整组与单人') {
    await field('群众体型').selectOption('broad', { timeout: 3000 })
    await field('群众姿势').selectOption('wave')
    await field('身高倍率').fill('1.1')
  } else if (scenario === '随机结果') {
    for (const key of ['体型', '身高', '姿势']) await field('随机' + key).check({ timeout: 3000 })
  } else {
    await field('群众行数').fill('10')
    await field('群众列数').fill('12')
    await page.getByTestId('camera-position-z').fill('23')
    await page.getByTestId('camera-position-y').fill('12')
    await page.getByTestId('camera-rotation-x').fill('-28')
  }
  await page.getByRole('button', { name: '确认添加群众' }).click()
}

async function checkDrag(page: Page, info: TestInfo) {
  const canvas = page.getByTestId('director-stage-canvas')
  await page.getByTestId('director-view-camera').click()
  await canvas.scrollIntoViewIfNeeded()
  const box = await canvas.boundingBox()
  if (!box) throw new Error('群众阵列画布不可见')
  const x = Math.floor(box.x + box.width / 2)
  const y = Math.floor(box.y + box.height / 2)
  const pixels = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())
  const before = await pixels()
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 18, y + 6)
  await canvas.screenshot({ path: info.outputPath('drag.png') })
  expect((await pixels()) !== before).toBe(true)
  await page.mouse.move(x, y)
  await page.mouse.up()
  await canvas.screenshot({ path: info.outputPath('released.png') })
  expect((await pixels()) === before).toBe(true)
}

export async function checkCrowd(page: Page, scenario: string, reopen: () => Promise<void>, info: TestInfo) {
  const by = (key: string) => page.getByTestId('director-' + key)
  await createArray(page, scenario)
  const ids = await members(page)
  expect(new Set(ids).size).toBe(scenario === '近上限' ? 120 : 9)
  const before = scenario === '随机结果' ? await sample(page) : []
  if (before.length)
    for (const i of [0, 1, 2]) expect(new Set(before.map((row) => row[i])).size).toBeGreaterThan(1)
  if (scenario === '整组与单人') await adjust(page, reopen)
  else await reopen()
  expect(await members(page)).toEqual(ids)
  if (scenario === '近上限') {
    await checkDrag(page, info)
    await by('edit-object').selectOption(ids[0]!)
    await expect(by('position-x')).toHaveValue('-6.6')
    await by('joint-angle').fill('24')
    await by('edit-object').selectOption(ids[1]!)
    await expect(by('position-x')).toHaveValue('-5.4')
    await expect(by('joint-angle')).toHaveValue('0')
    await by('object-' + ids[0])
      .getByRole('button')
      .click()
    await expectSelection(page, '已选 120 项')
  }
  await by('add-camera').click()
  await by('camera-cam_1').click()
  await by('stage-canvas').screenshot({ path: info.outputPath('crowd.png') })
  await by('capture').click()
  await expect(by('capture-status')).toHaveAttribute('data-state', 'ok')
  if (before.length) expect(await sample(page)).toEqual(before)
}

export async function checkCrowdAutosave(page: Page, count: number) {
  const by = (key: string) => page.getByTestId('director-' + key)
  const field = (name: string) => page.getByLabel(name, { exact: true })
  await page.getByRole('button', { name: '添加群众阵列' }).click()
  const confirm = page.getByRole('button', { name: '确认添加群众' })
  await field('排列方式').selectOption({ label: '队列' })
  for (const value of ['0', '-1', '1.5', '128']) {
    await field('群众人数').fill(value)
    await expect(confirm).toBeDisabled()
    await expect(page.getByTestId('crowd-error')).toBeVisible()
  }
  await field('群众人数').fill('127')
  await expect(page.getByTestId('crowd-preview').locator('circle')).toHaveCount(127)
  await expect(confirm).toBeEnabled()
  await field('排列方式').selectOption({ label: '矩形' })
  await field('群众行数').fill(count === 6 ? '2' : '10')
  await field('群众列数').fill(count === 6 ? '3' : '12')
  for (const key of ['体型', '身高', '姿势']) await field('随机' + key).check()
  await confirm.click()
  const ids = await members(page)
  expect(new Set(ids).size).toBe(count)
  const initial = await sampleEnds(page, ids)
  await by('edit-object').selectOption(ids[0]!)
  await by('joint-angle').fill('24')
  const before = await sampleEnds(page, ids)
  expect(before.slice(1)).toEqual(initial.slice(1))
  expect(before[0]?.[0]).toBe('24')
  await expect(by('save-status')).toContainText('已保存')
  await by('close').click()
  await page.reload()
  await page.getByTestId('canvas-director-director-1').click()
  await expect(by('stage')).toHaveAttribute('data-ready', 'true')
  expect(await members(page)).toEqual(ids)
  await by('add-camera').click()
  await by('camera-cam_1').click()
  expect(await sampleEnds(page, ids)).toEqual(before)
  await expect(by('capture')).toBeDisabled()
}

async function sampleEnds(page: Page, ids: string[]) {
  const by = (key: string) => page.getByTestId('director-' + key)
  const result = []
  for (const id of [ids[0]!, ids[1]!, ids.at(-1)!]) {
    await by('edit-object').selectOption(id)
    result.push(
      await Promise.all(
        ['joint-angle', 'body', 'pose', 'scale-y', 'position-x', 'position-z'].map((key) =>
          by(key).inputValue(),
        ),
      ),
    )
  }
  return result
}
