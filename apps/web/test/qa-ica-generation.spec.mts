import { test, expect, type Page } from '@playwright/test'
import {
  withAssistant,
  observePosts,
  submitQuestion,
  login,
  type Harness,
} from './support/qa-ica-browser.mts'
import { seedVisualProfile } from '../../api/test/support/ic-010-generation-profiles.mts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { invocationOf, submitBody } from '../../api/test/support/mp-005-test-support.mts'
import { canvasBase, canvasDoc } from '../../api/test/support/canvas-assistant-http.mts'
import { modelRequests, modelSubmitBody } from '../../api/test/support/script-video-http-model-helpers.mts'

const profileKey = 'assistant-chat'
const prompt = '  第一镜，风吹过树梢。\n第二镜，窗边一只鸟。  '
const tools = ['generate_image', 'edit_image', 'generate_video', 'generate_audio']

function seed(sim: Harness['modelSimulator'], ns: string, asyncImage: boolean) {
  seedLProfile(sim, ns, { profileKey, modelId: 'assistant-chat-v1' })
  for (const voice of ['authorized-voice-a', 'authorized-voice-b']) {
    seedLProfile(sim, ns, {
      profileKey: 'speaker-' + voice,
      modelId: 'assistant-speech-v1',
      purpose: 'speech.synthesize',
      parameters: {
        voice: { type: 'enum', enum: [voice], required: true, default: voice },
        instructions: { type: 'string', required: false },
      },
    })
  }
  seedVisualProfile(sim, ns, 'image', {
    suffix: asyncImage ? '-async' : '',
    profileKey: 'assistant-image',
  })
  seedVisualProfile(sim, ns, 'video')
}

async function open(page: Page, h: Harness, origin: string, asyncImage = false) {
  page.setDefaultTimeout(10000)
  const { group, project } = await h.scenario('generation')
  const sim = h.modelSimulator
  seed(sim, group.namespace, asyncImage)
  const cookie = group.account.cookie
  const post = (path: string, body: unknown) =>
    h.context().client.request(path, { method: 'POST', cookie, body })
  expect((await post(canvasBase(group), { name: '合成分镜', document: canvasDoc() })).status).toBe(201)
  await login(page, origin, cookie)
  await page.goto(origin + '/ic-010/assistant-lab?workspaceId=' + group.workspaceId)
  const field = (id: string) => page.getByTestId(id)
  await expect(field('canvas-version')).toHaveText('v1')
  for (const name of tools) await field('grant-tool-' + name).check({ timeout: 5000 })
  await expect(field('grant-tool-get_canvas_summary')).not.toBeChecked()
  await field('grant-create').click()
  await expect(field('grant-select').locator('option')).toHaveCount(2)
  await expect(field('grant-token')).toHaveCount(0)
  await field('model-profile-select').selectOption(profileKey)
  await field('grant-select').selectOption({ index: 1 })
  const runs = observePosts(page, '/assistant/run')
  const decisions = observePosts(page, '/media/confirm')
  async function ask(name: string, params: Record<string, unknown>) {
    const invocation = invocationOf(
      await post(
        canvasBase(group).replace(/canvases$/u, 'models/invocations'),
        submitBody('stub-' + name + '-' + runs.length, { profileKey }),
      ),
      202,
    )
    sim.overrideNext(202, {
      contractVersion: '0.7.0',
      traceId: 'trace-gen',
      replayed: false,
      invocation: {
        ...invocation,
        output: {
          text: '',
          toolCalls: [{ name, id: 'gen-call', arguments: { prompt, sourceNodeIds: [], ...params } }],
        },
      },
    })
    await submitQuestion(page, '合成提案 ' + name)
    await expect(field('media-approval')).toBeVisible()
  }
  return {
    field,
    ask,
    decisions,
    runs,
    projectId: project.id,
    cancel: (id: string) =>
      post(
        canvasBase(group).replace(/canvases$/u, 'models/invocations/') + encodeURIComponent(id) + '/cancel',
        {},
      ),
    orders: () => modelRequests(sim).filter((r) => r.body && modelSubmitBody(r).purpose === 'media.generate'),
  }
}

