import { PromptLibraryError } from '../../../lib/prompt-library-client.ts'

type PromptNoticeTone = 'ok' | 'error'
export type PromptNotice = { tone: PromptNoticeTone; text: string }
export type PromptNoticeHandler = (tone: PromptNoticeTone, text: string) => void

export function promptErrorMessage(error: unknown, fallback: string): string {
  return error instanceof PromptLibraryError ? error.message : fallback
}

export function parseTagInput(value: string): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of value.split(/[,，\n]/u)) {
    const tag = part.trim()
    if (tag.length === 0 || seen.has(tag)) continue
    seen.add(tag)
    result.push(tag)
  }
  return result
}

export function formatParameters(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? '{}'
}
