import type { GalleryStore } from '../gallery-store.ts'
import type { TemplateStore } from '../template-store.ts'
import { authorizationActive, entryStyleBindable, snapshotFromEntry } from './domain.ts'
import { GalleryError } from './errors.ts'
import { frozenFromVersion, snapshotForVersion } from './presentations.ts'
import type { TemplateSnapshotSource } from './policy-template.ts'
import type { CreateTaskInput } from './policy-task.ts'
import type { GalleryProjectContext } from '../gallery-scope.ts'
import type { GalleryScope, StyleTemplateFrozen, StyleTemplateSnapshot } from './types.ts'

function templateScopeFor(scope: GalleryProjectContext) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'cy' as const,
  }
}

export async function resolveTemplateSnapshot(
  store: GalleryStore,
  scope: GalleryScope,
  source: TemplateSnapshotSource,
  now: Date,
): Promise<StyleTemplateSnapshot> {
  if (source.kind === 'snapshot') return source.snapshot
  const entry = await store.entryByKey(scope, source.entryId)
  if (!entry) throw new GalleryError('GALLERY_ENTRY_NOT_FOUND')
  if (!entryStyleBindable(entry, now)) throw new GalleryError('GALLERY_UNAUTHORIZED')
  return snapshotFromEntry(entry)
}

export async function freezeTaskTemplate(
  store: TemplateStore,
  scope: GalleryProjectContext,
  input: CreateTaskInput,
  now: Date,
): Promise<StyleTemplateFrozen> {
  const version = await store.read({
    scope: templateScopeFor(scope),
    kind: 'editing-style',
    templateId: input.templateId,
    version: input.templateVersion,
    purpose: 'new-run',
  })
  const snapshot = snapshotForVersion(version)
  if (!snapshot) throw new GalleryError('TEMPLATE_PRESENTATION_INVALID')
  if (!authorizationActive(snapshot.authorization, now)) throw new GalleryError('TEMPLATE_UNAUTHORIZED')
  return frozenFromVersion(version, snapshot)
}
