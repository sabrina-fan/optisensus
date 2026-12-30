import { create } from './ic-005-services.mts'
import { createNode } from '../../app/ic-001/canvas/board-model.ts'
import { expect } from '@playwright/test'
import { resolve } from 'node:path'
import type { Page } from '@playwright/test'
import { root } from './identity-fixtures.mts'
import { buildIcScripts } from '../business-ic-history-voice-static.mts'
import { loginBrowserAccount } from './permissions-web-browser.mts'
import { blockLocal, type VideoRuntime } from './ic-008-video-runtime.mts'

export function seedControls(runtime: VideoRuntime, controls: Record<string, unknown>) {
  const {
    namespace,
    services: { modelSimulator: sim },
  } = runtime
  const provider = 'video-test'
  sim.seedCredential(namespace, {
    alias: provider,
    provider,
    mode: 'encrypted',
    secret: 'synthetic-video-only',
  })
  const p = sim.seedProfile(namespace, {
    provider,
    credentialAlias: provider,
    profileKey: provider,
    modelId: 'vendor-l-video-ic-v1',
    purpose: 'media.generate',
    displayName: '合成视频专测',
    capabilities: [
      'generation.video',
      'generation.max_references.4',
      'generation.role.reference',
      'generation.role.first_frame',
      'generation.role.last_frame',
    ],
    parameters: {
      prompt: { type: 'string', required: false },
      draft: { type: 'boolean', required: false },
      durationSec: { type: 'integer', min: 1, max: 20, required: false },
    },
    generation: {
      kinds: ['video'],
      resolutions: ['480p', '1080p'],
      aspectRatios: [],
      referenceRoles: ['reference', 'first_frame', 'last_frame'],
      maxCount: 1,
      maxReferences: 4,
      workflows: [],
    },
  })
  const generation = p.versions[0]?.config.generation
  if (!generation) throw Error('缺合成视频配置')
  Object.assign(generation, { videoControls: controls })
  const amount = { currency: 'CNY' as const, amount: '0.000080' }
  sim.setModelCost({
    profileKey: provider,
    priceVersion: 'test-video-price-v1',
    estimatedCny: amount,
    calculatedCny: amount,
    chargedCny: amount,
  })
}
export async function openVideo(page: Page, runtime: VideoRuntime, name: string, scene = '') {
  const { webBase } = runtime.services
  await blockLocal(page, runtime)
  await loginBrowserAccount(page, webBase, runtime.ownerEmail)
  for (const [path, body] of await buildIcScripts())
    await page.route(webBase + path, (r) => r.fulfill({ contentType: 'text/javascript', body }))
  await page.route(webBase + '/' + name + '.html', (r) =>
    r.fulfill({ path: resolve(root, 'apps/web/test/support/ic-video-' + name + '.html') }),
  )
  await page.goto(
    webBase + '/' + name + '.html#' + runtime.workspaceId + '/' + runtime.projectId + '/' + scene,
  )
}

export async function createVideoScene(runtime: VideoRuntime) {
  const { workspaceId, owner, ownerEmail, services } = runtime
  const user = {
    workspace: workspaceId,
    email: ownerEmail,
    base: services.apiBase + '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic/canvases',
    headers: { Cookie: owner.cookie, 'Content-Type': 'application/json' },
  }
  const canvas = await create(user, '港湾日出', false)
  const clip = createNode('config', { x: 0, y: 0 })
  clip.metadata = { generationMode: 'video', composerContent: '港湾日出' }
  const reply = await fetch(user.base + '/' + canvas.id + '/document', {
    method: 'PUT',
    headers: user.headers,
    body: JSON.stringify({
      expectedVersion: canvas.version,
      document: { ...canvas.document, nodes: [clip], edges: [] },
    }),
  })
  expect(reply.status).toBe(200)
  return {
    id: canvas.id,
    nodeId: clip.id,
    url: services.webBase + '/ic-001/canvas?workspaceId=' + workspaceId + '&canvasId=' + canvas.id,
  }
}
export async function videoCanvas(page: Page, runtime: VideoRuntime, scene = createVideoScene(runtime)) {
  const { url, nodeId } = await scene
  await page.goto(url)
  return async () => {
    await page.getByRole('button', { name: '节点工具', exact: true }).click()
    const panel = page.getByTestId('canvas-node-generation')
    await panel.getByLabel('生成节点').selectOption(nodeId)
    await panel.getByLabel('模型档案').selectOption('video-test')
    await panel.getByLabel('归档项目').selectOption(runtime.projectId)
    return panel
  }
}
