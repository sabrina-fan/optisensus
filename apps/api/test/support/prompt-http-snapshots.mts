import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  assertPromptFailure,
  createCategory,
  createPrompt,
  createReference,
  deletePrompt,
  listPrompts,
  listReferences,
  parametersSha256,
  promptPath,
  readReference,
  referencesPath,
  sha256Text,
  updatePrompt,
  type PromptEntryView,
  type PromptReferenceView,
} from './prompt-http-client.mts'

export type SnapshotState = {
  promptId: string
  references: PromptReferenceView[]
}

const firstText = '湖边晨雾，柔光摄影，晨光穿过树梢。'
const secondText = '湖边晨雾，柔光摄影，改为竖向构图。'

async function seedSnapshotPrompt(ctx: PermissionContext, group: SyntheticGroup): Promise<PromptEntryView> {
  await createCategory(ctx, group, { code: 'scene', name: '场景' })
  return createPrompt(ctx, group, {
    categoryCode: 'scene',
    title: '晨雾公园',
    promptText: firstText,
    tags: ['公园', '晨雾'],
  })
}

async function verifySnapshotFields(
  ctx: PermissionContext,
  group: SyntheticGroup,
  prompt: PromptEntryView,
  parameters: Record<string, unknown>,
): Promise<PromptReferenceView> {
  const reference = await createReference(ctx, group, prompt.id, parameters)
  assert.match(reference.id, /^pref_/u)
  assert.equal(reference.promptId, prompt.id)
  assert.equal(reference.promptTitle, prompt.title)
  assert.equal(reference.promptText, prompt.promptText)
  assert.equal(reference.promptVersion, prompt.version)
  assert.equal(reference.categoryCode, prompt.categoryCode)
  assert.deepEqual(reference.tags, prompt.tags)
  assert.equal(reference.promptSha256, sha256Text(prompt.promptText))
  assert.deepEqual(reference.parameters, parameters)
  assert.equal(reference.parametersSha256, parametersSha256(parameters))
  assert.ok(!Number.isNaN(Date.parse(reference.createdAt)))
  assert.deepEqual(await readReference(ctx, group, reference.id), reference)
  return reference
}

async function verifyCanonicalParameters(
  ctx: PermissionContext,
  group: SyntheticGroup,
  prompt: PromptEntryView,
): Promise<PromptReferenceView[]> {
  const ordered = { model: 'synthetic-image-v1', aspectRatio: '16:9', count: 2, seed: 42 }
  const first = await verifySnapshotFields(ctx, group, prompt, ordered)
  const reordered = { seed: 42, count: 2, aspectRatio: '16:9', model: 'synthetic-image-v1' }
  const second = await verifySnapshotFields(ctx, group, prompt, reordered)
  assert.equal(second.parametersSha256, first.parametersSha256)
  const nested = { model: 'synthetic-image-v1', options: { styles: ['watercolor', null, true], steps: 12 } }
  const nestedRef = await verifySnapshotFields(ctx, group, prompt, nested)
  assert.notEqual(nestedRef.parametersSha256, first.parametersSha256)
  return [first, second, nestedRef]
}

async function verifyInvalidReferences(
  ctx: PermissionContext,
  group: SyntheticGroup,
  prompt: PromptEntryView,
): Promise<void> {
  for (const parameters of [[], 'text', null, 12, true]) {
    const response = await ctx.client.request(`${promptPath(group, prompt.id)}/references`, {
      method: 'POST',
      cookie: group.account.cookie,
      body: { parameters },
    })
    assertPromptFailure(response, 400, 'INVALID_PROMPT_PARAMETERS')
  }
  const missingParameters = await ctx.client.request(`${promptPath(group, prompt.id)}/references`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: {},
  })
  assertPromptFailure(missingParameters, 400, 'INVALID_PROMPT_INPUT')
  const unknownField = await ctx.client.request(`${promptPath(group, prompt.id)}/references`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { parameters: { model: 'x' }, role: 'owner' },
  })
  assertPromptFailure(unknownField, 400, 'INVALID_PROMPT_INPUT', ['owner'])
  const missingPrompt = await ctx.client.request(`${promptPath(group, 'prm_missing')}/references`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { parameters: { model: 'x' } },
  })
  assertPromptFailure(missingPrompt, 404, 'PROMPT_NOT_FOUND')
  const missingReference = await ctx.client.request(`${referencesPath(group)}/pref_missing`, {
    cookie: group.account.cookie,
  })
  assertPromptFailure(missingReference, 404, 'PROMPT_REFERENCE_NOT_FOUND')
}

export async function verifyGenerationSnapshots(
  ctx: PermissionContext,
  group: SyntheticGroup,
): Promise<SnapshotState> {
  const prompt = await seedSnapshotPrompt(ctx, group)
  const canonical = await verifyCanonicalParameters(ctx, group, prompt)
  const first = canonical[0]!
  await verifyInvalidReferences(ctx, group, prompt)

  const edited = await updatePrompt(ctx, group, prompt.id, {
    expectedVersion: 1,
    title: '晨雾公园（改）',
    promptText: secondText,
    tags: ['公园', '改版'],
  })
  assert.equal(edited.version, 2)
  assert.deepEqual(await readReference(ctx, group, first.id), first)

  const second = await verifySnapshotFields(ctx, group, edited, {
    model: 'synthetic-image-v2',
    aspectRatio: '1:1',
    count: 1,
  })
  assert.equal(second.promptVersion, 2)
  assert.equal(second.promptText, secondText)
  assert.notEqual(second.promptSha256, first.promptSha256)

  const deletion = await deletePrompt(ctx, group, prompt.id, 2)
  assert.equal(deletion.status, 'deleted')
  assert.equal(deletion.version, 3)
  const missing = await ctx.client.request(promptPath(group, prompt.id), {
    cookie: group.account.cookie,
  })
  assertPromptFailure(missing, 404, 'PROMPT_NOT_FOUND')
  assert.equal((await listPrompts(ctx, group)).total, 0)

  const kept = [...canonical, second]
  for (const reference of kept) {
    assert.deepEqual(await readReference(ctx, group, reference.id), reference)
  }
  const listed = await listReferences(ctx, group)
  assert.deepEqual(listed.map((item) => item.id).sort(), kept.map((item) => item.id).sort())
  return { promptId: prompt.id, references: kept }
}

export async function verifySnapshotRestored(
  ctx: PermissionContext,
  group: SyntheticGroup,
  state: SnapshotState,
): Promise<void> {
  const missing = await ctx.client.request(promptPath(group, state.promptId), {
    cookie: group.account.cookie,
  })
  assertPromptFailure(missing, 404, 'PROMPT_NOT_FOUND')
  assert.equal((await listPrompts(ctx, group)).total, 0)
  const listed = await listReferences(ctx, group)
  assert.equal(listed.length, state.references.length)
  for (const expected of state.references) {
    const restored = await readReference(ctx, group, expected.id)
    assert.deepEqual(restored, expected)
    assert.deepEqual(
      listed.find((item) => item.id === expected.id),
      expected,
    )
  }
  const blocked = await ctx.client.request(`${promptPath(group, state.promptId)}/references`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { parameters: { model: 'synthetic-image-v3' } },
  })
  assertPromptFailure(blocked, 404, 'PROMPT_NOT_FOUND')
}
