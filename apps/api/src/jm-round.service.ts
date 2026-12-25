import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { JmAccess, type JmProjectRoute } from './jm-access.js'
import { buildEditScriptExport } from './jm/edit-script.export.js'
import {
  parseSaveDraftBody,
  readDraft as readDraftOp,
  saveDraft as saveDraftOp,
} from './jm/editor-draft.ops.js'
import { parseJm } from './jm/values.js'
import { parseRestartBody, parseRoundReadGrantBody, parseSaveAsTemplateBody } from './jm/restart-policy.js'
import { issueRoundReadGrant, readRoundList, readRoundRecord } from './jm/restart-reads.js'
import { restartTaskOp } from './jm/restart.ops.js'
import { roundHistoryView } from './jm/round-views.js'
import { saveTaskAsTemplateOp } from './jm/template.ops.js'
import { taskView } from './jm/views.js'

@Injectable()
export class JmRoundService {
  constructor(@Inject(JmAccess) private readonly access: JmAccess) {}

  async readDraft(route: JmProjectRoute, taskId: string): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'read_jm_draft', false, async (context, deps) => {
      const draft = await readDraftOp(deps, context, taskId)
      return { status: 200, body: { status: 'ok', draft } }
    })
  }

  async saveDraft(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'save_jm_draft'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseSaveDraftBody(body))
      const draft = await saveDraftOp(deps, context, taskId, input)
      this.access.audit(action, context, {
        taskId,
        roundKey: draft.round_key,
        checkpoint: draft.checkpoint,
        editedAt: draft.edited_at,
      })
      return { status: 200, body: { status: 'ok', draft } }
    })
  }

  async restart(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'restart_jm_task'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseRestartBody(body))
      const outcome = await restartTaskOp(deps, context, taskId, input)
      this.access.audit(action, context, {
        taskId: outcome.task.id,
        requestKey: input.requestKey,
        unchanged: outcome.unchanged,
        roundNumber: outcome.task.roundNumber,
        version: outcome.task.version,
      })
      return {
        status: 200,
        body: {
          status: 'ok',
          unchanged: outcome.unchanged,
          task: taskView(outcome.task, outcome.media),
          rounds: outcome.rounds.map(roundHistoryView),
        },
      }
    })
  }

  async listRounds(route: JmProjectRoute, taskId: string): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'list_jm_task_rounds', false, async (context, deps) => {
      const outcome = await readRoundList(deps, context, taskId)
      return {
        status: 200,
        body: {
          status: 'ok',
          task_id: outcome.taskId,
          round_number: outcome.roundNumber,
          round_key: outcome.roundKey,
          rounds: outcome.rounds,
        },
      }
    })
  }

  async readRoundRecord(route: JmProjectRoute, taskId: string, roundKey: string): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'read_jm_round_record', false, async (context, deps) => {
      const outcome = await readRoundRecord(deps, context, taskId, roundKey)
      return {
        status: 200,
        body: {
          status: 'ok',
          schema_version: outcome.schemaVersion,
          file_name: outcome.fileName,
          record: outcome.record,
        },
      }
    })
  }

  async issueRoundReadGrant(
    route: JmProjectRoute,
    taskId: string,
    roundKey: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'issue_jm_round_read_grant'
    return this.access.withProjectScope(route, action, false, async (context, deps) => {
      const input = parseJm(parseRoundReadGrantBody(body))
      const grant = await issueRoundReadGrant(deps, context, taskId, roundKey, input)
      this.access.audit(action, context, {
        taskId,
        roundKey,
        kind: input.kind,
        segmentIndex: input.segmentIndex,
        purpose: input.purpose,
      })
      return { status: 200, body: { status: 'ok', grant } }
    })
  }

  async saveAsTemplate(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'save_jm_task_as_template'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseSaveAsTemplateBody(body))
      const outcome = await saveTaskAsTemplateOp(deps, context, taskId, input)
      this.access.audit(action, context, { taskId, libraryId: outcome.library.id })
      return { status: 200, body: { status: 'ok', ...outcome } }
    })
  }

  async exportEditScript(route: JmProjectRoute, taskId: string): Promise<AccessResult> {
    const action = 'export_jm_edit_script'
    return this.access.withProjectScope(route, action, false, async (context, deps) => {
      const outcome = await buildEditScriptExport(deps, context, taskId)
      this.access.audit(action, context, { taskId, taskVersion: outcome.export.task_version })
      return {
        status: 200,
        body: {
          status: 'ok',
          schema_version: outcome.schemaVersion,
          file_name: outcome.fileName,
          export: outcome.export,
        },
      }
    })
  }
}
