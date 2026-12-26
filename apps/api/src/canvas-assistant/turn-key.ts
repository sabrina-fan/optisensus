import { createHash } from 'node:crypto'
import type { AssistantScope } from './types.js'
export type TurnMode = 'initial' | 'recover' | 'lookup-only'

export function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}
export function turnId(scope: AssistantScope, canvasId: string, key: string) {
  return 'aud_' + digest([scope, canvasId, key])
}
