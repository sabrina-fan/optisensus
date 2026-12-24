import { randomUUID } from 'node:crypto'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import {
  parsePromptParameters,
  sha256Text,
  PromptError,
  type PromptGenerationSnapshot,
  type PromptScope,
} from './prompts/index.js'
import { promptView, referenceView, scopeWhere } from './prompt-store-records.js'

export type CreateReferenceInput = {
  scope: PromptScope
  promptId: string
  parameters: unknown
  createdByUserId: string
}

export type ReadReferenceInput = {
  scope: PromptScope
  referenceId: string
}

export type ListReferencesInput = {
  scope: PromptScope
}

export async function createReferenceRecord(
  client: ConnectedBusinessClient,
  input: CreateReferenceInput,
): Promise<PromptGenerationSnapshot> {
  const parsed = parsePromptParameters(input.parameters)
  return client.$transaction(async (transaction) => {
    const row = await transaction.promptEntry.findFirst({
      where: { id: input.promptId, ...scopeWhere(input.scope), status: 'active' },
    })
    if (!row) throw new PromptError('PROMPT_NOT_FOUND', '提示词不存在')
    const entry = promptView(row)
    const created = await transaction.promptGenerationSnapshot.create({
      data: {
        id: `pref_${randomUUID()}`,
        ...scopeWhere(input.scope),
        promptId: entry.id,
        promptTitle: entry.title,
        promptText: entry.promptText,
        promptVersion: entry.version,
        categoryCode: entry.categoryCode,
        tags: entry.tags,
        promptSha256: sha256Text(entry.promptText),
        parameters: parsed.parameters,
        parametersSha256: parsed.parametersHash,
        createdByUserId: input.createdByUserId,
        createdAt: new Date(),
      },
    })
    return referenceView(created)
  })
}

export async function readReferenceRecord(
  client: BusinessModels,
  input: ReadReferenceInput,
): Promise<PromptGenerationSnapshot> {
  const row = await client.promptGenerationSnapshot.findFirst({
    where: { id: input.referenceId, ...scopeWhere(input.scope) },
  })
  if (!row) throw new PromptError('PROMPT_REFERENCE_NOT_FOUND', '生成引用快照不存在')
  return referenceView(row)
}

export async function listReferenceRecords(
  client: BusinessModels,
  input: ListReferencesInput,
): Promise<PromptGenerationSnapshot[]> {
  const rows = await client.promptGenerationSnapshot.findMany({
    where: scopeWhere(input.scope),
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
  })
  return rows.map(referenceView)
}
