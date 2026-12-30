import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { video } from '../lib/business-api/ic.ts'
import { installGlobal } from './business-ic-canvas-offline.mts'
import { grantPayload, prepareHarness, succeededTask } from './ui-project-video-foundation-fixtures.mts'
import { openVideo, seedTasks, setupHarness } from './ui-project-video-foundation-harness.mts'

const grant = {
  method: 'GET',
  purpose: 'transfer',
  versionId: 'v+2',
  url: '/media/result',
  expiresAt: '2099-01-01T00:00:00Z',
}

type IssueGrant = (origin: string, fields: object) => Promise<unknown>

function invalidGrantFields(): object[] {
  return [
    { versionId: 'v1' },
    { assetId: 'other' },
    { purpose: 'preview' },
    { method: 'PUT' },
    { expiresAt: '2000-01-01T00:00:00Z' },
    { expiresAt: '2099' },
    { expiresAt: '2099-02-30T12:00:00Z' },
    { expiresAt: 'unknown' },
    ...[
      '',
      '//other.invalid',
      'javascript:alert(1)',
      'data:text/html,1',
      'blob:x',
      'https:///broken',
      'https://a:b@cdn.invalid/a',
      'https://cdn.invalid/a#frag',
      '/\\evil.invalid',
      '/new\nline',
      'http://cdn.invalid/a',
      'http://localhost:3001/a',
    ].map((url) => ({ url })),
  ]
}

async function rejectsInvalidGrants(issue: IssueGrant, site: string) {
  for (const fields of invalidGrantFields())
    await expect
      .soft(issue(site, fields), JSON.stringify(fields))
      .rejects.toMatchObject({ code: 'VIDEO_RESPONSE_INVALID' })
}

async function acceptsValidGrants(issue: IssueGrant, site: string) {
  const valid = [
    [site, grant.url],
    [site, site + '/v2'],
    [site, 'https://cdn.invalid/v2?sig=a%2Bb'],
    ['http://localhost:3000', 'http://localhost:3001/a'],
    ['http://127.0.0.1', 'http://127.0.0.1:4000/a'],
    ['http://[::1]', 'http://[::1]:3001/a'],
  ] as const
  for (const [origin, url] of valid) expect(await issue(origin, { url })).toEqual({ ...grant, url })
  return valid.length
}

test('视频授权只接受本次版本用途、有效期限和可安全读取的地址', async () => {
  const calls: unknown[] = []
  let status = 201
  let receipt: unknown
  const restore = installGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push([url, init.method, init.body])
    return Response.json({ status: 'ok', grant: receipt }, { status })
  })
  async function issue(origin: string, fields: object) {
    const reset = installGlobal('location', new URL(origin))
    try {
      receipt = { ...grant, ...fields }
      return await video.fetchVideoReadGrant(
        { workspaceId: 'w 1', workbench: 'cy' },
        'p+1',
        'a/1',
        'v+2',
        'transfer',
      )
    } finally {
      reset()
    }
  }
  try {
    const site = 'https://app.invalid'
    status = 202
    await expect(issue(site, {})).rejects.toMatchObject({ code: 'VIDEO_RESPONSE_INVALID' })
    status = 201
    const invalidCount = invalidGrantFields().length
    await rejectsInvalidGrants(issue, site)
    const validCount = await acceptsValidGrants(issue, site)
    expect(calls).toEqual(
      Array.from({ length: 1 + invalidCount + validCount }, () => [
        '/api/workbench/workspaces/w%201/workbenches/cy/projects/p%2B1/assets/a%2F1/versions/v%2B2/read-grants',
        'POST',
        JSON.stringify({ purpose: 'transfer' }),
      ]),
    )
  } finally {
    restore()
  }
})

test('IC-008 按任务版本分别播放和下载原片，确认实际取件与文件字节', async ({ page }) => {
  prepareHarness()
  await seedTasks(page, 'ws-a', 'p-a', [succeededTask()])
  const traffic = await setupHarness(page, {
    readGrant: ({ body }) =>
      grantPayload({
        purpose: String(body.purpose),
        versionId: 'av_sim_abc',
        url: '/media/' + String(body.purpose) + '.mp4',
      }),
  })
  await openVideo(page)
  await page.getByTestId('video-result-play').click()
  await expect.poll(() => traffic.media).toEqual(['/media/preview.mp4'])
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('video-result-download').click(),
  ])
  expect(file.suggestedFilename()).toBe('generated-av_sim_abc.mp4')
  expect(await readFile(await file.path(), 'utf8')).toBe('合成视频')
  expect(traffic.readGrants.map((x) => [x.url.pathname, x.body])).toEqual(
    ['preview', 'transfer'].map((purpose) => [
      '/api/workbench/workspaces/ws-a/workbenches/ic/projects/p-a/assets/ast_generated_1/versions/av_sim_abc/read-grants',
      { purpose },
    ]),
  )
  expect(traffic.media).toEqual(['/media/preview.mp4', '/media/transfer.mp4'])
  expect(traffic.downloads).toBe(1)
  expect(traffic.blocked).toEqual([])
})
