type Row = Record<string, unknown>

type PopostSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'
const REQUEST_HASH = 'a'.repeat(64)
const SNAPSHOT_DIGEST = 'b'.repeat(64)
const PLAN_DIGEST = 'c'.repeat(64)

function scopeColumns(seed: PopostSeed, userId: string): Row {
  return {
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    projectId: `project-${seed.label}-ic`,
    ownerUserId: userId,
  }
}

function snapshotJson(seed: PopostSeed): Row {
  return {
    format: 'optisensus.popost@1',
    name: '合成场景工程',
    spec: {
      format: 'video',
      width: 180,
      height: 320,
      fps: 30,
      style: 'dissolve',
      fontFamily: 'Noto Sans CJK SC',
      script: null,
      voice: { enabled: false, voice: null, profileKey: null, parameters: {} },
      scenes: [
        {
          heading: '合成镜头',
          body: '仅用于数据库夹具的合成场景。',
          narration: null,
          seconds: 1,
          visualVersionId: null,
          audioVersionId: null,
        },
      ],
    },
    workspaceId: seed.workspaceId,
  }
}

function fixtureProject(seed: PopostSeed, userId: string): Row {
  return {
    id: `popost-${seed.label}-ic-project-0`,
    ...scopeColumns(seed, userId),
    requestKey: `fixture-popost-${seed.label}`,
    requestHash: REQUEST_HASH,
    name: '合成场景工程',
    latestVersion: 1,
    createdByUserId: userId,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function fixtureVersion(seed: PopostSeed, userId: string, popostId: string): Row {
  return {
    id: `popost-${seed.label}-ic-version-1`,
    ...scopeColumns(seed, userId),
    popostId,
    version: 1,
    name: '合成场景工程',
    snapshotJson: snapshotJson(seed),
    snapshotDigest: SNAPSHOT_DIGEST,
    createdByUserId: userId,
    createdAt: CREATED_AT,
  }
}

function fixtureRender(seed: PopostSeed, userId: string, popostId: string): Row {
  return {
    id: `popost-${seed.label}-ic-render-0`,
    ...scopeColumns(seed, userId),
    popostId,
    version: 1,
    requestKey: `fixture-popost-${seed.label}-render-0`,
    requestHash: REQUEST_HASH,
    kind: 'render',
    engine: 'self',
    status: 'failed',
    attempt: 1,
    snapshotDigest: SNAPSHOT_DIGEST,
    planDigest: PLAN_DIGEST,
    outputVersionId: null,
    outputSha256: null,
    outputBytes: null,
    fileName: null,
    contentType: null,
    manifestJson: { kind: 'render', engine: 'self' },
    errorCode: 'POPOST_RENDER_FAILED',
    errorMessage: '合成渲染失败样例',
    createdByUserId: userId,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

export function popostFixtureRows(seed: PopostSeed): {
  popostProjects: Row[]
  popostVersions: Row[]
  popostRenders: Row[]
} {
  const userId = `user-${seed.label}`
  const popostId = `popost-${seed.label}-ic-project-0`
  return {
    popostProjects: [fixtureProject(seed, userId)],
    popostVersions: [fixtureVersion(seed, userId, popostId)],
    popostRenders: [fixtureRender(seed, userId, popostId)],
  }
}

export function popostBatchRows(business: {
  popostProjects: Row[]
  popostVersions: Row[]
  popostRenders: Row[]
}): Record<string, Row[]> {
  return {
    'business.popost_projects': business.popostProjects,
    'business.popost_versions': business.popostVersions,
    'business.popost_renders': business.popostRenders,
  }
}
