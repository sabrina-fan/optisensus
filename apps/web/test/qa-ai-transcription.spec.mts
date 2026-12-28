import { expect, test, type Page } from '@playwright/test'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import { startNarrationWebServices } from './support/jm-001-narration-web-services.mts'
import {
  createJm004Task,
  openNarrationPage,
  uploadJm004Benchmark,
} from './support/jm-004-transcription-web-flow.mts'

type NarrationServices = Awaited<ReturnType<typeof startNarrationWebServices>>

async function seedBailianProfiles(services: NarrationServices): Promise<void> {
  const model = 'qwen-audio-3.0-asr-flash'
  await configureWebModelBudget(
    services.apiBase,
    { cookie: services.ownerCookie, userId: services.ownerUserId },
    {
      workspaceId: services.workspaceId,
      workbench: 'jm',
      model,
      operation: 'speech.transcribe',
      taskKind: 'speech',
    },
  )
  services.simulator.seedCredential(services.namespace, {
    alias: 'qa-asr',
    provider: 'bailian',
    mode: 'encrypted',
    secret: 'synthetic-asr',
  })
  services.simulator.seedProfile(services.namespace, {
    purpose: 'speech.transcribe',
    profileKey: 'qa-dual',
    displayName: '合成双提示',
    provider: 'bailian',
    credentialAlias: 'qa-asr',
    modelId: model,
    capabilities: ['speech.transcribe'],
    parameters: {
      hints: { type: 'string', required: false },
      prompt: { type: 'string', required: false },
    },
  })
  services.simulator.seedProfile(services.namespace, {
    purpose: 'speech.transcribe',
    profileKey: 'qa-words',
    displayName: '合成独立热词',
    provider: 'bailian',
    credentialAlias: 'qa-asr',
    modelId: model,
    capabilities: ['speech.transcribe'],
    parameters: {
      keywords: { type: 'string', required: false },
      hotwordWeight: { type: 'integer', required: false, min: 1, max: 50 },
    },
  })
}

test('JM-004 切换档案后按长度选择模式，无可用模式时禁止提交，保留的热词可清空', async ({ page }) => {
  const services = await startNarrationWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked, [services.assetsBase])
    for (const [profileKey, limit] of [
      ['qa-max4', { maxLength: 4 }],
      ['qa-max5', { maxLength: 5 }],
      ['qa-min6', { minLength: 6 }],
    ] as const) {
      services.simulator.seedProfile(services.namespace, {
        purpose: 'speech.transcribe',
        profileKey,
        displayName: '合成语音转写',
        modelId: 'synthetic-asr',
        provider: 'http',
        credentialAlias: 'vendor-speech',
        capabilities: ['speech.transcribe'],
        parameters: { transcribeModel: { type: 'string', required: false, ...limit } },
      })
    }
    await loginNarration(page, services)
    await openNarrationPage(page, services, true)
    await createJm004Task(page)
    await uploadJm004Benchmark(page, services)
    const profile = page.getByTestId('transcription-model-select')
    const mode = page.getByTestId('transcription-mode-select')
    const start = page.getByTestId('transcription-start-button')
    const keywords = page.getByTestId('transcription-keywords-input')
    await profile.selectOption('speech-primary')
    await keywords.fill('合成词')
    await expect(start).toBeEnabled()
    await profile.selectOption('qa-max4')
    await expect(mode).toBeDisabled()
    await expect(start).toBeDisabled()
    await expect(page.getByTestId('transcription-mode-unavailable')).toContainText('无可用识别模式')
    await expect(keywords).toBeDisabled()
    await expect(keywords).toHaveValue('合成词')
    await page.getByTestId('narration-transcription').screenshot({ path: test.info().outputPath('mode.png') })
    await page.getByTestId('transcription-keywords-clear').click()
    await expect(keywords).toHaveValue('')
    await expect(start).toBeDisabled()
    for (const [key, expected] of [
      ['qa-max5', 'small'],
      ['qa-min6', 'medium'],
    ] as const) {
      await profile.selectOption(key)
      await expect(mode).toHaveValue(expected)
      await expect(mode.locator('option')).toHaveCount(1)
      await expect(start).toBeEnabled()
    }
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

async function prepareBailian(page: Page, services: NarrationServices, blocked: string[], profile: string) {
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  await seedBailianProfiles(services)
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  await createJm004Task(page)
  await uploadJm004Benchmark(page, services)
  await page.getByTestId('transcription-model-select').selectOption(profile)
  const submissions: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/transcribe')) {
      submissions.push(request.method())
    }
  })
  const start = page.getByTestId('transcription-start-button')
  return { start, submissions }
}

test('JM-004 百炼双提示超限时保留热词并在浏览器阻止转写请求', async ({ page }) => {
  const services = await startNarrationWebServices()
  try {
    const blocked: string[] = []
    const { start, submissions } = await prepareBailian(page, services, blocked, 'qa-dual')
    const terms = '合成'.repeat(92) + '𠀀末'
    const keywords = page.getByTestId('transcription-keywords-input')
    await keywords.fill(terms)
    await start.click()
    await expect(page.getByTestId('transcription-run-error')).toContainText(
      '百炼转写提示合计 402 码点，最多 400 码点',
    )
    await expect(keywords).toHaveValue(terms)
    expect(submissions).toEqual([])
    await page
      .getByTestId('narration-transcription')
      .screenshot({ path: test.info().outputPath('total.png') })
    await keywords.fill(terms.slice(0, -1))
    const accepted = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/transcribe'),
    )
    await start.click()
    expect((await accepted).status()).toBe(202)
    expect(submissions).toEqual(['POST'])
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('JM-004 百炼独立热词不合法时保留输入，修正后才提交一次', async ({ page }) => {
  const services = await startNarrationWebServices()
  try {
    const blocked: string[] = []
    const { start, submissions } = await prepareBailian(page, services, blocked, 'qa-words')
    const keywords = page.getByTestId('transcription-keywords-input')
    const weight = page.getByTestId('model-param-hotwordWeight')
    for (const [words, value, message] of [
      ['甲', '', '指定权重'],
      ['甲', '6', '1 至 5 或 50'],
      ['', '3', '填写热词'],
      ['甲'.repeat(16), '3', '15 个字符'],
    ] as const) {
      await keywords.fill(words)
      await weight.fill(value)
      await start.click()
      await expect(page.getByTestId('transcription-run-error')).toContainText(message)
      await expect(keywords).toHaveValue(words)
      await expect(weight).toHaveValue(value)
      expect(submissions).toEqual([])
    }
    await page
      .getByTestId('narration-transcription')
      .screenshot({ path: test.info().outputPath('words.png') })
    await keywords.fill('甲')
    const accepted = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/transcribe'),
    )
    await start.click()
    expect((await accepted).status()).toBe(202)
    expect(submissions).toEqual(['POST'])
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
