import assert from 'node:assert/strict'
import type { JmTaskView } from './jm-http-types.mts'
import { assertJmError, createTask, fetchGrant, getTask, taskBody, taskOf } from './jm-http-flow.mts'
import { getTourTask } from './jm-007-tour-http-flow.mts'
import { sha256Hex } from './assets-http-flow.mts'
import { PERSON_CROP, WARDROBE_CROP, processedOf, sourceOf } from './jm-008-reference-http-assert.mts'
import {
  copyAppearance,
  createTourWithOutfits,
  getPrompts,
  readReferences,
  referenceBodyOf,
  referenceReadGrant,
  referencesOf,
  savePrompts,
  segmentDeps,
  sendReferenceUpload,
  syntheticPng,
  syntheticVideo,
  type ReferenceBase,
} from './jm-008-reference-http-flow.mts'

type CopySetup = {
  task: JmTaskView
  personRef: Record<string, unknown>
  overrideText: string
}

async function setupCopyScenario(base: ReferenceBase): Promise<CopySetup> {
  const task = await createTourWithOutfits(base)
  assert.equal(task.version, 2)
  assert.equal(task.budget, 300)
  assert.equal(task.spent, 0)

  const person = syntheticVideo({ width: 720, height: 1280, seconds: 3, color: 'olive' })
  const personUpload = await sendReferenceUpload(base, task.id, 'person', {
    expectedVersion: 2,
    fileName: '人物.mp4',
    contentType: 'video/mp4',
    bytes: person,
    crop: PERSON_CROP,
  })
  const personRef = referenceBodyOf(personUpload.response, 200).reference as Record<string, unknown>
  assert.equal(referenceBodyOf(personUpload.response, 200).task_version, 3)

  const wardrobe = syntheticPng(400, 400, [210, 150, 90])
  const wardrobeUpload = await sendReferenceUpload(base, task.id, 'wardrobe', {
    expectedVersion: 3,
    fileName: '服装.png',
    contentType: 'image/png',
    bytes: wardrobe,
    crop: WARDROBE_CROP,
  })
  assert.equal(referenceBodyOf(wardrobeUpload.response, 200).task_version, 4)

  const overrideText = '带看第一段自定义提示词：从生产区开始慢慢走'
  const saved = await savePrompts(base, task.id, {
    expectedVersion: 4,
    edits: [{ index: 1, text: overrideText }],
  })
  assert.equal(saved.status, 200, saved.text)
  const savedPrompts = saved.body as { segments: Record<string, unknown>[]; task: { version: number } }
  assert.equal(savedPrompts.segments[0]!.is_custom, true)
  assert.equal(savedPrompts.task.version, 5)
  return { task, personRef, overrideText }
}

async function assertNarrationCopyRejected(base: ReferenceBase): Promise<void> {
  const narration = taskOf(await createTask(base.ctx, base.group, base.project.id, taskBody()), 201)
  assertJmError(
    await copyAppearance(base, narration.id, {
      expectedVersion: 1,
      segmentOutfits: [{ index: 1, outfitMode: 'base' }],
    }),
    base.group,
    400,
    'JM_APPEARANCE_COPY_INVALID',
  )
}

type CopyExecution = {
  modelRequestsBefore: number
  executionsBefore: number
  copyTaskId: string
}

async function executeCopyAppearance(base: ReferenceBase, setup: CopySetup): Promise<CopyExecution> {
  const modelRequestsBefore = base.simulator.requests.length
  const executionsBefore = base.mediaSimulator.executions.size
  const copied = await copyAppearance(base, setup.task.id, {
    expectedVersion: 5,
    name: '白色毛衣换装版',
    segmentOutfits: [{ index: 2, outfitMode: 'custom', outfitCustom: '白色毛衣' }],
  })
  const copiedBody = referenceBodyOf(copied, 201)
  const copyTask = copiedBody.task as Record<string, unknown>
  assert.match(String(copyTask.id), /^jmt_/u)
  assert.equal(copyTask.name, '白色毛衣换装版')
  assert.equal(copyTask.kind, 'tour')
  assert.equal(copyTask.version, 1)
  assert.equal(copyTask.budget, 300)
  assert.equal(copyTask.spent, 0)
  const copySegments = copyTask.segments as Record<string, unknown>[]
  assert.equal(copySegments.length, 3)
  for (const segment of copySegments) {
    assert.ok(!segment.file, '复制换装不应携带已生成视频')
    assert.ok(!segment.status, '复制换装不应携带生成状态')
    assert.ok(!segment.cost, '复制换装不应携带已发生费用')
  }
  assert.equal(copySegments[0]!.prompt_override, setup.overrideText)
  assert.equal(copySegments[0]!.prompt, setup.overrideText)
  const seg1Tour = copySegments[1]!.tour as Record<string, unknown>
  assert.equal(seg1Tour.outfit_mode, 'custom')
  assert.equal(seg1Tour.outfit_custom, '白色毛衣')
  const seg2Tour = copySegments[2]!.tour as Record<string, unknown>
  assert.equal(seg2Tour.outfit_mode, 'custom')
  assert.equal(seg2Tour.outfit_custom, '红色连衣裙')
  assert.equal(copyTask.spent, 0)
  assert.equal(segmentDeps(copyTask as never, 1).person !== undefined, true)
  assert.equal(segmentDeps(copyTask as never, 2).person !== undefined, true)
  assert.equal(segmentDeps(copyTask as never, 1).wardrobe !== undefined, true)
  assert.equal(segmentDeps(copyTask as never, 2).wardrobe, undefined)
  return { modelRequestsBefore, executionsBefore, copyTaskId: copyTask.id as string }
}

