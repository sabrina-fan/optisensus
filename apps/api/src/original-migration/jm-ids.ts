import type { JmMediaRole } from '../jm/types.ts'
import { deterministicId, sha256 } from './util.ts'

export function jmTaskId(sourceTaskId: string): string {
  return deterministicId('jmt', sha256(`jm-task:${sourceTaskId}`), 24)
}

export function jmProjectId(sourceTaskId: string): string {
  return deterministicId('prj', sha256(`jm-project:${sourceTaskId}`), 24)
}

export function jmLibraryId(sourceLibraryId: string): string {
  return deterministicId('jml', sha256(`jm-library:${sourceLibraryId}`), 24)
}

export function jmDraftId(taskId: string, checkpoint: string, digest: string): string {
  return deterministicId('jmd', sha256(`${taskId}:${checkpoint}:${digest}`), 24)
}

export function mediaTypeForExtension(extension: string): string {
  switch (extension) {
    case 'mp4':
      return 'video/mp4'
    case 'mov':
      return 'video/quicktime'
    case 'webm':
      return 'video/webm'
    case 'wav':
      return 'audio/wav'
    case 'mp3':
      return 'audio/mpeg'
    case 'm4a':
      return 'audio/mp4'
    case 'png':
      return 'image/png'
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'webp':
      return 'image/webp'
    case 'pdf':
      return 'application/pdf'
    default:
      return 'application/octet-stream'
  }
}

export function roleOf(value: string): JmMediaRole | null {
  return value === 'person' || value === 'voice' ? value : null
}
