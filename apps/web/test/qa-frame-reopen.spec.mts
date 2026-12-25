import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from '@playwright/test'
import { generateSyntheticClip, type SyntheticClip } from '../../api/test/support/frame-studio-ffmpeg.mts'
import {
  startFrameStudioWebServices,
  type FrameStudioWebServices,
} from './support/frame-studio-web-services.mts'
import { runQaFrameScenario } from './support/qa-frame-reopen-flow.mts'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const evidenceDir = resolve(root, '.scratch/delivery/evidence/qa-frame')

test.describe.configure({ mode: 'serial' })

let services: FrameStudioWebServices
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
  services = await startFrameStudioWebServices({ additionalClips: [rotatedClip, nonzeroClip] })
})

test.afterAll(async () => {
  await services?.close()
})

test('QA-FRAME 跨机准备：旋转/非零起点真实网页取帧、输出/已有来源、重开核对与后台逐单对账', async ({
  page,
}) => {
  await runQaFrameScenario(page, services, evidenceDir, rotatedClip.path, nonzeroClip.path)
})