test('IC-010 生图草稿保留来源顺序，明确审批后再回填并可撤销，全程不送生成订单', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const { field, ask, decisions, runs, projectId, orders } = await open(page, h, origin)
    await ask('generate_image', { title: '清晨', sourceNodeIds: ['text-2', 'text-1'], count: 2 })
    await expect(field('generation-sources').locator('li')).toHaveText([/第二段/u, /合成笔记/u])
    expect(await field('generation-prompt').textContent()).toBe(prompt)
    await expect(field('media-confirm')).toBeDisabled()
    await field('media-project').selectOption(projectId)
    await field('media-model').selectOption('assistant-image')
    await expect(field('media-model').locator('option')).toHaveCount(2)
    await expect(field('generation-mode')).toHaveValue('')
    await expect(field('media-confirm')).toBeDisabled()
    await field('generation-mode').selectOption('draft')
    await expect(field('media-confirm')).toContainText('草稿')
    expect(decisions).toHaveLength(0)
    await field('media-confirm').click()
    await expect(field('media-result')).toContainText('草稿')
    expect(decisions).toEqual([
      {
        turnKey: runs[0]?.idempotencyKey,
        expectedVersion: 1,
        projectId,
        profileKey: 'assistant-image',
        expectedModel: { modelId: 'assistant-image-v1', configVersion: 1 },
        generationMode: 'draft',
      },
    ])
    await expect(field('canvas-version')).toHaveText('v1')
    await field('media-result').screenshot({ path: test.info().outputPath('draft.png') })
    await page.reload()
    await expect(field('media-result')).toContainText('未调用')
    await field('change-list').getByRole('button').click()
    await field('change-confirm').click()
    await expect(field('canvas-version')).toHaveText('v2')
    await field('change-undo').click()
    await expect(field('canvas-version')).toHaveText('v3')
    await expect(field('canvas-summary')).toHaveAttribute('data-nodes', '2')
    expect(orders()).toHaveLength(0)
  })
})

type Flow = Awaited<ReturnType<typeof open>>
async function execute({ field, projectId }: Flow, profile: string) {
  await field('media-project').selectOption(projectId)
  await field('media-model').selectOption(profile, { timeout: 5000 })
  await expect(field('generation-mode')).toHaveValue('')
  await field('generation-mode').selectOption('execute')
  await expect(field('media-approval').getByRole('alert')).toContainText('消耗模型用量')
  await expect(field('media-confirm')).toContainText('计费')
  await field('media-approval').screenshot({ path: test.info().outputPath('approval.png') })
  await field('media-confirm').click()
}

test('IC-010 两图调用断线重开仅查原单，核对归档，独立回填后再授权逆序编辑', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const flow = await open(page, h, origin, true)
    const { field, ask, orders, decisions, projectId, runs } = flow
    await ask('generate_image', { title: '清晨', count: 2 })
    expect(orders()).toHaveLength(0)
    await page.route(
      '**/assistant/media/confirm',
      async (route) => {
        const res = await route.fetch()
        expect(res.status()).toBe(202)
        await route.abort()
      },
      { times: 1 },
    )
    await execute(flow, 'assistant-image')
    await expect(field('media-recover')).toBeEnabled()
    await expect(field('change-empty')).toBeVisible()
    await page.reload()
    await expect(field('media-approval')).toContainText('assistant-image-async-v1')
    await expect(field('media-confirm')).toHaveCount(0)
    expect(orders()).toHaveLength(1)
    await field('media-recover').click()
    await expect(field('media-result')).toContainText('归档 2 份')
    expect(decisions).toHaveLength(2)
    expect(decisions[0]).toEqual({
      turnKey: runs[0]?.idempotencyKey,
      expectedVersion: 1,
      projectId,
      profileKey: 'assistant-image',
      expectedModel: { modelId: 'assistant-image-async-v1', configVersion: 1 },
      generationMode: 'execute',
    })
    expect(decisions[1]).toEqual(decisions[0])
    expect(orders()).toHaveLength(1)
    await field('media-result').getByText('核对用量和归档版本').click()
    await expect(field('media-result').getByRole('listitem')).toHaveCount(2)
    await field('media-result').screenshot({ path: test.info().outputPath('generated.png') })
    await expect(field('canvas-version')).toHaveText('v1')
    await field('change-list').getByRole('button').click()
    await field('change-confirm').click()
    await expect(field('canvas-version')).toHaveText('v2')
    await expect(field('canvas-summary')).toHaveAttribute('data-nodes', '4')
    await proposeReverse(flow)
    await field('media-reject').click()
    await expect(field('media-result')).toContainText('已拒绝')
    expect(decisions).toHaveLength(2)
    expect(orders()).toHaveLength(1)
  })
})

