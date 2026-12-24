import { createHash } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import { root } from './identity-fixtures.mts'

export type SyntheticDeliveryFile = {
  name: string
  mimeType: string
  buffer: Buffer
  kind?: string
}

export type DeliveryGrantDownload = {
  url: string
  status: number
}

export const deliveryScreenshotDir = resolve(root, '.cache/sh-007')

export function sha256Of(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}

export function projectApiPath(workspaceId: string, workbench: string, projectId: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/projects/${projectId}`
}

export function projectBrowserPath(workspaceId: string, workbench: string, projectId: string): string {
  return `/api/workbench/workspaces/${workspaceId}/workbenches/${workbench}/projects/${projectId}`
}

export async function deliveryScreenshot(page: Page, name: string): Promise<string> {
  await mkdir(deliveryScreenshotDir, { recursive: true })
  const file = resolve(deliveryScreenshotDir, name)
  await page.screenshot({ path: file, fullPage: true })
  return file
}

export async function submitDeliveryForm(
  page: Page,
  input: { date: string; key?: string; files: readonly SyntheticDeliveryFile[] },
): Promise<void> {
  await page.getByTestId('delivery-date-input').fill(input.date)
  if (input.key !== undefined) await page.getByTestId('delivery-key-input').fill(input.key)
  await page.getByTestId('delivery-file-input').setInputFiles(
    input.files.map((file) => ({
      name: file.name,
      mimeType: file.mimeType,
      buffer: file.buffer,
    })),
  )
  await expect(page.getByTestId('delivery-file-row')).toHaveCount(input.files.length)
  for (const [index, file] of input.files.entries()) {
    if (file.kind !== undefined) {
      await page.getByTestId(`delivery-kind-${index}`).selectOption(file.kind)
    }
  }
  await page.getByTestId('delivery-submit').click()
}

export async function openArchive(page: Page, archiveId?: string): Promise<Locator> {
  const selector =
    archiveId === undefined
      ? page.getByTestId('delivery-archive-open').first()
      : page.locator(`[data-testid="delivery-archive-item"][data-archive-id="${archiveId}"]`)
  if (archiveId !== undefined) await selector.getByTestId('delivery-archive-open').click()
  else await selector.click()
  const detail = page.getByTestId('delivery-archive-detail')
  await expect(detail).toBeVisible()
  return detail
}

export async function clickDownloadAndCapture(page: Page, button: Locator): Promise<DeliveryGrantDownload> {
  const context = page.context()
  const popups: Page[] = []
  const onPage = (popup: Page) => {
    popups.push(popup)
  }
  context.on('page', onPage)
  const responsePromise = context.waitForEvent('response', {
    predicate: (response) => new URL(response.url()).pathname.includes('/v1/cos/grants/'),
    timeout: 8000,
  })
  try {
    await button.click()
    const response = await responsePromise
    await page.waitForTimeout(100)
    return { url: response.url(), status: response.status() }
  } finally {
    context.off('page', onPage)
    for (const popup of popups) await popup.close().catch(() => undefined)
  }
}

export async function readJsonDownload(
  page: Page,
  button: Locator,
): Promise<{
  fileName: string
  manifest: Record<string, unknown>
}> {
  const downloadPromise = page.waitForEvent('download', { timeout: 8000 })
  await button.click()
  const download = await downloadPromise
  const path = await download.path()
  if (!path) throw new Error('浏览器未提供下载文件路径')
  const text = await readFile(path, 'utf8')
  return { fileName: download.suggestedFilename(), manifest: JSON.parse(text) as Record<string, unknown> }
}

export async function fetchGrantBytes(url: string): Promise<Buffer> {
  const response = await fetch(url)
  if (response.status !== 200) throw new Error(`下载授权读取失败: ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

export function storageCounts(requests: readonly { method: string; pathname: string }[]): {
  uploads: number
  completes: number
  holds: number
  readGrants: number
} {
  return {
    uploads: requests.filter((r) => r.method === 'POST' && r.pathname === '/v1/storage/uploads').length,
    completes: requests.filter((r) => r.method === 'POST' && r.pathname.endsWith('/complete')).length,
    holds: requests.filter((r) => r.method === 'POST' && r.pathname.endsWith('/holds')).length,
    readGrants: requests.filter((r) => r.method === 'POST' && r.pathname.endsWith('/read-grants')).length,
  }
}

export function grantIdFromUrl(url: string): string {
  const pathname = new URL(url).pathname
  return decodeURIComponent(pathname.slice('/v1/cos/grants/'.length))
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const record = value as Record<string, unknown>
  const keys = Object.keys(record).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`
}

export function manifestDigest(manifest: unknown): string {
  return sha256Of(Buffer.from(canonicalJson(manifest), 'utf8'))
}
