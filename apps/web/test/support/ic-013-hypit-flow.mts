import { expect, type Page, type Route } from '@playwright/test'
import { resolve } from 'node:path'
import type { PopostDetail, PopostSpec } from '../../lib/popost-types.ts'
import { hypitPopostHandoffKey } from '../../lib/hypit-popost-handoff.ts'
import { root } from './identity-fixtures.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
} from './permissions-web-api.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'
import type { Capture } from './ic-013-hypit-routes.mts'

const CUTS = resolve(root, 'apps/web/public/ic-013/fixtures/cuts.mp4')
const CFR25 = resolve(root, 'apps/web/public/ic-013/fixtures/cfr25.mp4')
const evidence = resolve(root, process.env.IC013_SCREENSHOT_DIR ?? '.scratch/delivery/evidence/ic-013')
const SCREENSHOT = resolve(evidence, 'integration-recovery.png')
export async function openHypit(
  page: Page,
  apiBase: string,
  webBase: string,
  email: string,
  workspaceName: string,
) {
  const owner = await createSessionAccount(apiBase, email, '复刻测试')
  const workspace = await createWorkspace(apiBase, email, workspaceName)
  await grantEntitlement(apiBase, owner.cookie, workspace, 'ic')
  await createProject(apiBase, owner.cookie, workspace, 'ic', '海岸短片')
  await page.goto(webBase + '/login')
  await page.getByTestId('login-email').fill(email)
  await page.getByTestId('login-password').fill(permissionPasswords.changed)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await page.goto(webBase + '/workbench/ic?workspaceId=' + workspace)
  await page.getByText('更多创作').click()
  await page.getByRole('link', { name: 'Hypit 视频复刻' }).click()
  await expect(page.getByLabel('上传视频')).toBeEnabled()
}

export async function choosePersonalSource(page: Page): Promise<void> {
  await page.getByLabel('上传视频').setInputFiles(CUTS)
  await expect(page.getByRole('status')).toContainText('已导入原片')
  await page.getByLabel('搜索素材').fill('beach')
  const personal = page.getByTestId('hypit-personal-asset-personal-video-1')
  await expect(personal).toBeVisible()
  await personal.click()
  await expect(page.getByRole('status')).toContainText('已复制个人视频')
  await expect(page.getByLabel('上传视频')).toBeEnabled()
}

export async function analyzeWithStop(page: Page, capture: Capture): Promise<void> {
  const languages = await page.getByLabel('语音转写').locator('option').allTextContents()
  expect(languages).toEqual(['关闭', '中文', '英语', '日语', '韩语', '西班牙语'])
  await page.getByLabel('改编目标').fill('换成海边场景')
  await page.getByLabel('目标时长（秒）').fill('9')
  await page.getByRole('button', { name: '生成复刻方案' }).click()
  await expect(page.getByText('正在分析原片…')).toBeVisible()
  await page.getByRole('button', { name: '停止分析' }).click()
  await expect(page.getByRole('status')).toContainText('已停止等待分析')
  await expect(page.getByRole('button', { name: '继续分析' })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: '继续分析' }).click()
  await expect(page.getByLabel('复刻提示词')).toBeVisible()
  expect(capture.analyze).toHaveLength(2)
  expect(capture.analyze[0]).toMatchObject({ targetSeconds: 9, language: 'zh' })
  expect(capture.analyze[0]).not.toHaveProperty('seconds')
  expect(capture.analyze[0]?.speechVersion).toBeGreaterThan(0)
  expect(capture.analyze[1]?.speechVersion).toBe(capture.analyze[0]?.speechVersion)
  expect(capture.analyze[1]?.run).toBe(capture.analyze[0]?.run)
}

export async function startAndStopGeneration(page: Page, capture: Capture): Promise<void> {
  await page.getByLabel('视频模型').selectOption('hypit-video-b')
  await page.getByLabel('画面比例').selectOption('9:16')
  await page.getByLabel('使用原片作为参考视频').check()
  await page.getByRole('button', { name: '生成视频' }).click()
  await confirmUnknown(page)
  await expect(page.getByRole('button', { name: '停止查询' })).toBeVisible()
  await page.getByRole('button', { name: '停止查询' }).click()
  await expect(page.getByRole('status')).toContainText('停止查询不会取消服务端生成')
  await expect(page.getByRole('button', { name: '继续查询' })).toBeVisible()
  await expect(page.getByRole('button', { name: '不再跟踪' })).toBeVisible()
  expect(capture.generate).toHaveLength(1)
  expect(capture.generate[0]).toMatchObject({
    profileKey: 'hypit-video-b',
    aspectRatio: '9:16',
    parameters: { duration: '5' },
    references: [{ role: 'video_reference' }],
  })
}

