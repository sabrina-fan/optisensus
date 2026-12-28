import { videoPrice, videoBudget } from '../../../api/test/support/ic-video-price.mts'
import { configureWebModelBudget } from './model-budget-web-api.mts'
import { SIM005_VERSION } from '../../../api/test/support/mp-005-simulator-types.mts'
import { expect, type Page } from '@playwright/test'
import { observePosts, submitQuestion, login, type Harness } from './qa-ica-browser.mts'
import { seedVisualProfile } from '../../../api/test/support/ic-010-generation-profiles.mts'
import { seedLProfile } from '../../../api/test/support/mp-005-l-fixtures.mts'
import { invocationOf, submitBody } from '../../../api/test/support/mp-005-test-support.mts'
import { canvasBase, canvasDoc } from '../../../api/test/support/canvas-assistant-http.mts'
import { modelRequests, modelSubmitBody } from '../../../api/test/support/script-video-http-model-helpers.mts'

const profileKey = 'assistant-chat'
export const prompt = '  第一镜，风吹过树梢。\n第二镜，窗边一只鸟。  '
const tools = ['generate_image', 'edit_image', 'generate_video', 'generate_audio']

function seed(sim: Harness['modelSimulator'], ns: string, asyncImage: boolean, imageOnly: boolean) {
  seedLProfile(sim, ns, { profileKey, modelId: 'assistant-chat-v1' })
  if (!imageOnly)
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
  if (!imageOnly) seedVisualProfile(sim, ns, 'video')
}

export async function open(page: Page, h: Harness, origin: string, asyncImage = false, imageOnly = false) {
  page.setDefaultTimeout(10000)
  const { group, project } = await h.scenario('generation')
  const sim = h.modelSimulator
  seed(sim, group.namespace, asyncImage, imageOnly)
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
      contractVersion: SIM005_VERSION,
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
    if (name === 'generate_video') await fundVideoBrowser(h, group)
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

export function openImages(page: Page, h: Harness, origin: string, asyncImage = false) {
  return open(page, h, origin, asyncImage, true)
}

async function fundVideoBrowser(h: Harness, group: Awaited<ReturnType<Harness['scenario']>>['group']) {
  const sim = h.modelSimulator
  videoPrice(sim, 'assistant-video')
  await configureWebModelBudget(h.base, group.account, {
    workspaceId: group.workspaceId,
    workbench: 'ic',
    model: 'assistant-video-v1',
    operation: 'media.generate',
    ...videoBudget,
  })
}
