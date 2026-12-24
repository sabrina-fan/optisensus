import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  assertGalleryFailure,
  createTemplate,
  listTemplates,
  readTemplateOk,
} from './gallery-http-client.mts'
import { authorized, expiredTemplateBody, unauthorizedTemplateBody } from './gallery-http-fixtures.mts'
import type { GalleryTemplateView } from './gallery-http-types.mts'

type SeededTemplates = {
  reference: GalleryTemplateView
  illustrated: GalleryTemplateView
  unauthorized: GalleryTemplateView
  expired: GalleryTemplateView
}

function templateFromEntryBody(name: string, entryId: string): Record<string, unknown> {
  return { name, entryId }
}

async function createReferenceTemplates(
  ctx: PermissionContext,
  group: SyntheticGroup,
): Promise<SeededTemplates> {
  const reference = await createTemplate(ctx, group, templateFromEntryBody('原库参考模板', 'OPUS-001'))
  const illustrated = await createTemplate(
    ctx,
    group,
    templateFromEntryBody('示意封面风格模板', 'LOCAL-PET-HOOK'),
  )
  const unauthorizedTemplate = await createTemplate(ctx, group, unauthorizedTemplateBody())
  const expiredTemplate = await createTemplate(ctx, group, expiredTemplateBody())
  assert.equal(reference.kind, 'editing-style')
  assert.equal(reference.workbench, 'cy')
  assert.equal(reference.version, 1)
  assert.equal(reference.latestVersion, 1)
  assert.equal(reference.status, 'active')
  assert.match(reference.templateId, /^tpl_/u)
  assert.match(reference.snapshotHash, /^[0-9a-f]{64}$/u)
  assert.equal(reference.style.entryId, 'OPUS-001')
  assert.equal(reference.cover.label, '原库封面')
  assert.equal(reference.preview?.label, '原库样片')
  assert.deepEqual(reference.authorization, authorized('LIC-OPUS-001'))
  assert.equal(illustrated.style.entryId, 'LOCAL-PET-HOOK')
  assert.equal(illustrated.cover.source, 'illustration')
  assert.equal(illustrated.cover.label, '示意封面')
  assert.equal(illustrated.preview, null)
  assert.deepEqual(illustrated.authorization, authorized('LIC-LOCAL-001'))
  assert.equal(unauthorizedTemplate.authorization.status, 'unauthorized')
  assert.equal(expiredTemplate.authorization.status, 'expired')
  assert.notEqual(reference.templateId, illustrated.templateId)
  return {
    reference,
    illustrated,
    unauthorized: unauthorizedTemplate,
    expired: expiredTemplate,
  }
}

async function verifyTemplateReadback(
  ctx: PermissionContext,
  group: SyntheticGroup,
  templates: SeededTemplates,
): Promise<void> {
  const list = await listTemplates(ctx, group)
  assert.equal(list.length, 4)
  const readBack = await readTemplateOk(ctx, group, templates.reference.templateId, { version: '1' })
  assert.deepEqual(readBack, templates.reference)
  const byLatest = await readTemplateOk(ctx, group, templates.illustrated.templateId)
  assert.deepEqual(byLatest, templates.illustrated)
}

async function verifyTemplateCreationDenials(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  const conflict = await ctx.client.request(
    `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/gallery/templates`,
    { method: 'POST', cookie: group.account.cookie, body: { name: '原库参考模板', entryId: 'OPUS-001' } },
  )
  assertGalleryFailure(conflict, 409, 'TEMPLATE_NAME_CONFLICT', [group.namespace])
  for (const entryId of ['UNAUTHORIZED-001', 'EXPIRED-001']) {
    const denied = await ctx.client.request(
      `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/gallery/templates`,
      { method: 'POST', cookie: group.account.cookie, body: { name: `拒绝-${entryId}`, entryId } },
    )
    assertGalleryFailure(denied, 403, 'GALLERY_UNAUTHORIZED', [entryId, group.namespace])
  }
  const missing = await ctx.client.request(
    `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/gallery/templates`,
    { method: 'POST', cookie: group.account.cookie, body: { name: '缺失条目', entryId: 'MISSING-001' } },
  )
  assertGalleryFailure(missing, 404, 'GALLERY_ENTRY_NOT_FOUND', ['MISSING-001', group.namespace])
}

export async function verifyTemplateCatalog(
  ctx: PermissionContext,
  group: SyntheticGroup,
): Promise<SeededTemplates> {
  const templates = await createReferenceTemplates(ctx, group)
  await verifyTemplateReadback(ctx, group, templates)
  await verifyTemplateCreationDenials(ctx, group)
  return templates
}