export async function verifyTimedOutSubmitRecovery(page: Page, capture: Capture): Promise<void> {
  await page.getByLabel('上传视频').setInputFiles(CUTS)
  await expect(page.getByRole('status')).toContainText('已导入原片')
  await page.getByRole('button', { name: '生成复刻方案' }).click()
  await expect(page.getByLabel('复刻提示词')).toBeVisible()
  await page.getByRole('button', { name: '生成视频' }).click()
  await confirmUnknown(page)
  await expect(page.getByRole('status')).toContainText('视频提交超时')
  await expect(page.getByText('任务状态 · submitting')).toBeVisible()
  expect(capture.generate).toHaveLength(1)
  const originalKey = capture.generate[0]?.idempotencyKey
  expect(typeof originalKey).toBe('string')
  await page.reload()
  const resume = page.getByRole('button', { name: '继续查询' })
  await expect(resume).toBeEnabled()
  await resume.click()
  await expect(page.getByRole('button', { name: '停止查询' })).toBeVisible()
  expect(capture.generate).toHaveLength(1)
  expect(capture.recovered).toEqual({ operation: 'media.generate', idempotencyKey: originalKey })
  await page.getByRole('button', { name: '停止查询' }).click()
}

export async function verifyTerminalAnalysisReset(page: Page, capture: Capture): Promise<void> {
  await page.getByLabel('上传视频').setInputFiles(CUTS)
  await page.getByRole('button', { name: '生成复刻方案' }).click()
  await expect(page.getByRole('status')).toContainText('分析明确失败')
  const retry = page.getByRole('button', { name: '生成复刻方案' })
  await expect(retry).toBeVisible()
  expect(capture.analyze).toHaveLength(1)
  await retry.click()
  await expect(page.getByLabel('复刻提示词')).toBeVisible()
  expect(capture.analyze).toHaveLength(2)
  expect(capture.analyze[1]?.run).not.toBe(capture.analyze[0]?.run)
}

export async function resumeCompareAndCapture(page: Page): Promise<void> {
  await page.reload()
  await expect(page.getByRole('button', { name: '继续查询' })).toBeVisible()
  await page.getByRole('button', { name: '继续查询' }).click()
  await expect(page.getByRole('button', { name: '下载成片' })).toBeVisible()
  await expect(page.getByTestId('hypit-source-video')).toBeVisible()
  await expect(page.getByTestId('hypit-result-video')).toBeVisible()
  await page.getByRole('button', { name: '查看原片' }).click()
  await expect(page.getByTestId('hypit-result-video')).toHaveCount(0)
  await expect(page.getByTestId('hypit-source-video')).toBeVisible()
  await page.getByRole('button', { name: '对比成片' }).click()
  await expect(page.getByTestId('hypit-result-video')).toBeVisible()
  await page.screenshot({ path: SCREENSHOT, fullPage: true })
}

export async function verifyTaskResetAndForget(page: Page): Promise<void> {
  await page.getByLabel('复刻提示词').fill('新的镜头提示词')
  await expect(page.getByText(/任务状态/)).toHaveCount(0)
  await expect(page.getByTestId('hypit-result-video')).toHaveCount(0)
  await page.getByLabel('视频模型').selectOption('hypit-video-a')
  await expect(page.getByLabel('成片时长（秒）')).toHaveValue('4')
  await page.getByLabel('视频模型').selectOption('hypit-video-b')
  await expect(page.getByLabel('成片时长（秒）')).toHaveValue('5')
  await page.getByRole('button', { name: '生成视频' }).click()
  await confirmUnknown(page)
  await page.getByRole('button', { name: '停止查询' }).click()
  await page.getByRole('button', { name: '不再跟踪' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('不再跟踪这条任务？')
  await expect(dialog).toContainText('服务端仍会继续生成，本页将不再保留任务进度。')
  await dialog.getByRole('button', { name: '保留任务' }).click()
  await expect(page.getByText('任务状态 · pending')).toBeVisible()
  await page.getByRole('button', { name: '不再跟踪' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: '不再跟踪' }).click()
  await expect(page.getByText(/任务状态/)).toHaveCount(0)
}

export async function verifyReplaceAndRemove(page: Page): Promise<void> {
  await page.getByLabel('上传视频').setInputFiles(CFR25)
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('更换参考片？')
  await expect(dialog).toContainText('这会清除本页的当前复刻方案和成片预览。已保存的画布不受影响。')
  await expect(page.getByLabel('上传视频')).toBeDisabled()
  await expect(page.getByRole('button', { name: '生成复刻方案' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '用 Popost 编排' })).toBeDisabled()
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(page.getByLabel('复刻提示词')).toBeVisible()
  await page.getByLabel('上传视频').setInputFiles(CUTS)
  await page.getByRole('alertdialog').getByRole('button', { name: '更换' }).click()
  await expect(page.getByRole('status')).toContainText('已导入原片')
  await expect(page.getByLabel('复刻提示词')).toHaveCount(0)
  await page.getByRole('button', { name: '移除参考视频，返回案例' }).click()
  await expect(page.getByRole('status')).toContainText('已移除参考视频')
  await expect(page.getByTestId('hypit-source-video')).toHaveCount(0)
  await page.getByLabel('上传视频').setInputFiles(CUTS)
  await expect(page.getByRole('status')).toContainText('已导入原片')
  await page.getByLabel('改编目标').fill('Popost 交接脚本')
}

async function currentSourceVersion(page: Page): Promise<string> {
  const version = await page.evaluate(() => {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index)
      if (!key?.startsWith('hypit:') || key.startsWith('hypit:popost:')) continue
      const draft = JSON.parse(localStorage.getItem(key) ?? '{}') as {
        source?: { versionId?: string }
      }
      if (draft.source?.versionId) return draft.source.versionId
    }
    return ''
  })
  expect(version).not.toBe('')
  return version
}

