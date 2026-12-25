import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import {
  IC017_SCRIPTS_TWO,
  fetchExampleView,
  scriptVideoApi,
  scriptVideoApiPath,
  type ScriptVideoRuntime,
} from './ic-017-script-video-runtime.mts'
import {
  captureScriptVideoScreenshot,
  createCopyFromExample,
  editCopyFields,
  expectCopyDetail,
  expectExampleReadOnly,
  expectGraphCounts,
  expectNoError,
  expectVersionHistory,
  openScriptVideoPage,
  previewDraft,
  saveDraft,
  scriptVideoPageUrl,
  selectCopy,
  setRowSetting,
} from './ic-017-script-video-ui.mts'

const SHOOTING_REQUIREMENTS = '仅使用合成棚拍素材与自然光线，不出现真实品牌。'
const MEMBER_SCRIPT = '场景：成员独有\n竖屏 6 秒\n只有成员能看到的副本文案。'

type RowView = {
  itemKey: string
  ratio: string
  seconds: number
  title: string
}

type CopyDetailApi = {
  copy: { copyId: string; name: string; latestVersion: number }
  version: { snapshotDigest: string; rows: RowView[]; settings: Record<string, unknown> }
  versions: { version: number }[]
  scriptsText: string
}

type CopySummaryApi = { copyId: string }

async function fetchCopyDetail(
  runtime: ScriptVideoRuntime,
  copyId: string,
  cookie = runtime.owner.cookie,
): Promise<{ status: number; body: Record<string, unknown>; text: string }> {
  return scriptVideoApi(runtime, `/${encodeURIComponent(copyId)}`, { cookie })
}

async function createOwnerCopy(page: Page): Promise<string> {
  await expectExampleReadOnly(page)
  const copyId = await createCopyFromExample(page, '宠物带货脚本')
  await expectCopyDetail(page, copyId, 1)
  await expectVersionHistory(page, 1)
  await expectGraphCounts(page, 'script-video-preview', { nodes: 12, edges: 8 })
  await expect(page.getByTestId('script-video-preview-source')).toHaveText('已保存版本预览')
  await expect(page.getByTestId('script-video-row-setting')).toHaveCount(4)
  await expect(page.getByTestId('script-video-ai-storyboard')).not.toBeChecked()
  await expect(page.getByTestId('script-video-auto-generate')).not.toBeChecked()
  return copyId
}

async function editOwnerCopy(page: Page): Promise<void> {
  await editCopyFields(page, { name: '个人脚本两段', scriptsText: IC017_SCRIPTS_TWO })
  await page.getByTestId('script-video-shooting-requirements').fill(SHOOTING_REQUIREMENTS)
  await previewDraft(page)
  await expectGraphCounts(page, 'script-video-preview', { nodes: 6, edges: 4 })
  await expect(page.getByTestId('script-video-row-setting')).toHaveCount(2)
  await setRowSetting(page, { itemKey: '01', ratio: '9:16', seconds: 8, title: '办公室收箱' })
  await setRowSetting(page, { itemKey: '02', ratio: '16:9', seconds: 12, title: '客厅遛狗' })
  await saveDraft(page, 2)
  await expectVersionHistory(page, 2)
  await expectGraphCounts(page, 'script-video-preview', { nodes: 6, edges: 4 })
  await expect(page.getByTestId('script-video-preview-source')).toHaveText('已保存版本预览')
}

