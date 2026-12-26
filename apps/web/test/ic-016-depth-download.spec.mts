import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  canvasDepthSubmitBody,
  createDepthCanvas,
  setupDepthRuntime,
  submitDepthApi,
} from './support/ic-016-depth-runtime.mts'
import { loginAs, openCanvasWorkbench, selectDepthJob } from './support/ic-016-depth-ui.mts'

test('IC-016 深度视频经过 Web 流式转发后保留完整长度，授权用户可分段读取已校验的预览', async ({ page }) => {
  const runtime = await setupDepthRuntime()
  try {
    const { workspaceId, projectId, services } = runtime
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    const canvas = await createDepthCanvas(runtime, 'IC-016 下载契约')
    const job = await submitDepthApi(runtime, canvasDepthSubmitBody(canvas))
    assert.ok(job.result)
    const video = job.result.depthVideo
    const apiPath = `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/projects/${projectId}/depth-jobs/${job.id}/video`
    const webPath = `/api/depth-video/${workspaceId}/ic/${projectId}/${job.id}`
    const denied = await page.request.get(services.webBase + webPath, { maxRedirects: 0 })
    expect(denied.status()).toBe(401)
    const upstream = await fetch(services.apiBase + apiPath, {
      headers: { Cookie: runtime.owner.cookie, Accept: 'video/x-msvideo' },
      redirect: 'error',
    })
    expect(upstream.status).toBe(200)
    expect(upstream.headers.get('content-length')).toBe(String(video.bytes))
    const digest = createHash('sha256')
    assert.ok(upstream.body)
    for await (const chunk of upstream.body) digest.update(chunk)
    expect(digest.digest('hex')).toBe(video.sha256)

    await loginAs(page, runtime, runtime.viewerEmail)
    const download = page.waitForResponse((response) => new URL(response.url()).pathname === webPath)
    await openCanvasWorkbench(page, runtime, canvas.id, false)
    await selectDepthJob(page, job.id)
    const response = await download
    expect(response.status()).toBe(200)
    expect(response.headers()['x-depth-sha256']).toBe(video.sha256)
    expect(response.headers()['x-depth-bytes']).toBe(String(video.bytes))
    const player = page.getByTestId('depth-video-preview')
    await expect(player).toHaveAttribute('src', /^blob:/u)
    const range = await player.evaluate(async (element: HTMLVideoElement) => {
      const part = await fetch(element.src, { headers: { Range: 'bytes=8-11' } })
      return { status: part.status, range: part.headers.get('content-range'), text: await part.text() }
    })
    expect(range).toEqual({ status: 206, range: `bytes 8-11/${video.bytes}`, text: 'AVI ' })
    await page
      .getByTestId('depth-video-block')
      .screenshot({ path: test.info().outputPath('depth-video.png') })
    expect(blocked).toEqual([])
  } finally {
    await runtime.close()
  }
})
