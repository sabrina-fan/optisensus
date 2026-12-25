import type { NarrationForm } from './narration-form.ts'
import type { JmShootingMode } from './narration-types.ts'

export type NarrationDraftSegment = { text: string; duration: string }

export type NarrationDraftPrompts = {
  shootingMode: JmShootingMode
  wardrobe: string
  promptDrafts: Record<number, string>
}

export type NarrationDraftSnapshot = {
  schema: 1
  form: NarrationForm
  segments: NarrationDraftSegment[]
  prompts: NarrationDraftPrompts | null
}

export type ParsedNarrationDraft = {
  id: string
  taskId: string
  roundKey: string
  version: 1
  baseline: string
  snapshot: NarrationDraftSnapshot
  pending: boolean
  editedAt: number
  checkpoint: string
  savedAt: string
}

export type NarrationDraftState = 'idle' | 'pending' | 'backed_up' | 'restored' | 'conflict' | 'saved'

export type NarrationDraftSaveInput = {
  task: string
  version: 1
  round_key: string
  baseline: string
  snapshot: Record<string, unknown>
  pending: boolean
  edited_at: number
  checkpoint: string
}
