import { createHash } from 'node:crypto'

type Row = Record<string, unknown>

type PromptSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const PROMPT_TEXT = '合成样例：公园与湖边晨雾'
const PARAMETERS = { model: 'synthetic-image-v1', aspectRatio: '16:9', count: 1 }

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

type PromptRowSeed = {
  label: string
  workspaceId: string
  ownerNamespace: string
  categoryId: string
  entryId: string
  snapshotId: string
}

function categoryRow(seed: PromptRowSeed): Row {
  return {
    id: seed.categoryId,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace,
    workbench: 'ic',
    code: 'synthetic-scene',
    name: '合成场景分类',
    description: '合成提示词分类样例',
    sourceKind: 'custom',
    sourceUrl: null,
    revision: '',
    enabled: true,
    version: 1,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  }
}

function entryRow(seed: PromptRowSeed): Row {
  return {
    id: seed.entryId,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace,
    workbench: 'ic',
    categoryCode: 'synthetic-scene',
    title: '合成公园提示词',
    promptText: PROMPT_TEXT,
    tags: ['公园', '湖边'],
    coverUrl: null,
    sourceKind: 'local',
    externalKey: null,
    locallyEdited: false,
    status: 'active',
    version: 1,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    deletedAt: null,
  }
}

function snapshotRow(seed: PromptRowSeed): Row {
  return {
    id: seed.snapshotId,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace,
    workbench: 'ic',
    promptId: seed.entryId,
    promptTitle: '合成公园提示词',
    promptText: PROMPT_TEXT,
    promptVersion: 1,
    categoryCode: 'synthetic-scene',
    tags: ['公园', '湖边'],
    promptSha256: sha256(PROMPT_TEXT),
    parameters: PARAMETERS,
    parametersSha256: sha256(JSON.stringify(PARAMETERS)),
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}

export function promptFixtureRows(seed: PromptSeed): {
  promptCategories: Row[]
  promptEntries: Row[]
  promptGenerationSnapshots: Row[]
} {
  const rowSeed: PromptRowSeed = {
    label: seed.label,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    categoryId: `prompt-category-${seed.label}-ic`,
    entryId: `prompt-entry-${seed.label}-ic`,
    snapshotId: `prompt-reference-${seed.label}-ic`,
  }
  return {
    promptCategories: [categoryRow(rowSeed)],
    promptEntries: [entryRow(rowSeed)],
    promptGenerationSnapshots: [snapshotRow(rowSeed)],
  }
}
