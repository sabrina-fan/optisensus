import type { Page } from '@playwright/test'
import { fullCapabilities, invocation, submitResult } from './video-generation-fixtures.mts'

export type Capture = {
  analyze: Record<string, unknown>[]
  generate: Record<string, unknown>[]
  lastProfile: string
  popostWrites: number
  recovered?: unknown
  generateFailures?: number
  analyzeFailures?: number
}

function videoProfile(profileKey: string, displayName: string, duration: string[], defaultValue: string) {
  return fullCapabilities({
    profileKey,
    displayName,
    capabilities: ['generation.video', 'generation.role.video_reference'],
    parameters: {
      prompt: { type: 'string', required: true, minLength: 1, maxLength: 400 },
      duration: { type: 'enum', required: true, default: defaultValue, enum: duration },
      aspectRatio: { type: 'enum', required: false, default: '16:9', enum: ['16:9', '9:16'] },
    },
  })
}

function capabilityProfiles(purpose: string) {
  if (purpose === 'speech.transcribe') {
    return [
      fullCapabilities({
        profileKey: 'hypit-speech',
        purpose,
        displayName: '合成语音识别',
        capabilities: ['speech.transcribe'],
        parameters: { language: { type: 'string', required: false, default: 'zh' } },
      }),
    ]
  }
  if (purpose === 'text.generate') {
    return [
      fullCapabilities({
        profileKey: 'hypit-text',
        purpose,
        displayName: '合成多模态模型',
        capabilities: ['text.generate', 'vision.analyze'],
        parameters: {},
      }),
    ]
  }
  return [
    videoProfile('hypit-video-a', '视频模型 A', ['4', '5', '8', '10'], '4'),
    videoProfile('hypit-video-b', '视频模型 B', ['5', '8', '10'], '5'),
  ]
}

function readGrant(url: string, versionId: string, purpose: string) {
  return {
    status: 'ok',
    grant: {
      grantId: 'grant_ic_013',
      url,
      method: 'GET',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      purpose,
      versionId,
    },
  }
}

async function registerAssetRoutes(page: Page, webBase: string): Promise<void> {
  await page.route(/\/assets\/[^/]+\/versions\/[^/]+\/read-grants$/u, (route) => {
    const match = /\/versions\/([^/]+)\/read-grants$/u.exec(new URL(route.request().url()).pathname)
    const body = route.request().postDataJSON() as { purpose?: string }
    return route.fulfill({
      json: readGrant(
        webBase + '/ic-013/fixtures/cuts.mp4',
        decodeURIComponent(match?.[1] ?? 'av_source'),
        body.purpose ?? 'preview',
      ),
    })
  })
}

function personalEntry() {
  return {
    id: 'personal-video-1',
    kind: 'video',
    title: '海边个人素材',
    content: null,
    assetVersionId: 'av_personal',
    file: {
      assetVersionId: 'av_personal',
      fileName: 'beach.mov',
      contentType: 'video/quicktime',
      byteSize: 29_886,
      sha256: 'b'.repeat(64),
      width: 480,
      height: 270,
      durationMs: 3000,
    },
    tags: ['旅行'],
    category: '人物',
    source: null,
    metadata: null,
    createdAt: '2026-12-26T00:00:00.000Z',
    updatedAt: '2026-12-26T00:00:00.000Z',
    references: [],
  }
}

async function registerPersonalRoutes(page: Page, webBase: string): Promise<void> {
  await page.route(/\/personal-assets$/u, (route) =>
    route.fulfill({
      json: {
        status: 'ok',
        entries: [personalEntry()],
        receipt: {
          receiptId: null,
          revision: 1,
          digest: 'c'.repeat(64),
          entryCount: 1,
          savedAt: null,
        },
        count: 1,
        total: 1,
      },
    }),
  )
  await page.route(/\/personal-assets\/entries\/personal-video-1\/read-grants$/u, (route) =>
    route.fulfill({
      json: {
        ...readGrant(webBase + '/ic-013/fixtures/cuts.mp4', 'av_personal', 'transfer'),
        grant: {
          ...readGrant(webBase + '/ic-013/fixtures/cuts.mp4', 'av_personal', 'transfer').grant,
          entryId: 'personal-video-1',
        },
      },
    }),
  )
}

