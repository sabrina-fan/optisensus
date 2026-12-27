import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { expect, type Locator, type Page } from '@playwright/test'
import { buildZip } from '../../../api/test/support/imports-zip-builder.mts'
import { root } from './identity-fixtures.mts'
import type { WebServices } from './identity-web-services.mts'

export type WebPersonalPackage = {
  archive: Buffer
  videoBytes: Buffer
  pngBytes: Buffer
  videoSha: string
  pngSha: string
}

export type WebPersonalInsertPackage = WebPersonalPackage & {
  audioBytes: Buffer
  audioSha: string
}

const personalScreenshotDir = resolve(root, '.scratch/delivery/evidence/ic-011')

export function sha256Of(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export async function personalScreenshot(page: Page, name: string): Promise<string> {
  await mkdir(personalScreenshotDir, { recursive: true })
  const file = resolve(personalScreenshotDir, name)
  await page.screenshot({ path: file, fullPage: true })
  return file
}

const PACKAGE_TIME = '2026-12-01T00:00:00.000Z'

function webVideoAsset(id: string, title: string, videoBytes: Buffer): Record<string, unknown> {
  return {
    id,
    kind: 'video',
    title,
    coverUrl: '',
    tags: ['公园', '视频'],
    category: '视频',
    source: '合成包',
    createdAt: PACKAGE_TIME,
    updatedAt: PACKAGE_TIME,
    data: {
      url: '',
      storageKey: 'server:shared-video',
      fileName: 'cfr30-sample.webm',
      bytes: videoBytes.length,
      mimeType: 'video/webm',
      width: 320,
      height: 180,
      durationMs: 2008,
    },
  }
}

function webPackageManifest(videoBytes: Buffer, pngBytes: Buffer): Record<string, unknown> {
  return {
    app: 'infinite-canvas',
    version: 1,
    exportedAt: PACKAGE_TIME,
    assets: [
      {
        id: 'client-text',
        kind: 'text',
        title: '湖畔提示词',
        coverUrl: '',
        tags: ['公园', '湖边'],
        category: '提示词',
        source: '合成包',
        createdAt: PACKAGE_TIME,
        updatedAt: PACKAGE_TIME,
        data: { content: '雾气中的湖边栈道，清晨柔光' },
      },
      {
        id: 'client-image',
        kind: 'image',
        title: '湖畔参考图',
        coverUrl: '',
        tags: ['公园'],
        category: '参考图',
        createdAt: PACKAGE_TIME,
        updatedAt: PACKAGE_TIME,
        data: {
          dataUrl: '',
          storageKey: 'image:cover',
          fileName: 'mask-sample.png',
          bytes: pngBytes.length,
          mimeType: 'image/png',
          width: 200,
          height: 120,
        },
      },
      webVideoAsset('shared-video-a', '共享视频甲', videoBytes),
      webVideoAsset('shared-video-b', '共享视频乙', videoBytes),
    ],
    files: [
      {
        storageKey: 'image:cover',
        path: 'files/mask-sample.png',
        mimeType: 'image/png',
        bytes: pngBytes.length,
      },
      {
        storageKey: 'server:shared-video',
        path: 'files/cfr30-sample.webm',
        mimeType: 'video/webm',
        bytes: videoBytes.length,
      },
    ],
  }
}

export async function buildWebPersonalPackage(): Promise<WebPersonalPackage> {
  const videoBytes = await readFile(resolve(root, 'apps/web/public/ic-003/fixtures/cfr30-sample.webm'))
  const pngBytes = await readFile(resolve(root, 'apps/web/public/ic-003/fixtures/mask-sample.png'))
  const manifest = webPackageManifest(videoBytes, pngBytes)
  const archive = buildZip([
    { name: 'assets.json', data: JSON.stringify(manifest) },
    { name: 'files/mask-sample.png', data: pngBytes },
    { name: 'files/cfr30-sample.webm', data: videoBytes },
  ])
  return {
    archive,
    videoBytes,
    pngBytes,
    videoSha: sha256Of(videoBytes),
    pngSha: sha256Of(pngBytes),
  }
}

function syntheticWav(): Buffer {
  const rate = 8000
  const samples = 2800
  const data = Buffer.alloc(samples * 2)
  for (let index = 0; index < samples; index += 1) {
    data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * index) / rate) * 9000), index * 2)
  }
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

