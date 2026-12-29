'use client'

import { getStudioUpload } from '../../../../../../lib/frame-studio-api.ts'
import { readPendingUpload, writePendingUpload } from '../../../../../../lib/frame-studio-job.ts'
import { errorText } from './frame-studio-workspace-model.ts'
import type { StudioNoticeState, StudioSourceState } from './frame-studio-workspace-state.ts'

type RestoreDeps = {
  readonly base: string
  readonly workspaceId: string
  readonly projectId: string
  readonly source: Pick<StudioSourceState, 'setUploadFlow' | 'setPendingUpload'>
  readonly notice: Pick<StudioNoticeState, 'setNoticeSafe'>
}

export async function restorePendingUpload(
  deps: RestoreDeps,
  isMounted: () => boolean,
  isCurrent: () => boolean,
): Promise<void> {
  const record = readPendingUpload(window.localStorage, deps.workspaceId, deps.projectId)
  if (!record) return
  const result = await getStudioUpload(deps.base, record.uploadId)
  if (!isMounted() || !isCurrent()) return
  if (!result.ok) {
    writePendingUpload(window.localStorage, deps.workspaceId, deps.projectId, null)
    deps.source.setUploadFlow({
      upload: {
        uploadId: record.uploadId,
        status: 'failed',
        fileName: record.fileName,
        contentType: record.contentType,
        byteSize: record.byteSize,
        partSizeBytes: 0,
        partCount: 0,
        uploadedParts: [],
        expiresAt: '',
      },
      record,
      status: 'failed',
      message: errorText(result.error),
    })
    return
  }
  const upload = result.data.upload
  if (upload.status === 'pending') {
    deps.source.setPendingUpload({ upload, record, status: 'partial', message: '已加载待续传会话' })
    deps.source.setUploadFlow({
      upload,
      record,
      status: 'partial',
      message: `可续传同一上传 ${upload.uploadId}`,
    })
    deps.notice.setNoticeSafe(`发现未完成上传 ${upload.uploadId}：重选同一文件后可续签续传`)
  } else {
    deps.source.setPendingUpload(null)
  }
}
