import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Locator, type Page, type Response } from '@playwright/test'
import { root } from './identity-fixtures.mts'
import { permissionApiRequest, type ApiResult } from './permissions-web-api.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'

const JM013_SCREENSHOT_DIR = resolve(root, '.scratch/delivery/evidence/JM-013')
export const LINE = '今天天气很好，我们一起去公园散步'
export const MISSING_TAIL = '今天天气很好，我们一起去'

export async function jm013Screenshot(page: Page, name: string): Promise<void> {
  await mkdir(JM013_SCREENSHOT_DIR, { recursive: true })
  await page.screenshot({ path: resolve(JM013_SCREENSHOT_DIR, name), fullPage: true })
}

export async function jm013PanelScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(JM013_SCREENSHOT_DIR, { recursive: true })
  const panel = page.getByTestId('segment-review-panel')
  await panel.scrollIntoViewIfNeeded()
  await panel.screenshot({ path: resolve(JM013_SCREENSHOT_DIR, name) })
}

export function wavBytes(frequency: number, seconds: number, rate = 16000): Buffer {
  const samples = Math.round(rate * seconds)
  const data = Buffer.alloc(samples * 2)
  for (let index = 0; index < samples; index += 1) {
    const envelope = 0.8 + 0.2 * Math.sin((2 * Math.PI * 2.5 * index) / rate)
    const sample = frequency > 0 ? Math.sin((2 * Math.PI * frequency * index) / rate) * 0.35 * envelope : 0
    data.writeInt16LE(Math.round(sample * 32767), index * 2)
  }
  const header = Buffer.alloc(44)
  header.write('RIFF', 0, 'ascii')
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVE', 8, 'ascii')
  header.write('fmt ', 12, 'ascii')
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36, 'ascii')
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

function timelineOf(text: string): Record<string, unknown> {
  return {
    schemaVersion: '1.0',
    text,
    simplifiedText: text,
    normalizedText: text.replace(/[^\u4e00-\u9fff]/gu, ''),
    sentences: [
      {
        index: 0,
        text,
        simplifiedText: text,
        normalizedText: text.replace(/[^\u4e00-\u9fff]/gu, ''),
        beginMs: 0,
        endMs: 2000,
        timingGap: false,
        timingReason: null,
        words: [],
      },
    ],
    timingGaps: [],
    sentenceCount: 1,
    wordCount: 0,
    gapCount: 0,
    repeatedLinesPreserved: true,
  }
}

function analysisEvidence(input: {
  durationMs: number
  silenceIntervals?: { beginMs: number; endMs: number }[]
}): Record<string, unknown> {
  const durationMs = input.durationMs
  const intervals = input.silenceIntervals ?? []
  const silenceTotal = intervals.reduce((sum, item) => sum + item.endMs - item.beginMs, 0)
  return {
    schemaVersion: '1.0',
    timeBase: 'milliseconds',
    audio: {
      original: { formatName: 'wav', sampleRate: 16000, channels: 1, durationMs },
      normalized: { sampleRate: 16000, channels: 1, durationMs },
    },
    silence: { noiseDb: -40, minDurationMs: 1500, intervals, totalMs: silenceTotal },
    voice: { source: 'model', intervals: [{ beginMs: 0, endMs: durationMs }], totalMs: durationMs },
    localVoice: {
      frameMs: 20,
      energyDb: -40,
      minVoiceMs: 160,
      minSilenceMs: 250,
      padMs: 60,
      intervals: [{ beginMs: 0, endMs: durationMs }],
      totalMs: durationMs,
    },
    voiceComparison: {
      overlapMs: durationMs,
      cloudVoiceMs: durationMs,
      localVoiceMs: durationMs,
      consistent: true,
    },
    speechRate: {
      value: null,
      spokenCharacters: 0,
      effectiveMs: null,
      excludedPauseMs: 0,
      wordCount: 0,
      timedWordCount: 0,
    },
    review: { required: false, reasons: [] },
  }
}

export function setSegmentReviewScenario(
  services: NarrationWebServices,
  heard: string,
  options: { durationMs?: number; silenceIntervals?: { beginMs: number; endMs: number }[] } = {},
): void {
  const durationMs = options.durationMs ?? 2400
  services.simulator.setSpeechScenario({ timeline: timelineOf(heard) })
  services.simulator.setAnalysisScenario({
    durationMs,
    evidence: analysisEvidence({ durationMs, silenceIntervals: options.silenceIntervals ?? [] }),
  })
}

export function resetSegmentReviewScenario(services: NarrationWebServices): void {
  services.simulator.setSpeechScenario(undefined)
  services.simulator.setAnalysisScenario(undefined)
}

function workspaceJmBase(services: NarrationWebServices): string {
  return `/v1/workbench/workspaces/${services.workspaceId}/workbenches/jm`
}

function libraryBase(services: NarrationWebServices): string {
  return `${workspaceJmBase(services)}/jm/library`
}