async function proposeReverse({ field, ask }: Flow) {
  await field('grant-tool-edit_image').check()
  await expect(field('grant-tool-get_canvas_summary')).not.toBeChecked()
  const boxes = field('grant-node-list').getByRole('checkbox', { name: /清晨/u })
  await expect(boxes).toHaveCount(2)
  const sourceNodeIds: string[] = []
  for (const index of [1, 0]) {
    const box = boxes.nth(index)
    await box.check()
    sourceNodeIds.push((await box.getAttribute('data-testid'))!.slice('grant-node-'.length))
  }
  const original = await field('grant-select').inputValue()
  await field('grant-create').click()
  await expect(field('grant-select').locator('option')).toHaveCount(3)
  const ids = await field('grant-select')
    .locator('option')
    .evaluateAll((options) => options.map((o) => o.getAttribute('value')))
  await expect(field('grant-token')).toHaveCount(0)
  await field('grant-select').selectOption(ids.find((id) => id && id !== original)!)
  await ask('edit_image', { sourceNodeIds })
  await expect(field('generation-sources').locator('li')).toHaveText(
    sourceNodeIds.map((id) => '清晨 · ' + id),
  )
}

test('IC-010 静音视频保留双镜原文、总时长，不调用图片档案', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const flow = await open(page, h, origin)
    const { field, ask, orders } = flow
    await ask('generate_video', { seconds: 6, size: '16:9', generateAudio: false })
    await expect(field('media-approval')).toContainText('6 秒 · 静音')
    await expect(field('media-model').locator('option')).toHaveCount(2)
    await execute(flow, 'assistant-video')
    await expect(field('media-result')).toContainText('归档 1 份')
    expect(orders()).toHaveLength(1)
    expect(modelSubmitBody(orders()[0]!).parameters).toEqual({
      prompt,
      aspectRatio: '16:9',
      durationSec: 6,
      generateAudio: false,
    })
    await expect(field('canvas-version')).toHaveText('v1')
  })
})

test('IC-010 未授权音色不可确认，合成只用明确音色且演绎说明不读入正文', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const flow = await open(page, h, origin)
    const { field, ask, orders, decisions } = flow
    await ask('generate_audio', { voice: 'unavailable' })
    await expect(field('media-approval')).toContainText('没有匹配的已授权音色')
    await expect(field('media-confirm')).toBeDisabled()
    await field('media-reject').click()
    await expect(field('media-result')).toContainText('已拒绝')
    expect(decisions).toHaveLength(0)
    const voice = 'authorized-voice-a'
    const instructions = '放慢语速'
    await ask('generate_audio', { voice, instructions })
    await expect(field('media-model').locator('option')).toHaveCount(2)
    await expect(field('media-approval')).toContainText('演绎说明 · ' + instructions)
    await execute(flow, 'speaker-' + voice)
    await expect(field('media-result')).toContainText('归档 1 份')
    const calls = h.modelSimulator.requests.filter(
      (r) => r.method === 'POST' && r.path === '/v1/speech/syntheses',
    )
    expect(calls).toHaveLength(1)
    expect(modelSubmitBody(calls[0]!)).toMatchObject({
      synthesis: { text: prompt, voice, rate: 1 },
      model: { parameters: { instructions } },
    })
    expect(orders()).toHaveLength(0)
  })
})

test('IC-010 超出单批上限不改为十张、不拆单，可拒绝后重新提问', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const { field, ask, decisions, orders, projectId } = await open(page, h, origin)
    await ask('generate_image', { count: 11 })
    await expect(field('media-approval')).toContainText('11 张')
    await expect(field('media-approval').getByRole('alert')).toContainText('最多 10 张')
    await expect(field('media-confirm')).toBeDisabled()
    await field('media-reject').click()
    await expect(field('media-result')).toContainText('已拒绝')
    await ask('generate_image', { count: 1 })
    await field('media-project').selectOption(projectId)
    await field('media-model').selectOption('assistant-image')
    await field('generation-mode').selectOption('execute')
    await field('media-model').selectOption('')
    await field('media-model').selectOption('assistant-image')
    await expect(field('generation-mode')).toHaveValue('')
    await expect(field('media-confirm')).toBeDisabled()
    await page.reload()
    await expect(field('media-model')).toHaveValue('')
    await expect(field('generation-mode')).toHaveValue('')
    expect(decisions).toHaveLength(0)
    expect(orders()).toHaveLength(0)
  })
})