async function registerCapabilities(page: Page): Promise<void> {
  await page.route(/\/models\/capabilities\?/u, (route) => {
    const purpose = new URL(route.request().url()).searchParams.get('purpose') ?? ''
    return route.fulfill({ json: { status: 'ok', profiles: capabilityProfiles(purpose) } })
  })
}

async function registerAnalysisRoute(page: Page, capture: Capture): Promise<void> {
  let firstAnalysis = true
  await page.route(/\/hypit\/analyze$/u, async (route) => {
    capture.analyze.push(route.request().postDataJSON() as Record<string, unknown>)
    if ((capture.analyzeFailures ?? 0) > 0) {
      capture.analyzeFailures = (capture.analyzeFailures ?? 1) - 1
      return route.fulfill({ status: 422, json: { code: 'HYPIT_FAILED', message: '分析明确失败' } })
    }
    if (firstAnalysis) {
      firstAnalysis = false
      await new Promise((done) => setTimeout(done, 4000))
    }
    await route
      .fulfill({
        json: {
          plan: {
            brief: '换成海边场景',
            timeline: '0–1 秒 红色画面，1–2 秒 绿色画面，2–3 秒 蓝色画面。',
            cuts: [1, 2],
            transcript: '海风吹过沙滩。',
            prompt: '沿海岸线缓慢推镜。',
          },
        },
      })
      .catch(() => undefined)
  })
}

async function registerGenerationRoutes(page: Page, capture: Capture): Promise<void> {
  await registerVideoPrices(page, capture)
  await page.route(/\/models\/generate$/u, (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>
    capture.generate.push(body)
    capture.lastProfile = typeof body.profileKey === 'string' ? body.profileKey : ''
    if ((capture.generateFailures ?? 0) > 0) {
      capture.generateFailures = (capture.generateFailures ?? 1) - 1
      return route.fulfill({
        status: 504,
        json: { code: 'GATEWAY_TIMEOUT', message: '视频提交超时，请继续查询' },
      })
    }
    return route.fulfill({ json: pendingOrder(capture.lastProfile, false) })
  })
  await page.route(/\/models\/generate\/video\/collect$/u, (route) =>
    route.fulfill({
      json: {
        status: 'ok',
        ...submitResult({
          invocation: invocation({
            invocationId: 'inv_1',
            status: 'succeeded',
            profileKey: capture.lastProfile,
          }),
        }),
      },
    }),
  )
}

async function registerModelRoutes(page: Page, capture: Capture): Promise<void> {
  await registerCapabilities(page)
  await registerAnalysisRoute(page, capture)
  await registerGenerationRoutes(page, capture)
}

async function registerPopostRoutes(page: Page, capture: Capture): Promise<void> {
  await page.route(/\/popost\/engines$/u, (route) => route.fulfill({ json: { engines: [] } }))
  await page.route(/\/popost\/projects$/u, (route) => {
    if (route.request().method() !== 'GET') {
      capture.popostWrites += 1
      return route.fulfill({ status: 500, json: { message: '测试不应自动创建工程' } })
    }
    return route.fulfill({ json: { projects: [] } })
  })
}

export async function setRoutes(page: Page, webBase: string, capture: Capture): Promise<void> {
  await registerAssetRoutes(page, webBase)
  await registerPersonalRoutes(page, webBase)
  await registerModelRoutes(page, capture)
  await registerPopostRoutes(page, capture)
}

async function registerVideoPrices(page: Page, capture: Capture) {
  await page.route(/\/models\/generate\/video\/quote$/u, (route) =>
    route.fulfill({
      json: {
        status: 'ok',
        quote: {
          source: 'unknown',
          estimate: null,
          available: 10000000,
          priceVersion: 'unpriced-test',
          confirmation: 'a'.repeat(64),
        },
      },
    }),
  )
  await page.route(/\/models\/generate\/video\/orders$/u, (route) =>
    route.fulfill({ json: { status: 'ok', orders: [] } }),
  )
  await page.route(/\/models\/generate\/video\/recover$/u, (route) => {
    capture.recovered = route.request().postDataJSON() as unknown
    return route.fulfill({ json: pendingOrder(capture.lastProfile, true) })
  })
}

function pendingOrder(profileKey: string, replayed: boolean) {
  return {
    status: 'ok',
    ...submitResult({
      invocation: invocation({ invocationId: 'inv_1', status: 'pending', profileKey }),
      generation: null,
      registered: [],
    }),
    replayed,
  }
}