async function assertCopyPrompts(
  base: ReferenceBase,
  execution: CopyExecution,
  setup: CopySetup,
): Promise<void> {
  const copyPrompts = await getPrompts(base, execution.copyTaskId)
  assert.equal(copyPrompts.status, 200, copyPrompts.text)
  const copyPromptBody = copyPrompts.body as {
    segments: Record<string, unknown>[]
    prompt_history: Record<string, unknown>[]
  }
  assert.equal(copyPromptBody.segments[0]!.prompt, setup.overrideText)
  assert.equal(copyPromptBody.segments[0]!.is_custom, true)
  assert.equal(copyPromptBody.segments[1]!.is_custom, false)
  assert.equal(copyPromptBody.prompt_history.length, 1)
  assert.equal(copyPromptBody.prompt_history[0]!.nextOverride, setup.overrideText)
  assert.equal(copyPromptBody.prompt_history[0]!.segmentIndex, 1)
}

async function assertCopyReferences(
  base: ReferenceBase,
  execution: CopyExecution,
  setup: CopySetup,
): Promise<void> {
  const copyRefs = referencesOf(await readReferences(base, execution.copyTaskId))
  const copyPerson = copyRefs.references.person as Record<string, unknown>
  assert.equal(copyPerson.revision, 1)
  assert.equal(copyPerson.status, 'active')
  assert.equal(processedOf(copyPerson).platform_version_id, processedOf(setup.personRef).platform_version_id)
  assert.equal(sourceOf(copyPerson).sha256, sourceOf(setup.personRef).sha256)
  const copyPersonHistory = copyPerson.history as Record<string, unknown>[]
  assert.equal(copyPersonHistory.length, 1)
  assert.equal(copyPersonHistory[0]!.event, 'copied_from')
  assert.equal(copyPersonHistory[0]!.source_task_id, setup.task.id)
  assert.equal(copyPersonHistory[0]!.source_revision, 1)
  assert.equal(copyPersonHistory[0]!.platform_version_id, processedOf(setup.personRef).platform_version_id)
  const copyWardrobe = copyRefs.references.wardrobe as Record<string, unknown>
  assert.equal(copyWardrobe.revision, 1)
  assert.equal((copyWardrobe.history as Record<string, unknown>[])[0]!.event, 'copied_from')
  assert.equal(copyRefs.appearance_copies.length, 1)
  const copyRecord = copyRefs.appearance_copies[0]!
  assert.match(String(copyRecord.copy_id), /^jmcp_/u)
  assert.equal(copyRecord.source_task_id, setup.task.id)
  assert.equal(copyRecord.target_task_id, execution.copyTaskId)
  assert.deepEqual(copyRecord.budget, {
    source_budget: 300,
    source_spent: 0,
    target_budget: 300,
    target_spent: 0,
    relation: 'copied_without_charge',
  })
  const segmentMap = copyRecord.segment_map as Record<string, unknown>[]
  assert.equal(segmentMap.length, 3)
  assert.deepEqual(
    segmentMap.map((entry) => [entry.source_index, entry.target_index, entry.outfit_changed]),
    [
      [0, 0, false],
      [1, 1, true],
      [2, 2, false],
    ],
  )
  const copyPromptHistory = copyRecord.prompt_history as Record<string, unknown>[]
  assert.equal(copyPromptHistory.length, 1)
  assert.equal(copyPromptHistory[0]!.nextOverride, setup.overrideText)
  assert.equal('actorUserId' in copyPromptHistory[0]!, false)
  assert.equal((copyRecord.source_references as unknown[]).length, 2)
  assert.equal((copyRecord.target_references as unknown[]).length, 2)
}

