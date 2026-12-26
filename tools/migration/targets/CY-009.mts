import { runAdapter } from '../adapter.mts'
import type { GalleryStore } from '../../../apps/api/src/gallery-store.ts'
import type { TemplateStore } from '../../../apps/api/src/template-store.ts'
import type { GalleryEntryRecord, GalleryAuthorization } from '../../../apps/api/src/gallery/types.ts'
import { resolveTaskBindings } from '../../../apps/api/src/gallery/task-bindings.ts'
import { freezeTaskTemplate } from '../../../apps/api/src/gallery/template-binding.ts'
import { parseStyleTemplateFrozen } from '../../../apps/api/src/gallery/presentations.ts'
import { parseTemplateSnapshot } from '../../../apps/api/src/templates/snapshot.ts'
import { GalleryError } from '../../../apps/api/src/gallery/errors.ts'

const scope = {
  workspaceId: 'test',
  ownerNamespace: 'owner',
  workbench: 'cy',
  projectId: 'garden',
  userId: 'editor',
} as const
const now = new Date('2026-01-01T00:00:00Z')
const metadata = {
  ...scope,
  createdByUserId: 'editor',
  createdAt: now.toISOString(),
  updatedAt: now.toISOString(),
}
const items = [
  { itemKey: 'garden', label: '花园', binding: { kind: 'gallery-reference', entryId: 'OPUS-001' } },
  { itemKey: 'small', label: '短片', binding: { kind: 'history-footage', clipId: 'pace-v1' } },
  { itemKey: 'cover', label: '封面', binding: { kind: 'gallery-style', entryId: 'ART-1' } },
] as const
function unexpected(): never {
  throw new Error('离线对照只提供合成记录读取')
}

async function bindings(authorization: GalleryAuthorization, previewSource: 'source' | null) {
  const entry: GalleryEntryRecord = {
    ...metadata,
    id: 'opus',
    entryKey: 'OPUS-001',
    library: 'opus',
    kind: 'style',
    name: '田园',
    family: '风景',
    note: '测试',
    coverSource: 'illustration',
    previewSource,
    authorization,
  }
  const entries: GalleryEntryRecord[] = [
    entry,
    { ...entry, id: 'art', entryKey: 'ART-1', previewSource: null },
  ]
  const clip = {
    ...metadata,
    id: 'pace-v1',
    title: 'pace',
    version: 1,
    status: 'ready',
    authorization,
  } as const
  const store: GalleryStore = {
    entryByKey: async (_, key) => entries.find((e) => e.entryKey === key) ?? null,
    clipById: async (_, id) => (clip.id === id ? clip : null),
    createEntry: unexpected,
    listEntries: unexpected,
    createClip: unexpected,
    listClips: unexpected,
    setClipStatus: unexpected,
    createTask: unexpected,
    listTasks: unexpected,
    taskById: unexpected,
    disconnect: unexpected,
  }
  const result = await resolveTaskBindings(store, scope, items, now)
  return result.map(({ itemKey, binding }) => {
    if (binding.kind === 'history-footage') return [itemKey, binding.kind, binding.title, binding.version]
    if (binding.kind === 'none') return [itemKey, binding.kind]
    return [itemKey, binding.kind, binding.entryId]
  })
}

async function freeze(authorization: GalleryAuthorization, templateVersion: number) {
  const versions = ['蓝调', '暖色'].map(
    (name, index) =>
      ({
        templateId: 'palette',
        version: index + 1,
        name,
        kind: 'editing-style',
        workbench: 'cy',
        ...parseTemplateSnapshot({
          style: { entryId: 'ART-1', library: 'opus', kind: 'style', name, family: '色彩', note: '测试' },
          cover: { source: 'illustration', label: '示意封面' },
          preview: null,
          authorization,
        }),
      }) as const,
  )
  const store: TemplateStore = {
    create: unexpected,
    update: unexpected,
    copy: unexpected,
    list: unexpected,
    retire: unexpected,
    disconnect: unexpected,
    read: async ({ templateId, version }) =>
      versions.find((v) => v.templateId === templateId && v.version === version) ?? unexpected(),
  }
  const frozen = await freezeTaskTemplate(
    store,
    scope,
    { title: '试片', templateId: 'palette', templateVersion, items: [...items] },
    now,
  )
  const readback = parseStyleTemplateFrozen(JSON.parse(JSON.stringify(frozen)))
  return readback ? [readback.version, readback.style.name] : null
}

type Input = { status: 'authorized' | 'unauthorized' } & ({ version: number } | { preview: 'source' | null })
await runAdapter(async (input: Input) => {
  const authorization = {
    status: input.status,
    scope: 'test',
    licenseId: 'synthetic-licence',
    expiresAt: null,
  }
  try {
    return 'version' in input
      ? await freeze(authorization, input.version)
      : await bindings(authorization, input.preview)
  } catch (error) {
    if (
      error instanceof GalleryError &&
      ['GALLERY_UNAUTHORIZED', 'GALLERY_REFERENCE_UNAVAILABLE', 'TEMPLATE_UNAUTHORIZED'].includes(error.code)
    )
      return error.code
    throw error
  }
})
