import type { AdapterContext } from './adapter-types.ts'
import { ownerNamespaceFor } from './types.ts'
import type { JmMediaRole } from '../jm/types.ts'
import { deterministicId, sha256 } from './util.ts'

export function jmTaskId(sourceTaskId: string): string {
  return deterministicId('jmt', sha256(`jm-task:${sourceTaskId}`), 24)
}

function jmProjectId(sourceTaskId: string): string {
  return deterministicId('prj', sha256(`jm-project:${sourceTaskId}`), 24)
}

export function jmLibraryId(sourceLibraryId: string): string {
  return deterministicId('jml', sha256(`jm-library:${sourceLibraryId}`), 24)
}

export function jmDraftId(taskId: string, checkpoint: string, digest: string): string {
  return deterministicId('jmd', sha256(`${taskId}:${checkpoint}:${digest}`), 24)
}

export function jmScope(context: AdapterContext) {
  return {
    workspaceId: context.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(context.scope, 'jm'),
    workbench: 'jm' as const,
  }
}

export function jmTaskScope(context: AdapterContext, sourceTaskId: string) {
  return { ...jmScope(context), projectId: jmProjectId(sourceTaskId) }
}

const mediaTypes = new Map([
  ['mp4', 'video/mp4'],
  ['mov', 'video/quicktime'],
  ['webm', 'video/webm'],
  ['wav', 'audio/wav'],
  ['mp3', 'audio/mpeg'],
  ['m4a', 'audio/mp4'],
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'],
  ['pdf', 'application/pdf'],
])
export function mediaTypeForExtension(extension: string): string {
  return mediaTypes.get(extension) ?? 'application/octet-stream'
}

export function roleOf(value: string): JmMediaRole | null {
  return value === 'person' || value === 'voice' ? value : null
}
