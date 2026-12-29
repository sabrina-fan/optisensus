import { test, expect } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  createDepthCanvas,
  setupDepthRuntime,
  depthJobById,
  IC016_EMAIL,
} from './support/ic-016-depth-runtime.mts'
import {
  loginAs,
  selectCanvasInWorkbench,
  fillDepthForm,
  submitDepthForm,
  expectAction,
  waitForJobDetail,
  selectDepthJob,
} from './support/ic-016-depth-ui.mts'
import {
  expectWrittenCanvasUi,
  verifyVideoDownload,
  verifySucceededJob,
} from './support/ic-016-depth-assertions.mts'

test('IC-016 首页进画布库，展开媒体明细核深度回写与重开下载', async ({ page }, info) => {
  const runtime = await setupDepthRuntime()
  const { webBase, platformUrl, assets, blocked } = runtime.services
  try {
    await blockExternal(page, webBase, blocked, [platformUrl, assets.url])
    const canvas = await createDepthCanvas(runtime, '海岸镜头')
    await loginAs(page, runtime, IC016_EMAIL)
    await page.getByRole('link', { name: '画布库', exact: true }).click()
    await selectCanvasInWorkbench(page, runtime, canvas.id)
    await fillDepthForm(page, {
      profileKey: 'depth-track',
      frameCount: 6,
      frameIntervalMs: 100,
      segmentFrameLimit: 4,
      segmentOverlapFrames: 1,
      cameraMotion: [
        { frame: 0, dx: 0, dy: 0 },
        { frame: 5, dx: 0.3125, dy: 0 },
      ],
    })
    await submitDepthForm(page)
    const id = await expectAction(page, { state: 'success', code: '' })
    if (!id) throw Error('无深度任务编号')
    await waitForJobDetail(page, { jobId: id, status: 'succeeded' })
    const job = await depthJobById(runtime, id)
    await expect(page.getByTestId('depth-writeback-status')).toHaveAttribute('data-status', 'written')
    for (const stage of ['saved', 'reopened']) {
      if (stage === 'reopened') {
        await page.reload({ waitUntil: 'networkidle' })
        await selectCanvasInWorkbench(page, runtime, canvas.id)
        await selectDepthJob(page, id)
      }
      await verifySucceededJob(page, job)
      await page.getByText('节点、连线与媒体明细', { exact: true }).click()
      await expectWrittenCanvasUi({ page, runtime, canvasId: canvas.id, version: 2, job })
      await page.getByTestId('canvas-node').last().scrollIntoViewIfNeeded()
      await page.screenshot({ path: info.outputPath(stage + '.png') })
    }
    await verifyVideoDownload(page, job)
    expect(blocked).toEqual([])
  } finally {
    await runtime.close()
  }
})
