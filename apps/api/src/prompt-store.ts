import { connectGeneratedClient } from '@optisensus/database'
import type {
  PromptCategory,
  PromptDeletion,
  PromptEntry,
  PromptGenerationSnapshot,
  PromptListResult,
} from './prompts/index.js'
import {
  createCategoryRecord,
  listCategoryRecords,
  updateCategoryRecord,
  type CreateCategoryInput,
  type ListCategoriesInput,
  type UpdateCategoryInput,
} from './prompt-store-categories.js'
import {
  createPromptRecord,
  deletePromptRecord,
  getPromptRecord,
  listPromptRecords,
  updatePromptRecord,
  type CreatePromptInput,
  type DeletePromptInput,
  type GetPromptInput,
  type ListPromptsInput,
  type UpdatePromptInput,
} from './prompt-store-entries.js'
import {
  createReferenceRecord,
  listReferenceRecords,
  readReferenceRecord,
  type CreateReferenceInput,
  type ListReferencesInput,
  type ReadReferenceInput,
} from './prompt-store-references.js'
import { syncCategoryRecord, type SyncCategoryInput, type SyncCategoryResult } from './prompt-store-sync.js'

export type PromptStore = {
  createCategory(input: CreateCategoryInput): Promise<PromptCategory>
  updateCategory(input: UpdateCategoryInput): Promise<PromptCategory>
  listCategories(input: ListCategoriesInput): Promise<PromptCategory[]>
  createPrompt(input: CreatePromptInput): Promise<PromptEntry>
  getPrompt(input: GetPromptInput): Promise<PromptEntry>
  listPrompts(input: ListPromptsInput): Promise<PromptListResult>
  updatePrompt(input: UpdatePromptInput): Promise<PromptEntry>
  deletePrompt(input: DeletePromptInput): Promise<PromptDeletion>
  createReference(input: CreateReferenceInput): Promise<PromptGenerationSnapshot>
  readReference(input: ReadReferenceInput): Promise<PromptGenerationSnapshot>
  listReferences(input: ListReferencesInput): Promise<PromptGenerationSnapshot[]>
  syncCategory(input: SyncCategoryInput): Promise<SyncCategoryResult>
  disconnect(): Promise<void>
}

export async function connectPromptStore(canvasUrl: string): Promise<PromptStore> {
  const client = await connectGeneratedClient('business', canvasUrl)
  return {
    createCategory: (input) => createCategoryRecord(client, input),
    updateCategory: (input) => updateCategoryRecord(client, input),
    listCategories: (input) => listCategoryRecords(client, input),
    createPrompt: (input) => createPromptRecord(client, input),
    getPrompt: (input) => getPromptRecord(client, input),
    listPrompts: (input) => listPromptRecords(client, input),
    updatePrompt: (input) => updatePromptRecord(client, input),
    deletePrompt: (input) => deletePromptRecord(client, input),
    createReference: (input) => createReferenceRecord(client, input),
    readReference: (input) => readReferenceRecord(client, input),
    listReferences: (input) => listReferenceRecords(client, input),
    syncCategory: (input) => syncCategoryRecord(client, input),
    disconnect: () => client.$disconnect(),
  }
}
