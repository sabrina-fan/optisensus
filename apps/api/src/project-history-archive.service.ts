import { Inject, Injectable } from '@nestjs/common'
import type { EditApprovalFlowRecord, RenderArtifact } from './edit-approval/types.js'
import type { ProjectHistoryRecord, ProjectHistoryScope } from './project-history/types.js'
import { ProjectHistoryDatabaseService } from './project-history-database.service.js'

@Injectable()
export class ProjectHistoryArchiveService {
  constructor(
    @Inject(ProjectHistoryDatabaseService)
    private readonly database: ProjectHistoryDatabaseService,
  ) {}

  async archiveFinal(input: {
    scope: ProjectHistoryScope
    record: EditApprovalFlowRecord
    artifact: RenderArtifact
    archivedAt: string
  }): Promise<{ record: ProjectHistoryRecord; created: boolean }> {
    const { scope, record, artifact, archivedAt } = input
    const state = record.state
    const store = await this.database.store()
    const category = state.screenshotMode === 'layouts' ? '排版成片' : '参考成片'
    const styleName = state.binding.proposalTitle.trim() || state.title
    return store.archiveHistory({
      scope,
      ...(artifact.subtitleSrt ? { subtitleSrt: artifact.subtitleSrt } : {}),
      title: state.title,
      styleName,
      category,
      fileName: artifact.fileName,
      sourceEditId: record.id,
      sourceFlowVersion: record.version,
      sourceApprovalId: artifact.approvalId,
      renderId: artifact.renderId,
      outputVersionId: artifact.outputVersionId,
      outputSha256: artifact.outputSha256,
      outputBytes: artifact.outputBytes,
      width: artifact.width,
      height: artifact.height,
      fps: artifact.fps,
      frames: artifact.frames,
      durationSeconds: artifact.durationSeconds,
      createdByUserId: artifact.approvedByUserId ?? artifact.actorUserId,
      createdAt: archivedAt,
    })
  }
}
