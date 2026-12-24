import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  assertTemplateFailure,
  copyTemplateRecord,
  createTemplateRecord,
  listTemplates,
  readTemplateRecord,
  retireTemplateRecord,
  templateOf,
  templatesPath,
  updateTemplateRecord,
  type TemplateVersionView,
} from './template-http-client.mts'

const originalName = '分镜流程'
const originalSnapshot = { nodes: ['script'], labels: ['甲', '乙'] }
const secondSnapshot = { nodes: ['script', 'image'], labels: ['甲', '乙'] }
const copySnapshot = { nodes: ['script', 'voice'], labels: ['甲', '乙'] }

function concurrentResult(response: ApiResponse): TemplateVersionView | undefined {
  return response.status === 200 ? templateOf(response) : undefined
}

async function createAndRaceUpdates(
  ctx: PermissionContext,
  group: SyntheticGroup,
): Promise<TemplateVersionView> {
  const first = await createTemplateRecord(ctx, group, {
    kind: 'workflow',
    name: originalName,
    snapshot: originalSnapshot,
  })
  assert.equal(first.version, 1)
  const duplicate = await ctx.client.request(templatesPath(group), {
    method: 'POST',
    cookie: group.account.cookie,
    body: { kind: 'workflow', name: originalName, snapshot: { nodes: ['other'] } },
  })
  assertTemplateFailure(duplicate, 409, 'TEMPLATE_NAME_CONFLICT', [originalName])

  const responses = await Promise.all(
    [secondSnapshot, { nodes: ['script', 'video'], labels: ['乙', '甲'] }].map((snapshot) =>
      ctx.client.request(`${templatesPath(group)}/${first.templateId}`, {
        method: 'PATCH',
        cookie: group.account.cookie,
        body: { kind: 'workflow', expectedVersion: 1, snapshot },
      }),
    ),
  )
  assert.deepEqual(
    responses.map((response) => response.status).sort((left, right) => left - right),
    [200, 409],
  )
  const conflict = responses.find((response) => response.status === 409)!
  assertTemplateFailure(conflict, 409, 'TEMPLATE_VERSION_CONFLICT', [originalName])
  const winner = responses.map(concurrentResult).find((value) => value !== undefined)
  assert.ok(winner)
  assert.equal(winner.version, 2)
  return winner
}

async function verifyImmutableVersions(
  ctx: PermissionContext,
  group: SyntheticGroup,
  latest: TemplateVersionView,
): Promise<void> {
  const first = await readTemplateRecord(ctx, group, {
    templateId: latest.templateId,
    kind: 'workflow',
    version: 1,
  })
  const second = await readTemplateRecord(ctx, group, {
    templateId: latest.templateId,
    kind: 'workflow',
    version: 2,
  })
  assert.deepEqual(first.snapshot, originalSnapshot)
  assert.deepEqual(second.snapshot, latest.snapshot)
  assert.notEqual(first.snapshotHash, second.snapshotHash)
  const missing = await ctx.client.request(
    `${templatesPath(group)}/${latest.templateId}?kind=workflow&version=99`,
    { cookie: group.account.cookie },
  )
  assertTemplateFailure(missing, 404, 'TEMPLATE_VERSION_NOT_FOUND', [originalName])
}

async function verifyIndependentCopy(
  ctx: PermissionContext,
  group: SyntheticGroup,
  original: TemplateVersionView,
): Promise<TemplateVersionView> {
  const copy = await copyTemplateRecord(ctx, group, {
    templateId: original.templateId,
    kind: 'workflow',
    sourceVersion: 1,
    name: '分镜流程副本',
  })
  assert.notEqual(copy.templateId, original.templateId)
  assert.equal(copy.version, 1)
  assert.deepEqual(copy.snapshot, originalSnapshot)
  assert.equal(
    copy.snapshotHash,
    (
      await readTemplateRecord(ctx, group, {
        templateId: original.templateId,
        kind: 'workflow',
        version: 1,
      })
    ).snapshotHash,
  )

  const updated = await updateTemplateRecord(ctx, group, {
    templateId: copy.templateId,
    kind: 'workflow',
    expectedVersion: 1,
    snapshot: copySnapshot,
  })
  assert.equal(updated.version, 2)
  const unchanged = await readTemplateRecord(ctx, group, {
    templateId: original.templateId,
    kind: 'workflow',
    version: 2,
  })
  assert.deepEqual(unchanged.snapshot, original.snapshot)
  assert.deepEqual(
    (
      await readTemplateRecord(ctx, group, {
        templateId: copy.templateId,
        kind: 'workflow',
        version: 2,
      })
    ).snapshot,
    copySnapshot,
  )
  return copy
}

async function verifyRetirement(
  ctx: PermissionContext,
  group: SyntheticGroup,
  original: TemplateVersionView,
  copy: TemplateVersionView,
): Promise<void> {
  const retired = await retireTemplateRecord(ctx, group, {
    templateId: original.templateId,
    kind: 'workflow',
    expectedVersion: original.version,
  })
  assert.equal(retired.status, 'retired')
  assert.equal(retired.latestVersion, original.version)
  assert.deepEqual(
    (await listTemplates(ctx, group, { kind: 'workflow' })).map((item) => item.templateId),
    [copy.templateId],
  )
  const all = await listTemplates(ctx, group, { kind: 'workflow', includeRetired: true })
  assert.deepEqual(
    all.map((item) => [item.templateId, item.status]),
    [
      [original.templateId, 'retired'],
      [copy.templateId, 'active'],
    ],
  )
  await readTemplateRecord(ctx, group, {
    templateId: original.templateId,
    kind: 'workflow',
    version: 1,
    purpose: 'historical',
  })
  const blocked = await ctx.client.request(
    `${templatesPath(group)}/${original.templateId}?kind=workflow&version=2&purpose=new-run`,
    { cookie: group.account.cookie },
  )
  assertTemplateFailure(blocked, 409, 'TEMPLATE_RETIRED', [originalName])
  const updateBlocked = await ctx.client.request(`${templatesPath(group)}/${original.templateId}`, {
    method: 'PATCH',
    cookie: group.account.cookie,
    body: { kind: 'workflow', expectedVersion: original.version, snapshot: { nodes: ['late'] } },
  })
  assertTemplateFailure(updateBlocked, 409, 'TEMPLATE_RETIRED', [originalName])
  const reused = await createTemplateRecord(ctx, group, {
    kind: 'workflow',
    name: originalName,
    snapshot: { nodes: ['new'] },
  })
  assert.notEqual(reused.templateId, original.templateId)
}

export async function verifyTemplateLifecycle(
  ctx: PermissionContext,
  group: SyntheticGroup,
): Promise<TemplateVersionView> {
  const latest = await createAndRaceUpdates(ctx, group)
  await verifyImmutableVersions(ctx, group, latest)
  const copy = await verifyIndependentCopy(ctx, group, latest)
  await verifyRetirement(ctx, group, latest, copy)
  return latest
}
