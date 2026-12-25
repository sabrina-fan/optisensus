type Row = Record<string, unknown>

type ScriptPairingSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

type ScriptPairingScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  projectId: string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'

function documentRow(seed: ScriptPairingSeed, scope: ScriptPairingScope): Row {
  return {
    id: `script-doc-${seed.label}-cy-0`,
    ...scope,
    fileName: `fixture-script-${seed.label}.txt`,
    stem: `fixture-script-${seed.label}`,
    format: 'txt',
    content: '合成文案',
    sha256: '8'.repeat(64),
    byteSize: BigInt(24),
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  }
}

function videoRow(seed: ScriptPairingSeed, scope: ScriptPairingScope, videoId: string): Row {
  return {
    id: videoId,
    ...scope,
    assetId: `asset-${seed.label}-cy`,
    versionId: `av-${seed.label}-cy-1`,
    fileName: `raw-${seed.label}.mp4`,
    stem: `raw-${seed.label}`,
    sha256: '7'.repeat(64),
    byteSize: BigInt(128),
    contentType: 'video/mp4',
    choice: 'auto',
    scriptId: null,
    manuscriptText: '合成手稿',
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  }
}

function draftRow(seed: ScriptPairingSeed, scope: ScriptPairingScope, videoId: string): Row {
  return {
    id: `script-draft-${seed.label}-cy-0`,
    ...scope,
    videoId,
    transcriptionId: `spc-fixture-${seed.label}-cy`,
    status: 'generating',
    modelJson: { purpose: 'speech.transcribe', profileKey: 'fixture-speech-profile', parameters: {} },
    originalJson: null,
    correctedJson: null,
    revision: 0,
    errorJson: null,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  }
}

export function scriptPairingFixtureRows(seed: ScriptPairingSeed): {
  projectScriptDocuments: Row[]
  projectScriptVideos: Row[]
  projectScriptDrafts: Row[]
} {
  const scope: ScriptPairingScope = {
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    projectId: `project-${seed.label}-cy`,
  }
  const videoId = `script-video-${seed.label}-cy-0`
  return {
    projectScriptDocuments: [documentRow(seed, scope)],
    projectScriptVideos: [videoRow(seed, scope, videoId)],
    projectScriptDrafts: [draftRow(seed, scope, videoId)],
  }
}

export function scriptPairingBatchRows(business: {
  projectScriptDocuments: Row[]
  projectScriptVideos: Row[]
  projectScriptDrafts: Row[]
}): Record<string, Row[]> {
  return {
    'business.project_script_documents': business.projectScriptDocuments,
    'business.project_script_videos': business.projectScriptVideos,
    'business.project_script_drafts': business.projectScriptDrafts,
  }
}
