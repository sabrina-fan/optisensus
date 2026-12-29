import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { AssistantGrant } from './assistant-types.ts'

export type AssistantRunProps = {
  workspaceId: string
  canvas: CanvasProject | null
  grants: readonly AssistantGrant[]
  canWrite: boolean
  onMutated: () => void
  refresh: () => void
  embedded?: boolean | undefined
}