async function assertOwnerCopyApi(
  runtime: ScriptVideoRuntime,
  copyId: string,
  originalExample: { digest: string; scriptsText: string },
): Promise<void> {
  const response = await fetchCopyDetail(runtime, copyId)
  assert.equal(response.status, 200, response.text)
  const detail = response.body as CopyDetailApi
  assert.equal(detail.copy.name, '个人脚本两段')
  assert.equal(detail.copy.latestVersion, 2)
  assert.deepEqual(
    detail.version.rows.map((row) => [row.itemKey, row.ratio, row.seconds, row.title]),
    [
      ['01', '9:16', 8, '办公室收箱'],
      ['02', '16:9', 12, '客厅遛狗'],
    ],
  )
  assert.equal(detail.version.settings.shootingRequirements, SHOOTING_REQUIREMENTS)
  assert.equal(detail.version.settings.aiStoryboard, false)
  assert.equal(detail.version.settings.autoGenerate, false)
  assert.ok(detail.scriptsText.includes('场景：客厅遛狗'))
  assert.deepEqual(
    detail.versions.map((version) => version.version),
    [1, 2],
  )
  const example = await fetchExampleView(runtime)
  assert.equal(example.digest, originalExample.digest)
  assert.equal(example.scriptsText, originalExample.scriptsText)
}

async function assertReloadedOwnerUi(page: Page, runtime: ScriptVideoRuntime, copyId: string): Promise<void> {
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('script-video-workspace')).toBeVisible()
  await expect(page.getByTestId('script-video-loading')).toHaveCount(0)
  const item = page.locator(`[data-testid="script-video-copy-item"][data-copy-id="${copyId}"]`)
  await expect(item).toHaveAttribute('data-version', '2')
  await expect(item).toHaveAttribute('data-selected', 'true')
  await expectCopyDetail(page, copyId, 2)
  await expectVersionHistory(page, 2)
  await expectGraphCounts(page, 'script-video-preview', { nodes: 6, edges: 4 })
  await expect(page.getByTestId('script-video-scripts-text')).toHaveValue(new RegExp('场景：客厅遛狗', 'u'))
  await expect(page.getByTestId('script-video-row-setting')).toHaveCount(2)
  await expect(
    page
      .locator('[data-testid="script-video-row-setting"][data-item-key="01"]')
      .getByTestId('script-video-row-title'),
  ).toHaveValue('办公室收箱')
  await expect(
    page
      .locator('[data-testid="script-video-row-setting"][data-item-key="02"]')
      .getByTestId('script-video-row-seconds'),
  ).toHaveValue('12')
  await expect(page.getByTestId('script-video-ai-storyboard')).not.toBeChecked()
  await expect(page.getByTestId('script-video-auto-generate')).not.toBeChecked()
  await expect(page.getByTestId('script-video-page')).toHaveAttribute(
    'data-workspace-id',
    runtime.workspaceId,
  )
  await expect(page.getByTestId('script-video-page')).toHaveAttribute('data-project-id', runtime.projectId)
  await captureScriptVideoScreenshot(page, 'IC-17-created.png')
}

export async function runOwnerCopiesFlow(page: Page, runtime: ScriptVideoRuntime): Promise<void> {
  const originalExample = await fetchExampleView(runtime)
  await openScriptVideoPage(page, runtime)
  const copyId = await createOwnerCopy(page)
  await editOwnerCopy(page)
  await assertOwnerCopyApi(runtime, copyId, originalExample)
  await page.getByTestId('script-video-example-item').click()
  await expect(page.getByTestId('script-video-example-detail')).toHaveAttribute('data-readonly', 'true')
  await expect(page.getByTestId('script-video-example-scripts')).toHaveValue(originalExample.scriptsText)
  await selectCopy(page, copyId)
  await assertReloadedOwnerUi(page, runtime, copyId)
  await expectNoError(page)
}

async function assertOwnerCopiesForMember(
  runtime: ScriptVideoRuntime,
  ownerCopyId: string,
  ownerDigest: string,
): Promise<void> {
  const memberView = await fetchCopyDetail(runtime, ownerCopyId, runtime.member.cookie)
  assert.equal(memberView.status, 404, memberView.text)
  assert.equal(memberView.body.code, 'SCRIPT_VIDEO_COPY_NOT_FOUND')
  const ownerView = await fetchCopyDetail(runtime, ownerCopyId)
  assert.equal(ownerView.status, 200, ownerView.text)
  const ownerDetail = ownerView.body as CopyDetailApi
  assert.equal(ownerDetail.copy.name, '个人脚本两段')
  assert.equal(ownerDetail.copy.latestVersion, 2)
  assert.equal(ownerDetail.version.snapshotDigest, ownerDigest)
}

