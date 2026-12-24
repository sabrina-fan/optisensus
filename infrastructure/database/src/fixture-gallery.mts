type Row = Record<string, unknown>

type GallerySeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'
const EXPIRES_AT = '2030-01-01T00:00:00.000Z'

function fixtureBase(seed: GallerySeed): Row {
  return {
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
  }
}

function fixtureEntry(seed: GallerySeed): Row {
  return {
    id: `gallery-entry-${seed.label}-opus-001`,
    ...fixtureBase(seed),
    entryKey: 'OPUS-001',
    library: 'opus',
    kind: 'style',
    name: '合成春日风格',
    family: 'OPUS',
    note: '合成样例图鉴条目',
    coverSource: 'source',
    previewSource: 'source',
    licenseStatus: 'authorized',
    licenseScope: '合成图鉴授权',
    licenseId: 'SYN-LIC-001',
    licenseExpiresAt: EXPIRES_AT,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function fixtureClip(seed: GallerySeed): Row {
  return {
    id: `gallery-clip-${seed.label}-cy-1`,
    ...fixtureBase(seed),
    projectId: `project-${seed.label}-cy`,
    title: '合成历史成片',
    version: 1,
    status: 'ready',
    licenseStatus: 'authorized',
    licenseScope: '合成历史授权',
    licenseId: 'SYN-HIS-001',
    licenseExpiresAt: EXPIRES_AT,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function fixtureBinding(): Row {
  return {
    kind: 'gallery-reference',
    entryId: 'OPUS-001',
    name: '合成春日风格',
    library: 'opus',
    family: 'OPUS',
    cover: { source: 'source', label: '原库封面' },
    preview: { source: 'source', label: '原库样片' },
    authorization: {
      status: 'authorized',
      scope: '合成图鉴授权',
      licenseId: 'SYN-LIC-001',
      expiresAt: EXPIRES_AT,
    },
  }
}

function fixtureTask(seed: GallerySeed): Row {
  return {
    id: `gallery-task-${seed.label}-cy-1`,
    ...fixtureBase(seed),
    projectId: `project-${seed.label}-cy`,
    title: '合成风格任务',
    templateId: `template-${seed.label}-editing-style`,
    templateVersion: 1,
    templateSnapshotHash: '4'.repeat(64),
    templateFrozen: {
      templateId: `template-${seed.label}-editing-style`,
      version: 1,
      name: '合成模板-editing-style',
      kind: 'editing-style',
      workbench: 'cy',
      snapshot: { sample: 'editing-style' },
      snapshotHash: '4'.repeat(64),
    },
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}

function fixtureTaskItem(seed: GallerySeed): Row {
  return {
    id: `gallery-item-${seed.label}-cy-1`,
    taskId: `gallery-task-${seed.label}-cy-1`,
    ...fixtureBase(seed),
    projectId: `project-${seed.label}-cy`,
    position: 0,
    itemKey: 'reference-1',
    label: '参考片 1',
    bindingKind: 'gallery-reference',
    sourceId: 'OPUS-001',
    binding: fixtureBinding(),
    createdAt: CREATED_AT,
  }
}

export function galleryFixtureRows(seed: GallerySeed): {
  galleryEntries: Row[]
  galleryHistoryClips: Row[]
  galleryTasks: Row[]
  galleryTaskItems: Row[]
} {
  return {
    galleryEntries: [fixtureEntry(seed)],
    galleryHistoryClips: [fixtureClip(seed)],
    galleryTasks: [fixtureTask(seed)],
    galleryTaskItems: [fixtureTaskItem(seed)],
  }
}
