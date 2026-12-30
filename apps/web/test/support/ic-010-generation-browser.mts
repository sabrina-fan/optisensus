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

async function grantGeneration(field: (id: string) => ReturnType<Page['getByTestId']>) {
  for (const name of tools) await field('grant-tool-' + name).check({ timeout: 5000 })
  await expect(field('grant-tool-get_canvas_summary')).not.toBeChecked()
  await field('grant-create').click()
  await expect(field('grant-select').locator('option')).toHaveCount(2)
  await expect(field('grant-token')).toHaveCount(0)
  await field('model-profile-select').selectOption(profileKey)
  await field('grant-select').selectOption({ index: 1 })
}

type Catalog = 'standard' | 'images' | 'scoped'

export async function open(
  page: Page,
  h: Harness,
  origin: string,
  asyncImage = false,
  catalog: Catalog = 'standard',
) {
  page.setDefaultTimeout(10000)
  const { group, project } = await h.scenario('generation')
  const sim = h.modelSimulator
  if (catalog === 'scoped') seedScoped(sim, group.namespace)
  else seed(sim, group.namespace, asyncImage, catalog === 'images')
  const cookie = group.account.cookie
  const invocations = canvasBase(group).replace(/canvases$/u, 'models/invocations')
  const post = (path: string, body: unknown) =>
    h.context().client.request(path, { method: 'POST', cookie, body })
  expect((await post(canvasBase(group), { name: '合成分镜', document: canvasDoc() })).status).toBe(201)
  await login(page, origin, cookie)
  await page.goto(origin + '/ic-010/assistant-lab?workspaceId=' + group.workspaceId)
  const field = (id: string) => page.getByTestId(id)
  await expect(field('canvas-version')).toHaveText('v1')
  await grantGeneration(field)
  const runs = observePosts(page, '/assistant/run')
  const decisions = observePosts(page, '/media/confirm')
  async function ask(name: string, params: Record<string, unknown>) {
    const invocation = invocationOf(
      await post(invocations, submitBody('stub-' + name + '-' + runs.length, { profileKey })),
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
    if (name === 'generate_video') await fundVideoBrowser(h, group, catalog === 'scoped')
  }
  return {
    field,
    group,
    ask,
    decisions,
    runs,
    projectId: project.id,
    cancel: (id: string) => post(invocations + '/' + encodeURIComponent(id) + '/cancel', {}),
    orders: () => modelRequests(sim).filter((r) => r.body && modelSubmitBody(r).purpose === 'media.generate'),
  }
}

export function openImages(page: Page, h: Harness, origin: string, asyncImage = false) {
  return open(page, h, origin, asyncImage, 'images')
}

async function fundVideoBrowser(
  h: Harness,
  group: Awaited<ReturnType<Harness['scenario']>>['group'],
  scoped: boolean,
) {
  const sim = h.modelSimulator
  videoPrice(sim, scoped ? 'seedance' : 'assistant-video')
  await configureWebModelBudget(h.base, group.account, {
    workspaceId: group.workspaceId,
    workbench: 'ic',
    model: scoped ? 'seedance-async-v1' : 'assistant-video-v1',
    operation: scoped ? 'video.generate' : 'media.generate',
    ...videoBudget,
  })
}

function seedScoped(sim: Harness['modelSimulator'], ns: string) {
  seedLProfile(sim, ns, { profileKey, modelId: 'assistant-chat-v1' })
  for (const provider of ['seedance', 'happywan']) {
    const seedance = provider === 'seedance'
    seedLProfile(sim, ns, {
      provider,
      profileKey: provider,
      credentialAlias: 'synthetic-' + provider,
      modelId: provider + '-async-v1',
      purpose: 'video.generate',
      capabilities: ['video.generate', seedance ? 'media.generate' : 'generation.video'],
      generation: {
        kinds: ['video'],
        maxCount: 1,
        aspectRatios: ['9:16'],
        resolutions: seedance ? ['480p', '720p', '1080p'] : ['480p', '720p'],
        referenceRoles: [],
        maxReferences: 0,
        workflows: [],
      },
      parameters: {
        prompt: { type: 'string', required: true },
        durationSec: { type: 'integer', required: true, min: 4, max: 10 },
      },
    })
  }
  for (const [key, capability] of [
    ['narrator', 'audio.synthesize'],
    ['wrong', 'video.generate'],
    ['revoked', 'speech.synthesize'],
  ] as const) {
    seedLProfile(sim, ns, {
      profileKey: key,
      modelId: 'synthetic-voice',
      purpose: 'speech.synthesize',
      capabilities: [capability],
      parameters: { voice: { type: 'enum', required: true, enum: ['guide'], default: 'guide' } },
    })
  }
  sim.setAuthorization(ns, 'revoked', 'revoked', null)
}

function seedImages(sim: Harness['modelSimulator'], ns: string) {
  for (const edit of [true, false]) {
    seedLProfile(sim, ns, {
      profileKey: edit ? 'image-reference' : 'text-only',
      modelId: 'single-v1',
      purpose: 'media.generate',
      capabilities: edit ? ['generation.image', 'generation.role.reference'] : ['generation.image'],
      parameters: { prompt: { type: 'string', required: true } },
      generation: {
        kinds: ['image'],
        maxCount: 1,
        aspectRatios: [],
        resolutions: [],
        maxReferences: edit ? 1 : 0,
        referenceRoles: edit ? ['reference'] : [],
        workflows: [],
      },
    })
  }
}

export async function singleImageEdit(page: Page, h: Harness, origin: string) {
  const flow = await open(page, h, origin, false, 'scoped')
  const { field, ask, group, orders } = flow
  seedImages(h.modelSimulator, group.namespace)
  await ask('generate_image', { title: '灯塔', count: 1 })
  const model = field('media-model')
  await expect(model.locator('option')).toHaveCount(3)
  await field('media-project').selectOption(flow.projectId)
  await model.selectOption('text-only')
  await field('generation-mode').selectOption('execute')
  const receipt = page.waitForResponse((res) => res.url().endsWith('/media/confirm'))
  await field('media-confirm').click()
  const body = (await (await receipt).json()) as { result: { artifacts: { versionId: string }[] } }
  await expect(field('media-result')).toContainText('归档 1 份')
  await field('change-list').getByRole('button').click()
  await field('change-confirm').click()
  await expect(field('canvas-version')).toHaveText('v2')
  await field('grant-tool-edit_image').check()
  const source = field('grant-node-list').getByRole('checkbox', { name: /灯塔/u })
  await source.check()
  const id = (await source.getAttribute('data-testid'))!.slice('grant-node-'.length)
  const old = await field('grant-select').inputValue()
  await field('grant-create').click()
  const options = field('grant-select').locator('option')
  await expect(options).toHaveCount(3)
  const grant = (await options.evaluateAll((opts) => opts.map((o) => o.getAttribute('value')))).find(
    (g) => g && g !== old,
  )!
  await field('grant-select').selectOption(grant)
  await ask('edit_image', { sourceNodeIds: [id], count: 1 })
  await expect(field('generation-sources')).toContainText('灯塔')
  await expect(model.locator('option')).toHaveCount(2)
  await field('media-project').selectOption(flow.projectId)
  await model.selectOption('image-reference')
  await field('generation-mode').selectOption('execute')
  await field('media-confirm').click()
  await expect(field('media-result')).toContainText('归档 1 份')
  expect(orders()).toHaveLength(2)
  expect(modelSubmitBody(orders()[1]!)).toMatchObject({
    purpose: 'media.generate',
    profileKey: 'image-reference',
    input: {
      generation: {
        kind: 'image',
        count: 1,
        references: [{ role: 'reference', sample: { assetVersionId: body.result.artifacts[0]!.versionId } }],
      },
    },
  })
}