async function assertSourceUnchanged(
  base: ReferenceBase,
  setup: CopySetup,
  execution: CopyExecution,
): Promise<void> {
  const sourceRefs = referencesOf(await readReferences(base, setup.task.id))
  assert.equal(sourceRefs.task_version, 5)
  assert.equal((sourceRefs.references.person as Record<string, unknown>).revision, 1)
  assert.deepEqual(
    ((sourceRefs.references.person as Record<string, unknown>).history as Record<string, unknown>[]).map(
      (entry) => entry.event,
    ),
    ['bound'],
  )
  const sourceAfter = await getTourTask(base, setup.task.id)
  assert.equal(sourceAfter.version, 5)
  assert.equal(sourceAfter.budget, 300)
  assert.equal(sourceAfter.spent, 0)
  assert.equal(base.simulator.requests.length, execution.modelRequestsBefore)
  assert.equal(base.mediaSimulator.executions.size, execution.executionsBefore)
}

async function assertSharedReferenceGrants(
  base: ReferenceBase,
  setup: CopySetup,
  execution: CopyExecution,
): Promise<void> {
  const sourceGrant = referenceBodyOf(await referenceReadGrant(base, setup.task.id, 'person')).grant as {
    versionId: string
  }
  const copyGrant = referenceBodyOf(await referenceReadGrant(base, execution.copyTaskId, 'person')).grant as {
    versionId: string
  }
  assert.equal(sourceGrant.versionId, processedOf(setup.personRef).platform_version_id)
  assert.equal(copyGrant.versionId, processedOf(setup.personRef).platform_version_id)
  const sourceBytes = await fetchGrant(sourceGrant as never)
  const copyBytes = await fetchGrant(copyGrant as never)
  assert.equal(sha256Hex(sourceBytes.bytes), processedOf(setup.personRef).sha256)
  assert.equal(sha256Hex(copyBytes.bytes), processedOf(setup.personRef).sha256)
}

async function assertCopyValidationErrors(base: ReferenceBase, setup: CopySetup): Promise<void> {
  assertJmError(
    await copyAppearance(base, setup.task.id, { expectedVersion: 4 }),
    base.group,
    409,
    'JM_TASK_CONFLICT',
  )
  assertJmError(
    await copyAppearance(base, setup.task.id, { expectedVersion: 5, name: '   ' }),
    base.group,
    400,
    'JM_APPEARANCE_COPY_INVALID',
  )
  assertJmError(
    await copyAppearance(base, setup.task.id, {
      expectedVersion: 5,
      segmentOutfits: [
        { index: 2, outfitMode: 'base' },
        { index: 2, outfitMode: 'custom', outfitCustom: '白色毛衣' },
      ],
    }),
    base.group,
    400,
    'JM_APPEARANCE_COPY_INVALID',
  )
  assertJmError(
    await copyAppearance(base, setup.task.id, {
      expectedVersion: 5,
      segmentOutfits: [{ index: 9, outfitMode: 'base' }],
    }),
    base.group,
    400,
    'JM_APPEARANCE_COPY_INVALID',
  )
  assertJmError(
    await copyAppearance(base, setup.task.id, {
      expectedVersion: 5,
      segmentOutfits: [{ index: 2, outfitMode: 'custom', outfitCustom: '' }],
    }),
    base.group,
    400,
    'JM_APPEARANCE_COPY_INVALID',
  )
}

async function assertDefaultCopyAndSourceStatus(
  base: ReferenceBase,
  setup: CopySetup,
  execution: CopyExecution,
): Promise<void> {
  const secondCopy = await copyAppearance(base, setup.task.id, { expectedVersion: 5 })
  const secondCopyBody = referenceBodyOf(secondCopy, 201)
  const secondTask = secondCopyBody.task as Record<string, unknown>
  assert.equal(secondTask.name, `${setup.task.name} · 换装`)
  assert.equal(secondTask.version, 1)
  assert.equal(secondTask.budget, 300)
  assert.equal(secondTask.spent, 0)
  const secondTaskId = secondTask.id as string
  const secondRefs = referencesOf(await readReferences(base, secondTaskId))
  assert.equal(secondRefs.appearance_copies.length, 1)
  const secondMap = secondRefs.appearance_copies[0]!.segment_map as Record<string, unknown>[]
  assert.equal(
    secondMap.every((entry) => entry.outfit_changed === false),
    true,
  )
  assert.equal((await getTask(base.ctx, base.group, base.project.id, execution.copyTaskId)).status, 200)
}

export async function copyAppearanceScenario(base: ReferenceBase): Promise<void> {
  const setup = await setupCopyScenario(base)
  await assertNarrationCopyRejected(base)
  const execution = await executeCopyAppearance(base, setup)
  await assertCopyPrompts(base, execution, setup)
  await assertCopyReferences(base, execution, setup)
  await assertSourceUnchanged(base, setup, execution)
  await assertSharedReferenceGrants(base, setup, execution)
  await assertCopyValidationErrors(base, setup)
  await assertDefaultCopyAndSourceStatus(base, setup, execution)
}
