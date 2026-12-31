import { identity, writable } from '../../app/workbench/ic-start/prompt-start.ts'
export { pending, start, deliver } from '../../app/workbench/ic-start/prompt-start.ts'
export { readDialog } from '../../lib/ic/assistant/assistant-api.ts'

export async function openPromptStart(workspaceId: string, signal: AbortSignal) {
  const origin = await identity(workspaceId, signal)
  return (await writable(origin, signal)) ? origin : undefined
}