function taskBase(services: NarrationWebServices): string {
  return `${workspaceJmBase(services)}/projects/${services.projectId}/jm/tasks`
}

async function ownerApi(
  services: NarrationWebServices,
  method: string,
  path: string,
  body?: unknown,
): Promise<ApiResult> {
  return permissionApiRequest(services.apiBase, path, {
    method,
    cookie: services.ownerCookie,
    ...(body === undefined ? {} : { body }),
  })
}

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

async function uploadLibraryMedia(
  services: NarrationWebServices,
  libraryId: string,
  input: { role: 'person' | 'voice'; fileName: string; contentType: string; bytes: Buffer },
): Promise<void> {
  const base = `${libraryBase(services)}/${libraryId}`
  const started = await ownerApi(services, 'POST', `${base}/uploads`, {
    role: input.role,
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: input.bytes.length,
  })
  assert.equal(started.status, 201, `创建素材上传失败: ${started.text}`)
  const upload = started.body.upload as {
    uploadId: string
    partSizeBytes: number
    partCount: number
    uploadGrant: { url: string; method: string }
  }
  for (let partNumber = 1; partNumber <= upload.partCount; partNumber += 1) {
    const offset = (partNumber - 1) * upload.partSizeBytes
    const part = input.bytes.subarray(offset, offset + upload.partSizeBytes)
    const separator = upload.uploadGrant.url.includes('?') ? '&' : '?'
    const response = await fetch(`${upload.uploadGrant.url}${separator}partNumber=${partNumber}`, {
      method: upload.uploadGrant.method,
      headers: { 'Content-Type': input.contentType },
      body: part as unknown as BodyInit,
    })
    assert.equal(response.status, 200, `上传素材分片 ${partNumber} 失败: ${await response.text()}`)
  }
  const completed = await ownerApi(services, 'POST', `${base}/uploads/${upload.uploadId}/complete`, {
    sha256: sha256Hex(input.bytes),
  })
  assert.equal(completed.status, 201, `完成素材上传失败: ${completed.text}`)
}

async function createVoiceLibrary(services: NarrationWebServices, voiceHz: number): Promise<string> {
  const created = await ownerApi(services, 'POST', libraryBase(services), {
    name: 'JM-013 音色参考库',
    purpose: 'narration',
    authorization: { allowedProjects: 'all', externalTransmission: true, validUntil: null },
  })
  assert.equal(created.status, 201, `创建素材库失败: ${created.text}`)
  const library = created.body.library as { id: string }
  await uploadLibraryMedia(services, library.id, {
    role: 'person',
    fileName: '合成人物.mp4',
    contentType: 'video/mp4',
    bytes: Buffer.from('synthetic-jm-013-person-reference', 'utf8'),
  })
  await uploadLibraryMedia(services, library.id, {
    role: 'voice',
    fileName: '音色参考.mp3',
    contentType: 'audio/mpeg',
    bytes: wavBytes(voiceHz, 2.4),
  })
  return library.id
}

export async function createSegmentReviewTask(
  services: NarrationWebServices,
  options: { name: string; segments: string[]; voiceHz?: number },
): Promise<string> {
  const libraryId = options.voiceHz === undefined ? null : await createVoiceLibrary(services, options.voiceHz)
  const created = await ownerApi(services, 'POST', taskBase(services), {
    name: options.name,
    kind: 'narration',
    script: options.segments.join('\n'),
    scene: 'JM-013 合成场景',
    speed: 1,
    budget: 100,
    segments: options.segments.map((text) => ({ text })),
  })
  assert.equal(created.status, 201, `创建复核任务失败: ${created.text}`)
  const task = created.body.task as { id: string }
  if (libraryId !== null) {
    const applied = await ownerApi(services, 'POST', `${taskBase(services)}/${task.id}/apply-library`, {
      libraryId,
    })
    assert.equal(applied.status, 200, `套用素材库失败: ${applied.text}`)
  }
  return task.id
}

export async function uploadSegmentViaApi(
  services: NarrationWebServices,
  taskId: string,
  index: number,
  bytes: Buffer,
  fileName: string,
): Promise<void> {
  const base = `${taskBase(services)}/${taskId}/segments/${index}/uploads`
  const started = await ownerApi(services, 'POST', base, {
    fileName,
    contentType: 'video/mp4',
    byteSize: bytes.length,
  })
  assert.equal(started.status, 201, `创建片段上传失败: ${started.text}`)
  const upload = started.body.upload as {
    uploadId: string
    partSizeBytes: number
    partCount: number
    uploadGrant: { url: string; method: string }
  }
  for (let partNumber = 1; partNumber <= upload.partCount; partNumber += 1) {
    const offset = (partNumber - 1) * upload.partSizeBytes
    const part = bytes.subarray(offset, offset + upload.partSizeBytes)
    const separator = upload.uploadGrant.url.includes('?') ? '&' : '?'
    const response = await fetch(`${upload.uploadGrant.url}${separator}partNumber=${partNumber}`, {
      method: upload.uploadGrant.method,
      headers: { 'Content-Type': 'video/mp4' },
      body: part as unknown as BodyInit,
    })
    assert.equal(response.status, 200, `上传片段分片 ${partNumber} 失败: ${await response.text()}`)
  }
  const completed = await ownerApi(services, 'POST', `${base}/${upload.uploadId}/complete`, {
    sha256: sha256Hex(bytes),
  })
  assert.equal(completed.status, 201, `完成片段上传失败: ${completed.text}`)
}

