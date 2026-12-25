import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { JmAccess, type JmProjectRoute } from './jm-access.js'
import { parseEmptyBody, parseJm } from './jm/policy.js'
import {
  parseSegmentCompleteBody,
  parseSegmentConfirmBody,
  parseSegmentIndex,
  parseSegmentReadGrantBody,
  parseSegmentRestoreBody,
  parseSegmentUploadBody,
} from './jm/segment-policy.js'
import {
  confirmSegment as confirmSegmentOp,
  gateSegmentReviews as gateSegmentReviewsOp,
  issueSegmentReadGrant as issueSegmentReadGrantOp,
  readSegmentReviews as readSegmentReviewsOp,
  restoreSegmentVersion as restoreSegmentVersionOp,
  startSegmentReview as startSegmentReviewOp,
} from './jm/segment-review.ops.js'
import {
  completeSegmentUpload as completeSegmentUploadOp,
  createSegmentUpload as createSegmentUploadOp,
  renewSegmentUpload as renewSegmentUploadOp,
} from './jm/segment-upload.ops.js'
import { parseReviewOptions } from './jm/speech-review.js'

@Injectable()
export class JmSegmentReviewService {
  constructor(@Inject(JmAccess) private readonly access: JmAccess) {}

  async createSegmentUpload(
    route: JmProjectRoute,
    taskId: string,
    indexRaw: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'create_jm_segment_upload'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const segmentIndex = parseSegmentIndex(indexRaw)
      const input = parseJm(parseSegmentUploadBody(body))
      const upload = await createSegmentUploadOp(deps, context, taskId, segmentIndex, input)
      this.access.audit(action, context, { taskId, segmentIndex, uploadId: upload.uploadId })
      return { status: 201, body: { status: 'ok', upload } }
    })
  }

  async renewSegmentUpload(
    route: JmProjectRoute,
    taskId: string,
    indexRaw: string,
    uploadId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'renew_jm_segment_upload'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      parseJm(parseEmptyBody(body))
      const segmentIndex = parseSegmentIndex(indexRaw)
      const upload = await renewSegmentUploadOp(deps, context, taskId, segmentIndex, uploadId)
      this.access.audit(action, context, { taskId, segmentIndex, uploadId })
      return { status: 200, body: { status: 'ok', upload } }
    })
  }

  async completeSegmentUpload(
    route: JmProjectRoute,
    taskId: string,
    indexRaw: string,
    uploadId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'complete_jm_segment_upload'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const segmentIndex = parseSegmentIndex(indexRaw)
      const sha256 = parseJm(parseSegmentCompleteBody(body))
      const outcome = await completeSegmentUploadOp(deps, context, taskId, segmentIndex, {
        uploadId,
        sha256,
      })
      this.access.audit(action, context, {
        taskId,
        segmentIndex,
        uploadId,
        created: outcome.created,
        activeVersionId: outcome.state.segments[segmentIndex]?.activeVersionId ?? null,
      })
      return {
        status: outcome.created ? 201 : 200,
        body: { status: 'ok', created: outcome.created, ...outcome.state },
      }
    })
  }

  async readSegmentReviews(route: JmProjectRoute, taskId: string): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'read_jm_segment_reviews', false, async (context, deps) => {
      const state = await readSegmentReviewsOp(deps, context, taskId)
      return { status: 200, body: { status: 'ok', ...state } }
    })
  }

  async gateSegmentReviews(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'gate_jm_segment_reviews', false, async (context, deps) => {
      parseJm(parseEmptyBody(body))
      const result = await gateSegmentReviewsOp(deps, context, taskId)
      return { status: 200, body: { status: 'ok', ...result } }
    })
  }

  async startSegmentReview(
    route: JmProjectRoute,
    taskId: string,
    indexRaw: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'review_jm_segment'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const segmentIndex = parseSegmentIndex(indexRaw)
      const input = parseJm(parseReviewOptions(body))
      const outcome = await startSegmentReviewOp(deps, context, taskId, segmentIndex, input)
      this.access.audit(action, context, {
        taskId,
        segmentIndex,
        modelProfileKey: input.modelProfileKey,
        analysisProfileKey: input.analysisProfileKey,
        reviewId: outcome.review?.reviewId ?? null,
        reviewStatus: outcome.review?.status ?? null,
      })
      return { status: 200, body: { status: 'ok', review: outcome.review, ...outcome.state } }
    })
  }

  async confirmSegment(
    route: JmProjectRoute,
    taskId: string,
    indexRaw: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'confirm_jm_segment'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const segmentIndex = parseSegmentIndex(indexRaw)
      parseJm(parseSegmentConfirmBody(body))
      const state = await confirmSegmentOp(deps, context, taskId, segmentIndex)
      this.access.audit(action, context, {
        taskId,
        segmentIndex,
        versionId: state.segments[segmentIndex]?.activeVersionId ?? null,
      })
      return { status: 200, body: { status: 'ok', ...state } }
    })
  }

  async restoreSegmentVersion(
    route: JmProjectRoute,
    taskId: string,
    indexRaw: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'restore_jm_segment_version'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const segmentIndex = parseSegmentIndex(indexRaw)
      const versionId = parseJm(parseSegmentRestoreBody(body))
      const state = await restoreSegmentVersionOp(deps, context, taskId, segmentIndex, versionId)
      this.access.audit(action, context, { taskId, segmentIndex, versionId })
      return { status: 200, body: { status: 'ok', ...state } }
    })
  }

  async issueSegmentReadGrant(
    route: JmProjectRoute,
    taskId: string,
    indexRaw: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'issue_jm_segment_read_grant'
    return this.access.withProjectScope(route, action, false, async (context, deps) => {
      const segmentIndex = parseSegmentIndex(indexRaw)
      const input = parseJm(parseSegmentReadGrantBody(body))
      const grant = await issueSegmentReadGrantOp(deps, context, taskId, segmentIndex, input)
      this.access.audit(action, context, {
        taskId,
        segmentIndex,
        purpose: input.purpose,
        versionId: input.versionId,
      })
      return { status: 200, body: { status: 'ok', grant } }
    })
  }
}
