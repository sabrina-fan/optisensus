import { expect, test, type Page } from '@playwright/test'
import { singlePortrait } from '../../api/test/support/jm-008-synthetic-portrait.mts'
import type { SimGenerationConfig } from '../../api/test/support/mp-005-simulator-types.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { createLibrary } from './support/jm-001-narration-web-fixtures.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import {
  createGenerationTaskViaApi,
  openGenerationTask,
  seedGenerationWebProfiles,
  seedGenerationWebUsage,
  WEB_GEN_PROFILE,
} from './support/jm-010-generation-web-flow.mts'
import { videoBill } from './support/jm-cny-gateway.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

const profileKey = 'video-hd-only'
function seed(s: NarrationWebServices) {
  seedGenerationWebProfiles(s)
  const generation: SimGenerationConfig = {
    kinds: ['video'],
    aspectRatios: ['9:16'],
    resolutions: ['720p', '1080p'],
    maxCount: 1,
    referenceRoles: ['reference', 'audio_reference'],
    maxReferences: 8,
    workflows: [],
  }
  const config = {
    purpose: 'video.generate',
    profileKey,
    modelId: 'seedance2.0',
    displayName: '即梦网页积分 2.0',
    provider: 'jimeng',
    capabilities: ['video.generate', 'generation.video'],
    parameters: {
      prompt: { type: 'string', required: true, maxLength: 14500 },
      durationSec: { type: 'integer', min: 4, max: 15, required: true },
    },
    generation,
  } as const
  const profile = s.simulator.seedProfile(s.namespace, {
    ...config,
    capabilities: [...config.capabilities],
    profileKey: 'web-unapproved',
  })
  // modes 由平台发布后派生，创建档案时不接受此字段。
  Object.assign(profile.versions[0]!.config.generation!, { modes: ['multimodal2video'] })
  // 无网页积分授权时目录应隐藏该通道。用声明同一档位集合的合成模型实测可见路径。
  s.simulator.seedProfile(s.namespace, {
    ...config,
    capabilities: [...config.capabilities],
    provider: 'seedance',
    modelId: 'vendor-l-seedance-jm-generated-v1',
    displayName: '合成高清模型',
  })
}
async function task(s: NarrationWebServices, tour: boolean) {
  const segments = [
    { text: '现在从门前出发。', duration: 5 },
    { text: '继续前往下一站。', duration: 5 },
  ]
  const tourLibrary = tour
    ? await createLibrary(s.apiBase, s.ownerCookie, s.workspaceId, {
        name: '带看合成库',
        validUntil: null,
        tourPortrait: singlePortrait(),
      })
    : null
  return createGenerationTaskViaApi(s, {
    name: tour ? '两段带看' : '两段口播',
    profileKey,
    segments,
    ...(tourLibrary ? { tourLibrary } : {}),
  })
}
async function inspect(page: Page, tour: boolean) {
  const segment = tour ? 1 : 2
  const text =
    (tour ? '带看第 1 段' : '口播第 2 段') +
    '需要 480p，当前模型仅支持 720p、1080p。请改选支持 480p 的模型并重新检查。'
  const check = page.getByTestId('narration-task-generate')
  await expect(page.getByTestId('jm-plan-warning')).toHaveText(text)
  await check.scrollIntoViewIfNeeded()
  await page.screenshot({ path: test.info().outputPath('plan.png') })
  await clickAndAwait(page, check, 'POST', '/generate', 409)
  await expect(page.getByTestId('narration-notice')).toContainText(text)
  const submit = page.getByTestId('narration-generation-submit-' + segment)
  await expect(submit).toBeDisabled()
  await expect(page.getByTestId('jm-price-' + segment)).toContainText(text)
  await expect(page.getByTestId('jm-price-' + segment)).not.toContainText('本段可提交')
  if (!tour) {
    await expect(page.getByTestId('narration-generation-submit-1')).toBeEnabled()
    await expect(page.getByTestId('jm-price-1')).toContainText('单独提交首段可能产生费用')
  }
  await submit.scrollIntoViewIfNeeded()
  await page.screenshot({ path: test.info().outputPath('segment.png') })
}
for (const tour of [false, true]) {
  test(
    'JM-010 网页积分未授权隐藏与同档位选择与整单预检零派单 ' + (tour ? '带看' : '口播'),
    async ({ page }) => {
      const bill = videoBill()
      const s = await startNarrationWebServices({
        bill,
        media: true,
        screenshotDir: test.info().outputPath('screens'),
      })
      const blocked: string[] = []
      const posts: string[] = []
      try {
        await blockExternal(page, s.webBase, blocked, [s.assetsBase])
        seed(s)
        await seedGenerationWebUsage(s)
        const id = await task(s, tour)
        await loginNarration(page, s)
        await openNarrationPage(page, s, true)
        await openGenerationTask(page, s, id)
        await expect(
          page.getByTestId('narration-model-select').locator('option[value=web-unapproved]'),
        ).toHaveCount(0)
        page.on('request', (r) => {
          if (r.method() === 'POST') posts.push(new URL(r.url()).pathname)
        })
        await inspect(page, tour)
        const select = page.getByTestId('narration-model-select')
        await select.selectOption(WEB_GEN_PROFILE)
        await expect(page.getByTestId('jm-model-warning')).toHaveCount(0)
        await select.selectOption(profileKey)
        await expect(page.getByTestId('jm-model-warning')).toContainText(
          tour ? '带看各段需要 480p' : '口播续段需要 480p',
        )
        await select.scrollIntoViewIfNeeded()
        await page.screenshot({ path: test.info().outputPath('model.png') })
        expect(posts.filter((p) => p.endsWith('/generate'))).toHaveLength(1)
        expect(posts.filter((p) => /\/generation\/(submit|replace)|\/reserve/u.test(p))).toEqual([])
        expect(blocked).toEqual([])
      } finally {
        const submits = s.simulator.operations.filter((o) => o.kind === 'submit').length
        console.log({ posts, submits, billed: bill.submitted.length })
        await s.close()
        expect(submits).toBe(0)
        expect(bill.submitted).toEqual([])
      }
    },
  )
}
