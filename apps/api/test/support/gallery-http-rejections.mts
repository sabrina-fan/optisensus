import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  assertGalleryFailure,
  assertNoGalleryLeak,
  createTemplate,
  listTasks,
  postEntryRaw,
  postTaskRaw,
} from './gallery-http-client.mts'
import { expiredTemplateBody, seedEntries, unauthorizedTemplateBody } from './gallery-http-fixtures.mts'
import { seedClips } from './gallery-http-catalog.mts'

type BindingCase = {
  label: string
  binding: Record<string, unknown>
  templateVersion: number
  status: number
  code: string
  message?: string
  forbidden?: readonly string[]
}

function taskBody(
  templateId: string,
  input: BindingCase | { templateVersion: number; binding?: Record<string, unknown> },
) {
  return {
    title: `拒绝-${'label' in input ? input.label : '模板'}`,
    templateId,
    templateVersion: input.templateVersion,
    items: [
      {
        itemKey: 'item-1',
        label: '条目一',
        binding: input.binding ?? { kind: 'none' },
      },
    ],
  }
}

async function createRejectionFixtures(ctx: PermissionContext, group: SyntheticGroup, projectId: string) {
  const entries = await seedEntries(ctx, group)
  const clips = await seedClips(ctx, group, projectId)
  const template = await createTemplate(ctx, group, { name: '拒绝测试模板', entryId: 'OPUS-001' })
  const unauthorizedTemplate = await createTemplate(ctx, group, unauthorizedTemplateBody())
  const expiredTemplate = await createTemplate(ctx, group, expiredTemplateBody())
  return { entries, clips, template, unauthorizedTemplate, expiredTemplate }
}

function bindingCase(
  label: string,
  binding: Record<string, unknown>,
  status: number,
  code: string,
  message?: string,
): BindingCase {
  const base = { label, binding, templateVersion: 1, status, code }
  return message === undefined ? base : { ...base, message }
}

function referenceUnavailableCases(unavailable: string): BindingCase[] {
  return [
    bindingCase(
      '示意封面不可作参考',
      { kind: 'gallery-reference', entryId: 'LOCAL-PET-HOOK' },
      400,
      'GALLERY_REFERENCE_UNAVAILABLE',
      unavailable,
    ),
    bindingCase(
      '旧版近似不可作参考',
      { kind: 'gallery-reference', entryId: 'ADAPTED-001' },
      400,
      'GALLERY_REFERENCE_UNAVAILABLE',
      unavailable,
    ),
    bindingCase(
      '本地演示不可作参考',
      { kind: 'gallery-reference', entryId: 'HUB-EXAMPLE' },
      400,
      'GALLERY_REFERENCE_UNAVAILABLE',
      unavailable,
    ),
  ]
}

function unauthorizedGalleryCases(galleryUnauthorized: string): BindingCase[] {
  return [
    bindingCase(
      '未授权图鉴不可参考',
      { kind: 'gallery-reference', entryId: 'UNAUTHORIZED-001' },
      403,
      'GALLERY_UNAUTHORIZED',
      galleryUnauthorized,
    ),
    bindingCase(
      '过期图鉴不可参考',
      { kind: 'gallery-reference', entryId: 'EXPIRED-001' },
      403,
      'GALLERY_UNAUTHORIZED',
      galleryUnauthorized,
    ),
    bindingCase(
      '未授权图鉴不可绑定风格',
      { kind: 'gallery-style', entryId: 'UNAUTHORIZED-001' },
      403,
      'GALLERY_UNAUTHORIZED',
      galleryUnauthorized,
    ),
    bindingCase(
      '过期图鉴不可绑定风格',
      { kind: 'gallery-style', entryId: 'EXPIRED-001' },
      403,
      'GALLERY_UNAUTHORIZED',
      galleryUnauthorized,
    ),
  ]
}

function missingGalleryCases(): BindingCase[] {
  return [
    bindingCase(
      '缺失图鉴不可参考',
      { kind: 'gallery-reference', entryId: 'MISSING-001' },
      404,
      'GALLERY_ENTRY_NOT_FOUND',
    ),
    bindingCase(
      '缺失图鉴不可绑定风格',
      { kind: 'gallery-style', entryId: 'MISSING-001' },
      404,
      'GALLERY_ENTRY_NOT_FOUND',
    ),
  ]
}