export async function verifyPopostHandoff(page: Page, capture: Capture): Promise<void> {
  const sourceVersion = await currentSourceVersion(page)
  await page.getByRole('button', { name: '用 Popost 编排' }).click()
  await expect(page).toHaveURL(/\/popost\?/u)
  const url = new URL(page.url())
  expect(url.searchParams.get('from')).toBe('hypit')
  await expect(page.getByTestId('popost-workspace')).toBeVisible()
  await expect(page.getByTestId('popost-script-input')).toHaveValue('Popost 交接脚本')
  await expect(page.getByTestId('popost-scene-0-body')).toHaveValue('Popost 交接脚本')
  await expect(page.getByTestId('popost-scene-0-visual')).toHaveValue(sourceVersion)
  await expect(page.getByTestId('popost-action-status')).toContainText('已带入 Hypit 方案')
  await expect(page.getByTestId('popost-action-status')).toContainText('尚未保存为工程')
  await expect(page.getByTestId('popost-projects-empty')).toBeVisible()
  expect(capture.popostWrites).toBe(0)
  expect(url.searchParams.get('handoff')).toBeTruthy()
  await page.getByTestId('popost-action-status').screenshot({
    path: resolve(evidence, 'integration-handoff.png'),
  })
  const handoffLeft = await page.evaluate(() =>
    Array.from({ length: sessionStorage.length }, (_, index) => sessionStorage.key(index)).some((key) =>
      key?.startsWith('hypit:popost:'),
    ),
  )
  expect(handoffLeft).toBe(false)
  await page.reload()
  await expect(page.getByTestId('popost-script-input')).toHaveValue('Popost 交接脚本')
  await expect(page.getByTestId('popost-scene-0-body')).toHaveValue('Popost 交接脚本')
  await expect(page.getByTestId('popost-scene-0-visual')).toHaveValue(sourceVersion)
  await expect(page.getByTestId('popost-save-button')).toBeDisabled()
  expect(capture.popostWrites).toBe(0)
  const ordinary = new URL(url)
  ordinary.searchParams.delete('from')
  const session = await page.evaluate(() =>
    Object.keys(localStorage).find((key) => key.startsWith('hypit:') && !key.startsWith('hypit:popost:')),
  )
  expect(session).toBeTruthy()
  const pendingKey = hypitPopostHandoffKey({
    workspaceId: url.searchParams.get('workspaceId')!,
    projectId: url.pathname.split('/').at(-2)!,
    session: session!,
    handoff: url.searchParams.get('handoff')!,
  })
  await page.evaluate(
    (key) => sessionStorage.setItem(key, JSON.stringify({ script: '待交接草稿' })),
    pendingKey,
  )
  await page.goto(ordinary.href)
  await expect(page.getByTestId('popost-projects-empty')).toBeVisible()
  await expect(page.getByTestId('popost-script-input')).not.toHaveValue('待交接草稿')
  expect(await page.evaluate((key) => sessionStorage.getItem(key), pendingKey)).toBeTruthy()
  await page.goBack()
  await expect(page.getByTestId('popost-script-input')).toHaveValue('待交接草稿')
  await page.goBack()
  await expect(page.getByLabel('上传视频')).toBeEnabled()
  await expect(page.getByTestId('hypit-source-video')).toBeVisible()
  await page.getByRole('button', { name: '移除参考视频，返回案例' }).click()
  await expect(page.getByRole('status')).toContainText('已移除参考视频')
  await expect(page.getByTestId('hypit-source-video')).toHaveCount(0)
}

