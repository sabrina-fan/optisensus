import { wavBytes } from './support/jm-013-segment-review-web-flow.mts'
import { expect, test } from '@playwright/test'
import { singlePortrait } from '../../api/test/support/jm-008-synthetic-portrait.mts'
import { createLibrary } from './support/jm-001-narration-web-fixtures.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'
import { submitOperationCount } from './support/jm-011-remake-web-flow.mts'
import {
  openPlayerPage,
  prepareStudioFilm,
  previewStudioVideo,
  startPlayerServices,
  trackStudioTraffic,
} from './business-fields-jm-player.mts'

async function replaceSource(s: Awaited<ReturnType<typeof startPlayerServices>>) {
  const { tourLibrary, personTask } = await prepareStudioFilm(s, wavBytes(330, 2))
  const root = '/v1/workbench/workspaces/' + s.workspaceId + '/workbenches/jm'
  const person = '/jm/tasks/' + personTask + '/media/person/read-grants'
  const post = (path: string, body: object) =>
    permissionApiRequest(s.apiBase, root + path, { method: 'POST', cookie: s.ownerCookie, body })
  const initial = await post('/projects/' + s.projectId + person, { purpose: 'preview' })
  expect(initial.status).toBe(200)
  const voice = person.replace('/person/', '/voice/')
  const firstVoice = await post('/projects/' + s.projectId + voice, { purpose: 'preview' })
  expect(firstVoice.status).toBe(200)
  const removed = await post('/jm/library/' + tourLibrary + '/delete', { confirmed: true })
  expect(removed.status).toBe(200)
  const replacement = await createLibrary(s.apiBase, s.ownerCookie, s.workspaceId, {
    name: '分镜人物',
    validUntil: null,
    tourPortrait: singlePortrait(),
    voiceWav: wavBytes(440, 4),
  })
  expect(replacement).not.toBe(tourLibrary)
  return { personTask, person, voice, initial, firstVoice }
}

test('JM-002 删除素材库并新建同名库后，旧任务只预览自己的副本，撤权不回退', async ({ page }, info) => {
  const s = await startPlayerServices(info, 'jmsnapshot', true)
  try {
    const { personTask, person, voice, initial, firstVoice } = await replaceSource(s)
    const blocked = await openPlayerPage(page, s, true)
    const { writes, reads } = trackStudioTraffic(page)
    const video = page.getByRole('region', { name: '分镜预览' }).locator('video')
    await page.locator('[data-task-id="' + personTask + '"][data-testid="narration-task-item"]').click()
    await page.getByRole('button', { name: '试看本段', exact: true }).press('Enter')
    await page.getByLabel('当前分镜').selectOption('0')
    const button = page.getByRole('button', { name: '查看人物参考' })
    await expect(button).toBeVisible()
    const [issued] = await Promise.all([
      page.waitForResponse((response) => response.url().endsWith(person)),
      previewStudioVideo(page, video, reads, {
        label: '查看人物参考',
        suffix: person,
        seconds: 3,
        body: { purpose: 'preview' },
      }),
    ])
    const original = initial.body.grant as { versionId: string }
    expect(original.versionId).toBeTruthy()
    expect(await issued.json()).toMatchObject({ grant: { versionId: original.versionId } })
    await page.screenshot({ path: info.outputPath('task-preview.png') })
    await page.getByRole('button', { name: '关闭预览' }).click()
    await expect(video).toHaveCount(0)
    const listen = page.getByRole('button', { name: '试听音色参考' })
    await expect(listen).toBeVisible()
    const [audioResponse] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith(voice)),
      listen.click(),
    ])
    expect(audioResponse.request().postDataJSON()).toEqual({ purpose: 'preview' })
    const oldVoice = firstVoice.body.grant as { versionId: string }
    expect(oldVoice.versionId).toBeTruthy()
    const audio = page.getByLabel('任务音色参考')
    await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.readyState)).toBeGreaterThanOrEqual(2)
    await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.duration)).toBeCloseTo(2, 1)
    const url = await audio.getAttribute('src')
    expect(await audioResponse.json()).toMatchObject({ grant: { versionId: oldVoice.versionId, url } })
    expect(reads).toContain(url)
    await page.screenshot({ path: info.outputPath('voice-preview.png') })
    await page.getByRole('button', { name: '关闭预览' }).click()
    await expect(audio).toHaveCount(0)
    await page.route('**' + voice, (route) => route.fulfill({ status: 403, json: { code: 'FORBIDDEN' } }))
    await listen.click()
    await expect(page.getByText('无法播放，请核对素材与授权后再试。')).toBeVisible()
    await expect(audio).toHaveCount(0)
    await page.route('**' + person, (route) => route.fulfill({ status: 403, json: { code: 'FORBIDDEN' } }))
    await button.click()
    await expect(page.getByText('无法播放，请核对素材与授权后再试。')).toBeVisible()
    await expect(video).toHaveCount(0)
    expect(writes.map((path) => path.slice(path.lastIndexOf('/jm/')))).toEqual([person, voice, voice, person])
    expect(submitOperationCount(s)).toBe(0)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