export async function runMemberCopiesFlow(page: Page, runtime: ScriptVideoRuntime): Promise<void> {
  const originalExample = await fetchExampleView(runtime)
  const ownerList = await scriptVideoApi(runtime, '')
  assert.equal(ownerList.status, 200, ownerList.text)
  const ownerCopies = ownerList.body.copies as CopySummaryApi[]
  assert.equal(ownerCopies.length, 1)
  const ownerCopyId = ownerCopies[0]!.copyId
  const ownerDigest = await (async () => {
    const response = await fetchCopyDetail(runtime, ownerCopyId)
    return (response.body as CopyDetailApi).version.snapshotDigest
  })()
  await openScriptVideoPage(page, runtime)
  await expect(page.getByTestId('script-video-copy-empty')).toBeVisible()
  await expect(
    page.locator(`[data-testid="script-video-copy-item"][data-copy-id="${ownerCopyId}"]`),
  ).toHaveCount(0)
  const memberCopyId = await createCopyFromExample(page, '成员专属副本')
  assert.notEqual(memberCopyId, ownerCopyId)
  await editCopyFields(page, { name: '成员修改版', scriptsText: MEMBER_SCRIPT })
  await previewDraft(page)
  await expectGraphCounts(page, 'script-video-preview', { nodes: 3, edges: 2 })
  await saveDraft(page, 2)
  await expectVersionHistory(page, 2)
  await expect(page.getByTestId('script-video-copy-item')).toHaveCount(1)
  const ownerViewOfMember = await fetchCopyDetail(runtime, memberCopyId)
  assert.equal(ownerViewOfMember.status, 404, ownerViewOfMember.text)
  const memberView = await fetchCopyDetail(runtime, memberCopyId, runtime.member.cookie)
  assert.equal(memberView.status, 200, memberView.text)
  const memberDetail = memberView.body as CopyDetailApi
  assert.equal(memberDetail.copy.name, '成员修改版')
  assert.equal(memberDetail.copy.latestVersion, 2)
  assert.ok(memberDetail.scriptsText.includes('成员独有'))
  await assertOwnerCopiesForMember(runtime, ownerCopyId, ownerDigest)
  const example = await fetchExampleView(runtime)
  assert.equal(example.digest, originalExample.digest)
  assert.equal(example.scriptsText, originalExample.scriptsText)
  await expectNoError(page)
}

export async function runViewerCopiesFlow(page: Page, runtime: ScriptVideoRuntime): Promise<void> {
  await openScriptVideoPage(page, runtime, false)
  await expect(page.getByTestId('script-video-readonly-note')).toBeVisible()
  await expect(page.getByTestId('script-video-example-copy-button')).toBeDisabled()
  await expect(page.getByTestId('script-video-example-copy-name')).toBeDisabled()
  await expect(page.getByTestId('script-video-copy-count')).toHaveText('0 个')
  await expect(page.getByTestId('script-video-copy-detail-empty')).toBeVisible()
  await expectExampleReadOnly(page)
  const denied = await scriptVideoApi(runtime, '', {
    method: 'POST',
    cookie: runtime.viewer.cookie,
    body: { requestKey: 'viewer-copy', name: '只读越权', sourceExampleId: 'pet-four-scripts' },
  })
  assert.equal(denied.status, 403, denied.text)
  assert.equal(denied.body.code, 'ROLE_FORBIDDEN')
  await expectNoError(page)
}

export async function runCrossWorkbenchFlow(page: Page, runtime: ScriptVideoRuntime): Promise<void> {
  for (const workbench of ['cy', 'jm']) {
    await page.goto(scriptVideoPageUrl(runtime, workbench), { waitUntil: 'networkidle' })
    await expect(page.getByTestId('script-video-denied')).toBeVisible()
    await expect(page.getByTestId('script-video-page')).toHaveCount(0)
  }
  const path = scriptVideoApiPath(runtime)
  assert.match(path, /\/workbenches\/ic\/projects\//u)
}