async function verifyRecoveryDenials(page: Page, version: string) {
  const script = page.getByTestId('popost-script-input')
  const visual = page.getByTestId('popost-scene-0-visual')
  const body = page.getByTestId('popost-scene-0-body')
  await script.fill('已修改的交接文案')
  await body.fill('首镜独立文案')
  await page.reload()
  await expect(script).toHaveValue('已修改的交接文案')
  await expect(body).toHaveValue('首镜独立文案')
  const denied = (route: Route) => route.fulfill({ status: 403, json: { code: 'DENIED' } })
  for (const path of [/\/api\/auth\/get-session$/u, /\/versions\/[^/]+\/read-grants$/u]) {
    await page.route(path, denied)
    await page.reload()
    await expect(page.getByTestId('popost-load-error')).toContainText('无法确认')
    await expect(script).not.toHaveValue('已修改的交接文案')
    await expect(body).not.toHaveValue('首镜独立文案')
    await expect(visual).toHaveValue('')
    await page.unroute(path, denied)
  }
  await page.reload()
  await expect(visual).toHaveValue(version)
  await expect(script).toHaveValue('已修改的交接文案')
}

async function verifyManualCreate(page: Page, capture: Capture) {
  const project = {
    popostId: 'existing',
    name: '已有工程',
    latestVersion: 2,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-02',
  }
  const projects = /\/popost\/projects$/u
  await page.route(projects, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { projects: [project] } })
    return route.fallback()
  })
  await page.reload()
  await expect(page.getByTestId('popost-project-item')).toHaveAttribute('data-active', 'false')
  await expect(page.getByTestId('popost-save-button')).toBeDisabled()
  expect(capture.popostWrites).toBe(0)
  const create = page.getByTestId('popost-create-button')
  await create.click()
  await expect(page.getByTestId('popost-action-status')).toContainText('测试不应自动创建工程')
  expect(capture.popostWrites).toBe(1)
  await page.reload()
  await expect(page.getByTestId('popost-script-input')).toHaveValue('已修改的交接文案')
  let created: PopostDetail | undefined
  const writes: string[] = []
  await page.route(projects, (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: { projects: created ? [created.project, project] : [project] } })
    writes.push(route.request().method())
    const { name, spec } = route.request().postDataJSON() as { name: string; spec: PopostSpec }
    expect(spec.script).toBe('已修改的交接文案')
    const saved = { ...project, popostId: 'created', name, latestVersion: 1 }
    const version = { name, spec, version: 1, createdAt: project.createdAt, snapshotDigest: 'a'.repeat(64) }
    created = { project: saved, version, versions: [version], renders: [] }
    return route.fulfill({ json: { ...created, reused: false } })
  })
  await create.click()
  await expect(page.getByTestId('popost-action-status')).toContainText('已创建工程')
  await page.route(/\/popost\/projects\/created$/u, (route) => route.fulfill({ json: created }))
  await page.reload()
  await expect(page.getByTestId('popost-project-item')).toHaveCount(2)
  await expect(page.locator('[data-popost-id="created"]')).toHaveAttribute('data-active', 'true')
  await expect(page.locator('[data-popost-id="existing"]')).toHaveAttribute('data-latest-version', '2')
  await expect(page.getByTestId('popost-script-input')).toHaveValue('已修改的交接文案')
  await expect(page.getByRole('button', { name: '丢弃交接草稿' })).toHaveCount(0)
  expect(writes).toEqual(['POST'])
}

export async function verifyHandoffLifecycle(page: Page, capture: Capture) {
  const version = await currentSourceVersion(page)
  const start = page.getByRole('button', { name: '用 Popost 编排' })
  const hypit = page.url()
  await page.getByLabel('改编目标').fill('本地交接')
  await page.evaluate(() => {
    const save = sessionStorage.setItem.bind(sessionStorage)
    Object.defineProperty(sessionStorage, 'setItem', {
      value: (key: string, value: string) => {
        if (!key.startsWith('hypit:popost:')) throw new DOMException('quota', 'QuotaExceededError')
        save(key, value)
      },
    })
  })
  await start.click()
  await expect(page.getByTestId('popost-load-error')).toContainText('无法保存本地交接草稿')
  const url = page.url()
  await page.reload()
  const script = page.getByTestId('popost-script-input')
  await expect(script).toHaveValue('本地交接')
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: '丢弃交接草稿' }).click()
  await expect(page).not.toHaveURL(url)
  await page.goto(url)
  await expect(page.getByTestId('popost-projects-empty')).toBeVisible()
  await expect(script).not.toHaveValue('本地交接')
  await page.goto(hypit)
  await start.click()
  await expect(script).toHaveValue('本地交接')
  await verifyRecoveryDenials(page, version)
  await verifyManualCreate(page, capture)
}

export async function confirmUnknown(page: Page) {
  await expect(page.getByTestId('video-cost-confirm')).toContainText('费用未知，实扣可能超出预算')
  await page.getByRole('button', { name: '知悉风险，继续生成' }).click()
}