function historyBindingCases(
  clips: Awaited<ReturnType<typeof seedClips>>,
  historyUnauthorized: string,
): BindingCase[] {
  return [
    bindingCase(
      '未授权历史成片不可引用',
      { kind: 'history-footage', clipId: clips.unauthorized.clipId },
      403,
      'HISTORY_UNAUTHORIZED',
      historyUnauthorized,
    ),
    bindingCase(
      '过期历史成片不可引用',
      { kind: 'history-footage', clipId: clips.expired.clipId },
      403,
      'HISTORY_UNAUTHORIZED',
      historyUnauthorized,
    ),
    bindingCase(
      '缺失历史成片不可引用',
      { kind: 'history-footage', clipId: 'hst_missing_synthetic' },
      404,
      'HISTORY_NOT_FOUND',
      '该版本的历史成片不存在，请重新选择',
    ),
  ]
}

function bindingCases(clips: Awaited<ReturnType<typeof seedClips>>): BindingCase[] {
  const unavailable = '此条目没有可用的原库参考片，本地演示不能代替原库风格。'
  const galleryUnauthorized = '该图鉴条目未授权或授权已过期，不能引用。'
  const historyUnauthorized = '该历史成片未授权或授权已过期，不能引用。'
  return [
    ...referenceUnavailableCases(unavailable),
    ...unauthorizedGalleryCases(galleryUnauthorized),
    ...missingGalleryCases(),
    ...historyBindingCases(clips, historyUnauthorized),
  ]
}

async function verifyBindingsDenied(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  templateId: string,
  cases: readonly BindingCase[],
): Promise<void> {
  for (const item of cases) {
    const response = await postTaskRaw(ctx, group, projectId, taskBody(templateId, item))
    assertGalleryFailure(response, item.status, item.code, [group.namespace])
    if (item.message) assert.equal((response.body as { message: string }).message, item.message)
  }
}

async function verifyTemplateDenied(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  fixtures: Awaited<ReturnType<typeof createRejectionFixtures>>,
): Promise<void> {
  const cases: BindingCase[] = [
    {
      label: '未授权模板',
      binding: { kind: 'none' },
      templateVersion: 1,
      status: 403,
      code: 'TEMPLATE_UNAUTHORIZED',
      message: '模板未授权或授权已过期，不能引用。',
    },
    {
      label: '过期模板',
      binding: { kind: 'none' },
      templateVersion: 1,
      status: 403,
      code: 'TEMPLATE_UNAUTHORIZED',
      message: '模板未授权或授权已过期，不能引用。',
    },
  ]
  for (const item of cases) {
    const templateId =
      item.label === '未授权模板'
        ? fixtures.unauthorizedTemplate.templateId
        : fixtures.expiredTemplate.templateId
    const response = await postTaskRaw(ctx, group, projectId, taskBody(templateId, item))
    assertGalleryFailure(response, 403, 'TEMPLATE_UNAUTHORIZED', [group.namespace])
    assert.equal((response.body as { message: string }).message, item.message)
  }
  const missing = await postTaskRaw(ctx, group, projectId, {
    ...taskBody('tpl_00000000-0000-0000-0000-000000000000', { templateVersion: 1 }),
  })
  assertGalleryFailure(missing, 404, 'TEMPLATE_NOT_FOUND', [group.namespace])
  const wrongVersion = await postTaskRaw(ctx, group, projectId, {
    ...taskBody(fixtures.template.templateId, { templateVersion: 99 }),
  })
  assertGalleryFailure(wrongVersion, 404, 'TEMPLATE_VERSION_NOT_FOUND', [group.namespace])
}

export async function runGalleryRejectionScenario(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
): Promise<void> {
  const fixtures = await createRejectionFixtures(ctx, group, projectId)
  await verifyBindingsDenied(
    ctx,
    group,
    projectId,
    fixtures.template.templateId,
    bindingCases(fixtures.clips),
  )
  await verifyTemplateDenied(ctx, group, projectId, fixtures)
  const duplicate = await postEntryRaw(ctx, group, {
    entryKey: 'OPUS-001',
    library: 'opus',
    kind: 'style',
    name: '重复条目',
    family: 'OPUS',
    note: '冲突',
    coverSource: 'source',
    previewSource: 'source',
    authorization: { status: 'authorized', scope: '合成', licenseId: 'LIC-DUP' },
  })
  assertGalleryFailure(duplicate, 409, 'GALLERY_ENTRY_CONFLICT', [group.namespace])
  const tasks = await listTasks(ctx, group, projectId)
  assert.equal(tasks.length, 0)
  assertNoGalleryLeak(duplicate, [group.namespace])
}
