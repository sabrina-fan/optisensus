import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  assertCanvasFailure,
  canvasOf,
  canvasPath,
  createCanvas,
  openCanvas,
  type CanvasProjectView,
} from './canvas-http-client.mts'
import { canvasFixtureDocument } from './canvas-http-fixture.mts'

function titledDocument(title: string): ReturnType<typeof canvasFixtureDocument> {
  const document = canvasFixtureDocument()
  document.nodes[0]!.title = title
  return document
}

function splitOutcome(responses: ApiResponse[]): {
  winner: ApiResponse
  conflict: ApiResponse
} {
  assert.equal(responses.length, 2)
  const winners = responses.filter((item) => item.status === 200)
  const conflicts = responses.filter((item) => item.status === 412)
  assert.equal(winners.length, 1, `并发写入应恰有一个成功: ${responses.map((r) => r.status).join(',')}`)
  assert.equal(conflicts.length, 1, `并发写入应恰有一个冲突: ${responses.map((r) => r.status).join(',')}`)
  return { winner: winners[0]!, conflict: conflicts[0]! }
}

export async function verifyConcurrentDocumentSaves(
  ctx: PermissionContext,
  group: SyntheticGroup,
): Promise<CanvasProjectView> {
  const canvas = await createCanvas(ctx, group, {
    name: '并发保存画布',
    document: canvasFixtureDocument(),
  })
  const firstDocument = titledDocument('并发甲')
  const secondDocument = titledDocument('并发乙')
  const path = `${canvasPath(group, canvas.id)}/document`
  const responses = await Promise.all([
    ctx.client.request(path, {
      method: 'PUT',
      cookie: group.account.cookie,
      body: { expectedVersion: 1, document: firstDocument },
    }),
    ctx.client.request(path, {
      method: 'PUT',
      cookie: group.account.cookie,
      body: { expectedVersion: 1, document: secondDocument },
    }),
  ])
  const { winner, conflict } = splitOutcome(responses)
  assertCanvasFailure(conflict, 412, 'CANVAS_VERSION_CONFLICT', [canvas.name, canvas.id])
  const saved = canvasOf(winner)
  assert.equal(saved.version, 2)
  assert.ok(saved.document.nodes[0]!.title === '并发甲' || saved.document.nodes[0]!.title === '并发乙')
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), saved)
  return saved
}

export async function verifyConcurrentRenames(
  ctx: PermissionContext,
  group: SyntheticGroup,
): Promise<CanvasProjectView> {
  const canvas = await createCanvas(ctx, group, { name: '并发改名画布' })
  const path = canvasPath(group, canvas.id)
  const responses = await Promise.all([
    ctx.client.request(path, {
      method: 'PATCH',
      cookie: group.account.cookie,
      body: { expectedVersion: 1, name: '并发改名甲' },
    }),
    ctx.client.request(path, {
      method: 'PATCH',
      cookie: group.account.cookie,
      body: { expectedVersion: 1, name: '并发改名乙' },
    }),
  ])
  const { winner, conflict } = splitOutcome(responses)
  assertCanvasFailure(conflict, 412, 'CANVAS_VERSION_CONFLICT', [canvas.name, canvas.id])
  const renamed = canvasOf(winner)
  assert.equal(renamed.version, 2)
  assert.ok(renamed.name === '并发改名甲' || renamed.name === '并发改名乙')
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), renamed)
  return renamed
}