function insertTextAsset(): Record<string, unknown> {
  return {
    id: 'insert-text',
    kind: 'text',
    title: '插入文字素材',
    coverUrl: '',
    tags: ['插入'],
    category: '提示词',
    source: '合成包',
    createdAt: PACKAGE_TIME,
    updatedAt: PACKAGE_TIME,
    data: { content: '待插入的合成正文' },
  }
}

function insertImageAsset(pngBytes: Buffer): Record<string, unknown> {
  return {
    id: 'insert-image',
    kind: 'image',
    title: '插入图片素材',
    coverUrl: '',
    tags: ['插入'],
    category: '参考图',
    source: '合成包',
    createdAt: PACKAGE_TIME,
    updatedAt: PACKAGE_TIME,
    data: {
      dataUrl: '',
      storageKey: 'image:insert',
      fileName: 'mask-sample.png',
      bytes: pngBytes.length,
      mimeType: 'image/png',
      width: 200,
      height: 120,
    },
  }
}

function insertVideoAsset(videoBytes: Buffer): Record<string, unknown> {
  return {
    id: 'insert-video',
    kind: 'video',
    title: '插入视频素材',
    coverUrl: '',
    tags: ['插入'],
    category: '视频',
    source: '合成包',
    createdAt: PACKAGE_TIME,
    updatedAt: PACKAGE_TIME,
    data: {
      url: '',
      storageKey: 'server:insert-video',
      fileName: 'cfr30-sample.webm',
      bytes: videoBytes.length,
      mimeType: 'video/webm',
      width: 320,
      height: 180,
      durationMs: 2008,
    },
  }
}

function insertAudioAsset(audioBytes: Buffer): Record<string, unknown> {
  return {
    id: 'insert-audio',
    kind: 'audio',
    title: '插入音频素材',
    coverUrl: '',
    tags: ['插入'],
    category: '音频',
    source: '合成包',
    createdAt: PACKAGE_TIME,
    updatedAt: PACKAGE_TIME,
    data: {
      url: '',
      storageKey: 'server:insert-audio',
      fileName: 'insert-tone.wav',
      bytes: audioBytes.length,
      mimeType: 'audio/wav',
      durationMs: 350,
    },
  }
}

function insertManifest(videoBytes: Buffer, pngBytes: Buffer, audioBytes: Buffer) {
  return {
    app: 'infinite-canvas',
    version: 1,
    exportedAt: PACKAGE_TIME,
    assets: [
      insertTextAsset(),
      insertImageAsset(pngBytes),
      insertVideoAsset(videoBytes),
      insertAudioAsset(audioBytes),
    ],
    files: [
      {
        storageKey: 'image:insert',
        path: 'files/mask-sample.png',
        mimeType: 'image/png',
        bytes: pngBytes.length,
      },
      {
        storageKey: 'server:insert-video',
        path: 'files/cfr30-sample.webm',
        mimeType: 'video/webm',
        bytes: videoBytes.length,
      },
      {
        storageKey: 'server:insert-audio',
        path: 'files/insert-tone.wav',
        mimeType: 'audio/wav',
        bytes: audioBytes.length,
      },
    ],
  }
}

export async function buildWebPersonalInsertPackage(): Promise<WebPersonalInsertPackage> {
  const videoBytes = await readFile(resolve(root, 'apps/web/public/ic-003/fixtures/cfr30-sample.webm'))
  const pngBytes = await readFile(resolve(root, 'apps/web/public/ic-003/fixtures/mask-sample.png'))
  const audioBytes = syntheticWav()
  const manifest = insertManifest(videoBytes, pngBytes, audioBytes)
  const archive = buildZip([
    { name: 'assets.json', data: JSON.stringify(manifest) },
    { name: 'files/mask-sample.png', data: pngBytes },
    { name: 'files/cfr30-sample.webm', data: videoBytes },
    { name: 'files/insert-tone.wav', data: audioBytes },
  ])
  return {
    archive,
    videoBytes,
    pngBytes,
    audioBytes,
    videoSha: sha256Of(videoBytes),
    pngSha: sha256Of(pngBytes),
    audioSha: sha256Of(audioBytes),
  }
}

export type ExportedPersonalPackage = {
  manifest: {
    app: string
    version: number
    assets: Record<string, unknown>[]
    files: Array<{ storageKey: string; path: string; mimeType: string; bytes: number }>
  }
  files: Map<string, Buffer>
}

