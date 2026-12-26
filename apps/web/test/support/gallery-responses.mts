export const auth = {
  status: 'authorized' as const,
  scope: '合成授权范围',
  licenseId: 'LIC-001',
  expiresAt: '2030-01-01T00:00:00.000Z',
}
const style = {
  entryId: 'OPUS-001',
  library: 'opus' as const,
  kind: 'style' as const,
  name: '原库参考样片',
  family: 'OPUS',
  note: '合成条目',
}
export const cover = { source: 'source' as const, label: '原库封面' }
export const preview = { source: 'source' as const, label: '原库样片' }

export function entryValue(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    entryId: 'OPUS-001',
    library: 'opus',
    kind: 'style',
    name: '原库参考样片',
    family: 'OPUS',
    note: '合成条目',
    cover,
    preview,
    coverSource: 'source',
    previewSource: 'source',
    authorization: auth,
    authorizationActive: true,
    referenceAllowed: true,
    styleBindable: true,
    createdAt: '2026-12-24T08:00:00.000Z',
    updatedAt: '2026-12-24T08:00:00.000Z',
    ...overrides,
  }
}

export function templateCore(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    templateId: 'tpl-1',
    version: 1,
    name: '合成模板',
    kind: 'editing-style',
    workbench: 'cy',
    style,
    cover,
    preview,
    authorization: auth,
    snapshotHash: 'a'.repeat(64),
    ...overrides,
  }
}

export function clipValue(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    clipId: 'hst-1',
    projectId: 'prj-1',
    title: '合成历史成片',
    version: 2,
    status: 'ready',
    authorization: auth,
    authorizationActive: true,
    referenceAllowed: true,
    createdAt: '2026-12-24T08:00:00.000Z',
    updatedAt: '2026-12-24T08:00:00.000Z',
    ...overrides,
  }
}

export function taskValue() {
  return {
    taskId: 'gts-1',
    projectId: 'prj-1',
    title: '混批任务',
    template: templateCore(),
    items: [
      {
        position: 0,
        itemKey: 'item-1',
        label: '图鉴参考片',
        binding: {
          kind: 'gallery-reference',
          entryId: 'OPUS-001',
          name: '原库参考样片',
          library: 'opus',
          family: 'OPUS',
          cover,
          preview,
          authorization: auth,
        },
      },
      {
        position: 1,
        itemKey: 'item-2',
        label: '历史成片',
        binding: {
          kind: 'history-footage',
          clipId: 'hst-1',
          title: '合成历史成片',
          version: 2,
          authorization: auth,
        },
      },
      { position: 2, itemKey: 'item-3', label: '不绑定', binding: { kind: 'none' } },
    ],
    createdAt: '2026-12-24T08:00:00.000Z',
  }
}