export function taskItem(page: Page, taskId: string): Locator {
  return page.locator(`[data-testid="narration-task-item"][data-task-id="${taskId}"]`)
}

export async function openSegmentReviewTask(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
): Promise<void> {
  const loaded = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname.endsWith(`/tasks/${taskId}/segment-reviews`),
  )
  await taskItem(page, taskId).click()
  const response = await loaded
  expect(response.status()).toBe(200)
  await expect(page.getByTestId('segment-review-panel')).toBeVisible()
  await expect(page.getByTestId('segment-review-loading')).toHaveCount(0)
}

export async function actAndWaitForPath(
  page: Page,
  method: string,
  suffix: string,
  expectedStatus: number,
  action: () => Promise<void>,
): Promise<Response> {
  const waited = page.waitForResponse(
    (response) => response.request().method() === method && new URL(response.url()).pathname.endsWith(suffix),
  )
  await action()
  const response = await waited
  expect(response.status(), `请求 ${method} ${suffix} 响应 ${response.status()}`).toBe(expectedStatus)
  return response
}

export async function uploadClipThroughUi(
  page: Page,
  index: number,
  file: { name: string; mimeType: string; buffer: Buffer },
  expectedStatus: number,
): Promise<void> {
  const waited = page.waitForResponse((response) => {
    if (response.request().method() !== 'POST') return false
    const pathname = new URL(response.url()).pathname
    return new RegExp(`/segments/${index}/uploads/[^/]+/complete$`, 'u').test(pathname)
  })
  await page.getByTestId(`segment-file-input-${index}`).setInputFiles(file)
  const response = await waited
  expect(response.status()).toBe(expectedStatus)
}

async function pauseTaskRead(page: Page, webBase: string, suffix: string) {
  let signal!: () => void
  let release!: () => void
  const started = new Promise<void>((resolve) => {
    signal = resolve
  })
  const paused = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    (url) => url.origin === new URL(webBase).origin && url.pathname.endsWith(suffix),
    async (route) => {
      signal()
      await paused
      await route.continue()
    },
    { times: 1 },
  )
  return { started, release }
}

export async function reviewReplacement(services: NarrationWebServices, taskId: string, payload: unknown) {
  await uploadSegmentViaApi(services, taskId, 0, wavBytes(220, 2.4), '替换版.mp4')
  const path = `${taskBase(services)}/${taskId}/segments/0/review`
  const response = await ownerApi(services, 'POST', path, payload)
  expect(response.status).toBe(200)
  const review = response.body.review as { status: string; versionId: string }
  expect(review.status).toBe('passed')
  return review.versionId
}

export async function openReviewedDialog(page: Page, services: NarrationWebServices, taskId: string) {
  const task = await pauseTaskRead(page, services.webBase, `/tasks/${taskId}`)
  const reviews = await pauseTaskRead(page, services.webBase, `/tasks/${taskId}/segment-reviews`)
  const button = page.getByTestId('segment-confirm-button-0')
  const path = (action: string) => `/tasks/${taskId}/segments/0/${action}`
  try {
    const review = await actAndWaitForPath(page, 'POST', path('review'), 200, () =>
      page.getByTestId('segment-review-button-0').click(),
    )
    await task.started
    await expect(page.getByTestId('segment-state-0')).toHaveAttribute('data-state', 'passed')
    expect(await button.isDisabled()).toBe(true)
    task.release()
    await reviews.started
    expect(await button.isDisabled()).toBe(true)
    reviews.release()
    await button.click()
    const dialog = page.getByTestId('segment-confirm-dialog-0')
    await expect(dialog).toBeVisible()
    const versionId = await page.getByTestId('segment-card-0').getAttribute('data-active-version-id')
    expect(versionId).toBeTruthy()
    await expect(dialog).toHaveAttribute('data-version-id', versionId!)
    await expect(dialog).toContainText('v1')
    await page.getByTestId('segment-confirm-cancel-0').click()
    const grant = await actAndWaitForPath(page, 'POST', path('read-grants'), 200, () =>
      page.getByTestId('segment-preview-button-0').click(),
    )
    expect(grant.request().postDataJSON()).toEqual({ purpose: 'preview', versionId })
    await expect(page.getByTestId('segment-preview-player-0')).toHaveAttribute('data-version-id', versionId!)
    await button.click()
    await expect(dialog).toHaveAttribute('data-version-id', versionId!)
    return { versionId, review }
  } finally {
    task.release()
    reviews.release()
  }
}