function readExportedZip(archive: Buffer): Map<string, Buffer> {
  const eocd = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (eocd < 0) throw new Error('导出 ZIP 缺少目录结尾')
  const entries = archive.readUInt16LE(eocd + 10)
  let cursor = archive.readUInt32LE(eocd + 16)
  const members = new Map<string, Buffer>()
  for (let index = 0; index < entries; index += 1) {
    if (archive.readUInt32LE(cursor) !== 0x02014b50) throw new Error('导出 ZIP 目录头无效')
    const method = archive.readUInt16LE(cursor + 10)
    const compressedSize = archive.readUInt32LE(cursor + 20)
    const uncompressedSize = archive.readUInt32LE(cursor + 24)
    const nameLength = archive.readUInt16LE(cursor + 28)
    const extraLength = archive.readUInt16LE(cursor + 30)
    const commentLength = archive.readUInt16LE(cursor + 32)
    const localOffset = archive.readUInt32LE(cursor + 42)
    const name = archive.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8')
    cursor += 46 + nameLength + extraLength + commentLength
    const nameStart = localOffset + 30
    const localNameLength = archive.readUInt16LE(localOffset + 26)
    const localExtraLength = archive.readUInt16LE(localOffset + 28)
    const dataStart = nameStart + localNameLength + localExtraLength
    const compressed = archive.subarray(dataStart, dataStart + compressedSize)
    const bytes = method === 0 ? Buffer.from(compressed) : inflateRawSync(compressed)
    if (bytes.length !== uncompressedSize) throw new Error('导出 ZIP 条目大小不符')
    members.set(name, bytes)
  }
  return members
}

export function parseExportedPackage(archive: Buffer): ExportedPersonalPackage {
  const members = readExportedZip(archive)
  const raw = members.get('assets.json')
  if (!raw) throw new Error('导出 ZIP 缺少 assets.json')
  const manifest = JSON.parse(raw.toString('utf8')) as ExportedPersonalPackage['manifest']
  return { manifest, files: members }
}

export async function downloadOnClick(
  page: Page,
  action: () => Promise<void>,
): Promise<{ fileName: string; bytes: Buffer }> {
  const downloadPromise = page.waitForEvent('download', { timeout: 10000 })
  await action()
  const download = await downloadPromise
  const path = await download.path()
  if (!path) throw new Error('浏览器未提供下载文件路径')
  return { fileName: download.suggestedFilename(), bytes: await readFile(path) }
}

export async function saveDownload(bytes: Buffer, name: string): Promise<string> {
  await mkdir(personalScreenshotDir, { recursive: true })
  const file = resolve(personalScreenshotDir, name)
  await writeFile(file, bytes)
  return file
}

export async function waitForVideosPlayable(page: Page, expected: number): Promise<void> {
  await expect(page.getByTestId('personal-asset-video')).toHaveCount(expected, { timeout: 15000 })
  await page.waitForFunction(
    (count) => {
      const videos = [
        ...document.querySelectorAll<HTMLVideoElement>('video[data-testid="personal-asset-video"]'),
      ]
      return videos.length === count && videos.every((video) => video.readyState >= 2 && video.videoWidth > 0)
    },
    expected,
    { timeout: 15000 },
  )
}

export function cardById(page: Page, entryId: string): Locator {
  return page.locator(`[data-testid="personal-asset-item"][data-entry-id="${entryId}"]`)
}

export async function fetchGrantBytesForEntry(
  services: WebServices,
  cookie: string,
  workspaceId: string,
  entryId: string,
  purpose: 'preview' | 'transfer' = 'transfer',
): Promise<Buffer> {
  const response = await fetch(
    `${services.apiBase}/v1/workbench/workspaces/${workspaceId}/workbenches/ic/personal-assets/entries/${entryId}/read-grants`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ purpose }),
    },
  )
  if (response.status !== 201) throw new Error(`读取授权失败: ${response.status} ${await response.text()}`)
  const body = (await response.json()) as { grant: { url: string; method: string } }
  const fetched = await fetch(body.grant.url, { method: body.grant.method })
  if (fetched.status !== 200) throw new Error(`授权读取失败: ${fetched.status}`)
  return Buffer.from(await fetched.arrayBuffer())
}
