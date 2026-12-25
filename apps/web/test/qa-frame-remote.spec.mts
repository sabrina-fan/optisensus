import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from '@playwright/test'
import { generateSyntheticClip, type SyntheticClip } from '../../api/test/support/frame-studio-ffmpeg.mts'
import { runQaFrameRemoteScenario } from './support/qa-frame-remote-flow.mts'
import {
  startQaFrameRemoteServices,
  type QaFrameRemoteServices,
} from './support/qa-frame-remote-services.mts'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const evidenceDir = resolve(root, '.scratch/delivery/evidence/qa-frame')

test.describe.configure({ mode: 'serial' })

let services: QaFrameRemoteServices
let rotatedClip: SyntheticClip
let nonzeroClip: SyntheticClip

test.beforeAll(async () => {
  await mkdir(evidenceDir, { recursive: true })
  rotatedClip = await generateSyntheticClip({ fileName: 'rotated-90.mp4', rotation: 90 })
  nonzeroClip = await generateSyntheticClip({
    fileName: 'nonzero-start.mp4',
    startOffsetSeconds: 0.75,
    colors: ['#ff0000', '#00ff00', '#0000ff'],
  })
  services = await startQaFrameRemoteServices()
})

test.afterAll(async () => {
  await services?.close()
  await rotatedClip?.cleanup().catch(() => undefined)
  await nonzeroClip?.cleanup().catch(() => undefined)
})

test('真实远端中台与本地 COS 模拟目录：macOS 网页取帧重开、错摘要、预览过期复用与撤权、Windows 复验准备', async ({
  page,
}) => {
  test.setTimeout(420_000)
  await runQaFrameRemoteScenario(
    page,
    services,
    evidenceDir,
    { rotatedClipPath: rotatedClip.path, nonzeroClipPath: nonzeroClip.path },
    { expectedPlatformVersion: process.env.QA_FRAME_EXPECTED_PLATFORM_VERSION },
  )
})
