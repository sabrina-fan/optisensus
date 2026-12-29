import { expect, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { login, submitQuestion, type Harness } from './qa-ica-browser.mts'
import { canvasBase } from '../../../api/test/support/canvas-assistant-http.mts'
import { canvasDocumentOf, canvasOf } from '../../../api/test/support/depth-http-fixture-data.mts'
import {
  syntheticMultiShotBytes,
  syntheticReplacementPngBytes,
} from '../../../api/test/support/remake-plan-http-harness.mts'
import { seedLProfile } from '../../../api/test/support/mp-005-l-fixtures.mts'
import { invocationOf, submitBody } from '../../../api/test/support/mp-005-test-support.mts'
import { SIM005_VERSION } from '../../../api/test/support/mp-005-simulator-types.mts'

async function documentFor(h: Harness, sc: Awaited<ReturnType<Harness['scenario']>>) {
  const doc = canvasDocumentOf()
  const original = doc.nodes[0]!
  doc.nodes = []
  doc.media = []
  for (const type of ['video', 'image'] as const) {
    const video = type === 'video'
    const bytes = video ? syntheticMultiShotBytes() : syntheticReplacementPngBytes()
    const fileName = video ? '河畔.mp4' : '插图.png'
    const mimeType = video ? 'video/mp4' : 'image/png'
    const ref = await h.uploadMedia(sc, { fileName, contentType: mimeType, category: type, bytes })
    const storageKey = type + ':sample'
    doc.nodes.push({
      ...original,
      id: type,
      title: fileName,
      type,
      ports: original.ports.map((p) => ({ ...p, mediaType: type })),
      metadata: {
        storageKey,
        mimeType,
        status: 'success',
        bytes: bytes.length,
        assetReference: { assetId: ref.asset.id, versionId: ref.version.versionId },
      },
    })
    doc.media.push({
      storageKey,
      mimeType,
      path: 'projects/sample/files/' + fileName,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    })
  }
  return doc
}

export async function openBoard(page: Page, h: Harness, origin: string) {
  const sc = await h.scenario('media')
  const { group } = sc
  const profileKey = 'ica-chat'
  seedLProfile(h.modelSimulator, group.namespace, { profileKey, modelId: 'ica-chat-v1' })
  const cookie = group.account.cookie
  const post = (path: string, body: unknown) =>
    h.context().client.request(path, { method: 'POST', body, cookie })
  const path = canvasBase(group)
  const canvas = canvasOf(await post(path, { name: '河畔短片', document: await documentFor(h, sc) }), 201)
  await login(page, origin, cookie)
  const field = (id: string) => page.getByTestId(id)
  const reopen = async () => {
    await page.goto(origin + '/ic-001/canvas?workspaceId=' + group.workspaceId + '&canvasId=' + canvas.id)
    await field('canvas-assistant-link').click({ timeout: 15000 })
    await expect(field('assistant-run-panel')).toBeVisible()
  }
  await reopen()
  await page.getByTestId('assistant-tab-grant').click()
  await expect(field('grant-form')).toBeVisible()
  async function ask(name: string, args: Record<string, unknown>, question: string) {
    const response = await post(
      path.replace(/canvases$/u, 'models/invocations'),
      submitBody('stub-' + crypto.randomUUID(), { profileKey }),
    )
    const invocation = invocationOf(response, 202)
    h.modelSimulator.overrideNext(202, {
      contractVersion: SIM005_VERSION,
      traceId: 'trace-test',
      replayed: false,
      invocation: { ...invocation, output: { text: '', toolCalls: [{ id: 'tool', name, arguments: args }] } },
    })
    await submitQuestion(page, question)
    await expect(field('media-approval')).toBeVisible()
  }
  async function grant() {
    await field('grant-create').click()
    await page.getByTestId('assistant-tab-chat').click()
    await expect(field('grant-select').locator('option')).toHaveCount(2)
    await field('model-profile-select').selectOption(profileKey)
    await field('grant-select').selectOption({ index: 1 })
    return field('grant-select').inputValue()
  }
  return { reopen, field, ask, grant, canvas, project: sc.project.id, workspace: group.workspaceId }
}
