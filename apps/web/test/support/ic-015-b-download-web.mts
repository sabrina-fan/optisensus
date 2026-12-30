import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Download, type Page } from '@playwright/test'

type GrantAssets = {
  readonly readGrants: readonly { grantId: string; purpose: string }[]
  readonly revokeGrant: (grantId: string) => void
}

function inspectRemakeArchive(bytes: Buffer) {
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-ic015-zip-'))
  try {
    const archive = join(dir, 'export.zip')
    const extracted = join(dir, 'out')
    writeFileSync(archive, bytes)
    execFileSync('unzip', ['-q', archive, '-d', extracted], { stdio: 'ignore', timeout: 15_000 })
    const movie = readFileSync(join(extracted, 'movie.mp4'))
    return {
      names: execFileSync('zipinfo', ['-1', archive], { encoding: 'utf8', timeout: 15_000 })
        .trim()
        .split(/\r?\n/u)
        .filter(Boolean),
      manifest: JSON.parse(readFileSync(join(extracted, 'manifest.json'), 'utf8')) as Record<string, unknown>,
      review: JSON.parse(readFileSync(join(extracted, 'project/remake-review.json'), 'utf8')) as Record<
        string,
        unknown
      >,
      movieBytes: movie.byteLength,
      movieSha256: createHash('sha256').update(movie).digest('hex'),
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export async function downloadCurrentGrant(
  page: Page,
  downloads: Download[],
  exportRunId: string,
  exportSha: string,
) {
  const grantInfo = page.getByTestId('replica-grant-info')
  const fileName = `remake-${exportRunId}.zip`
  const expectedBytes = Number(await grantInfo.getAttribute('data-bytes'))
  await expect(grantInfo).toHaveAttribute('data-sha256', exportSha)
  await expect(grantInfo).toHaveAttribute('data-file-name', fileName)
  expect(expectedBytes).toBeGreaterThan(0)
  expect(downloads).toEqual([])
  const pending = page.waitForEvent('download')
  await page.getByTestId('replica-download-grant').click()
  const file = await pending
  expect(file.suggestedFilename()).toBe(fileName)
  await expect.poll(() => downloads.length).toBe(1)
  const path = await file.path()
  if (!path) throw new Error('复刻导出下载未落盘')
  const bytes = readFileSync(path)
  expect(bytes.byteLength).toBe(expectedBytes)
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(exportSha)
  const archive = inspectRemakeArchive(bytes)
  expect(archive.names).toEqual(
    expect.arrayContaining([
      'manifest.json',
      'movie.mp4',
      'p1.png',
      'p2.png',
      'p3.png',
      'project/remake-map.json',
      'project/remake-review.json',
    ]),
  )
  expect(archive.manifest).toMatchObject({
    format: 'optisensus.remake-export@1',
    kind: 'export',
    output: { fileName, sha256: archive.movieSha256, bytes: archive.movieBytes },
  })
  expect(archive.review).toMatchObject({
    outputFrames: 90,
    unreplacedShots: [1, 3],
    replacedShots: [2],
  })
  expect(archive.movieBytes).toBeGreaterThan(0)
  await expect(page.getByTestId('replica-status')).toHaveAttribute('data-state', 'success')
}

export async function expectExpiredGrantRejected(page: Page, downloads: Download[], exportRunId: string) {
  const before = downloads.length
  await page.getByTestId(`replica-run-grant-${exportRunId}`).click()
  const grantInfo = page.getByTestId('replica-grant-info')
  await expect(grantInfo).toBeVisible({ timeout: 15_000 })
  const expiresAt = await grantInfo.getAttribute('data-expires-at')
  if (!expiresAt) throw new Error('下载授权缺少到期时间')
  await page.waitForTimeout(Math.max(0, Date.parse(expiresAt) - Date.now()) + 100)
  await page.getByTestId('replica-download-grant').click()
  await expect(page.getByTestId('replica-status')).toContainText('下载授权无效或已过期')
  await expect(grantInfo).toHaveCount(0)
  await expect.poll(() => downloads.length).toBe(before)
}

export async function expectRevokedGrantRejected(
  page: Page,
  downloads: Download[],
  exportRunId: string,
  assets: GrantAssets,
) {
  const before = downloads.length
  const issuedBefore = assets.readGrants.length
  await page.getByTestId(`replica-run-grant-${exportRunId}`).click()
  const grantInfo = page.getByTestId('replica-grant-info')
  await expect(grantInfo).toBeVisible({ timeout: 15_000 })
  const issued = assets.readGrants.slice(issuedBefore).find((item) => item.purpose === 'transfer')
  if (!issued) throw new Error('未记录到复刻下载授权')
  assets.revokeGrant(issued.grantId)
  await page.getByTestId('replica-download-grant').click()
  await expect(page.getByTestId('replica-status')).toContainText('下载授权已撤销或已过期')
  await expect(grantInfo).toHaveCount(0)
  await expect.poll(() => downloads.length).toBe(before)
}
