import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { JmAccess, type JmProjectRoute } from './jm-access.js'
import { promptsEnvelopeBody } from './jm/narration-plan-fields.js'
import { parseVersionBody } from './jm/planning-policy.js'
import { parseJm, parseReadGrantBody } from './jm/policy.js'
import {
  parseFirstSegmentCompleteBody,
  parseFirstSegmentUploadBody,
  parseSavePromptsBody,
} from './jm/prompt-policy.js'
import { readTaskPrompts, saveTaskPrompts } from './jm/prompts.ops.js'
import {
  completeFirstSegmentUpload,
  createFirstSegmentUpload,
  extractTailFrame,
  issueTailFrameReadGrant,
} from './jm/tail-frame.ops.js'
import { taskView } from './jm/views.js'

@Injectable()
export class JmPromptService {
  constructor(@Inject(JmAccess) private readonly access: JmAccess) {}

  async getPrompts(route: JmProjectRoute, taskId: string): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'read_jm_prompts', false, async (context, deps) => {
      const payload = await readTaskPrompts(deps, context, taskId)
      return { status: 200, body: promptsEnvelopeBody(payload, taskView) }
    })
  }

  async savePrompts(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'save_jm_prompts'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseSavePromptsBody(body))
      const payload = await saveTaskPrompts(deps, context, taskId, input)
      this.access.audit(action, context, {
        taskId: payload.task.id,
        version: payload.task.version,
        shootingMode: payload.shooting_mode,
      })
      return { status: 200, body: promptsEnvelopeBody(payload, taskView) }
    })
  }

  async createFirstSegmentUpload(
    route: JmProjectRoute,
    taskId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'create_jm_first_segment_upload'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseFirstSegmentUploadBody(body))
      const upload = await createFirstSegmentUpload(deps, context, taskId, input)
      this.access.audit(action, context, { taskId, uploadId: upload.uploadId })
      return { status: 201, body: { status: 'ok', upload } }
    })
  }

  async completeFirstSegmentUpload(
    route: JmProjectRoute,
    taskId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'complete_jm_first_segment_upload'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseFirstSegmentCompleteBody(body))
      const outcome = await completeFirstSegmentUpload(deps, context, taskId, input)
      this.access.audit(action, context, {
        taskId,
        version: outcome.task.version,
        cacheInvalidated: outcome.cacheInvalidated,
      })
      return {
        status: 200,
        body: {
          status: 'ok',
          task: taskView(outcome.task, outcome.media),
          tail_frame: outcome.tail_frame,
          cache_invalidated: outcome.cacheInvalidated,
        },
      }
    })
  }

  async extractTailFrame(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'extract_jm_tail_frame'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseVersionBody(body))
      const outcome = await extractTailFrame(deps, context, taskId, input.expectedVersion)
      this.access.audit(action, context, {
        taskId,
        version: outcome.task.version,
        cacheHit: outcome.cacheHit,
      })
      return {
        status: 200,
        body: {
          status: 'ok',
          task: taskView(outcome.task, outcome.media),
          tail_frame: outcome.tail_frame,
          cache_hit: outcome.cacheHit,
        },
      }
    })
  }

  async issueTailFrameReadGrant(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'issue_jm_tail_frame_read_grant'
    return this.access.withProjectScope(route, action, false, async (context, deps) => {
      const purpose = parseJm(parseReadGrantBody(body))
      const grant = await issueTailFrameReadGrant(deps, context, taskId, purpose)
      this.access.audit(action, context, { taskId, purpose })
      return { status: 200, body: { status: 'ok', grant } }
    })
  }
}