test('IC-010 任务取消后仅查原单，重开没有回填变更', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const flow = await open(page, h, origin, true)
    const { field, ask, decisions, orders, cancel } = flow
    await ask('generate_image', { count: 1 })
    const pending = page.waitForResponse((res) => res.url().endsWith('/media/confirm'))
    await execute(flow, 'assistant-image')
    const res = await pending
    expect(res.status()).toBe(202)
    const { result } = (await res.json()) as { result: { taskId: string; status: string } }
    expect(result.status).toBe('pending')
    await expect(field('media-recover')).toBeEnabled()
    expect((await cancel(result.taskId)).status).toBe(202)
    await field('media-recover').click()
    await expect(field('media-result')).toContainText('任务已取消')
    await page.reload()
    await expect(field('media-result')).toContainText('任务已取消')
    await expect(field('change-empty')).toBeVisible()
    await expect(field('canvas-version')).toHaveText('v1')
    expect(decisions).toHaveLength(2)
    expect(decisions[1]).toEqual(decisions[0])
    expect(orders()).toHaveLength(1)
  })
})

test('IC-010 恢复的生成确认混入视觉复查参数时不重送', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const flow = await open(page, h, origin)
    const { field, ask, decisions, orders } = flow
    await ask('generate_image', { count: 1 })
    await page.route('**/assistant/media/confirm', (route) => route.abort(), { times: 1 })
    await execute(flow, 'assistant-image')
    await expect(field('media-recover')).toBeEnabled()
    await page.evaluate(() => {
      const key = Object.keys(sessionStorage).find((name) => name.startsWith('ica-media:'))!
      const data = JSON.parse(sessionStorage.getItem(key)!) as { decision: { body: Record<string, unknown> } }
      data.decision.body.visionModel = { modelId: 'unrelated', configVersion: 1, review: true }
      sessionStorage.setItem(key, JSON.stringify(data))
    })
    await page.reload()
    await expect(field('media-approval')).toContainText('恢复参数与本轮工具不匹配')
    await expect(field('media-recover')).toBeDisabled()
    expect(decisions).toHaveLength(1)
    expect(orders()).toHaveLength(0)
  })
})

test('IC-010 同步两图回填后反序编辑，提交的是刚归档的两个真实版本', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const flow = await open(page, h, origin)
    const { field, ask, orders } = flow
    await ask('generate_image', { title: '清晨', count: 2 })
    const result = page.waitForResponse((res) => res.url().endsWith('/media/confirm'))
    await execute(flow, 'assistant-image')
    const response = await result
    expect(response.status()).toBe(200)
    const receipt = (await response.json()) as { result: { artifacts: { versionId: string }[] } }
    const versions = receipt.result.artifacts.map((a) => a.versionId)
    expect(new Set(versions).size).toBe(2)
    await field('change-list').getByRole('button').click()
    await field('change-confirm').click()
    await expect(field('canvas-version')).toHaveText('v2')
    await proposeReverse(flow)
    await execute(flow, 'assistant-image')
    await expect(field('media-result')).toContainText('归档 1 份')
    expect(orders()).toHaveLength(2)
    const input = modelSubmitBody(orders()[1]!).input as {
      generation: { references: { sample: { assetVersionId: string } }[] }
    }
    expect(input.generation.references.map((r) => r.sample.assetVersionId)).toEqual(versions.reverse())
    await expect(field('canvas-version')).toHaveText('v2')
  })
})

test('IC-010 省略音色时展示各档案已授权默认值，用户选择后才按该音色生成', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const flow = await open(page, h, origin)
    const { field, ask, projectId, decisions } = flow
    const voice = 'authorized-voice-b'
    await ask('generate_audio', { instructions: '自然表达' })
    const profile = 'speaker-' + voice
    await expect(field('media-model').locator('option[value="' + profile + '"]')).toContainText(
      '默认音色 ' + voice,
      { timeout: 4000 },
    )
    await expect(field('media-model')).toHaveValue('')
    await field('media-project').selectOption(projectId)
    await field('media-model').selectOption(profile)
    await field('generation-mode').selectOption('execute')
    await expect(field('media-approval').getByRole('alert')).toContainText('默认音色 ' + voice)
    expect(decisions).toHaveLength(0)
    await field('media-approval').screenshot({ path: test.info().outputPath('default-voice.png') })
    await field('media-confirm').click()
    await expect(field('media-result')).toContainText('归档 1 份')
    const requests = h.modelSimulator.requests.filter(
      (r) => r.method === 'POST' && r.path === '/v1/speech/syntheses',
    )
    expect(requests).toHaveLength(1)
    expect(modelSubmitBody(requests[0]!)).toMatchObject({ synthesis: { text: prompt, voice } })
    await field('change-list').getByRole('button').click()
    await field('change-confirm').click()
    await expect(field('canvas-version')).toHaveText('v2')
  })
})
