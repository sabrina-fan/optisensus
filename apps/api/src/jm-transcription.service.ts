import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { JmAccess, type JmProjectRoute } from './jm-access.js'
import { parseEmptyBody, parseJm, parseReadGrantBody } from './jm/policy.js'
import {
  completeBenchmarkUpload as completeBenchmarkUploadOp,
  createBenchmarkUpload as createBenchmarkUploadOp,
  issueBenchmarkReadGrant as issueBenchmarkReadGrantOp,
  readBenchmark as readBenchmarkOp,
  renewBenchmarkUpload as renewBenchmarkUploadOp,
} from './jm/transcription-upload.ops.js'
import {
  parseBenchmarkCompleteBody,
  parseBenchmarkUploadBody,
  parseTranscribeBody,
} from './jm/transcription-policy.js'
import {
  previewPunctuation as previewPunctuationOp,
  readTranscription as readTranscriptionOp,
  startTranscription as startTranscriptionOp,
} from './jm/transcription.ops.js'

@Injectable()
export class JmTranscriptionService {
  constructor(@Inject(JmAccess) private readonly access: JmAccess) {}

  async createBenchmarkUpload(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'create_jm_benchmark_upload'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseBenchmarkUploadBody(body))
      const upload = await createBenchmarkUploadOp(deps, context, taskId, input)
      this.access.audit(action, context, { taskId, uploadId: upload.uploadId })
      return { status: 201, body: { status: 'ok', upload } }
    })
  }

  async renewBenchmarkUpload(
    route: JmProjectRoute,
    taskId: string,
    uploadId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'renew_jm_benchmark_upload'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      parseJm(parseEmptyBody(body))
      const upload = await renewBenchmarkUploadOp(deps, context, taskId, uploadId)
      this.access.audit(action, context, { taskId, uploadId })
      return { status: 200, body: { status: 'ok', upload } }
    })
  }

  async completeBenchmarkUpload(
    route: JmProjectRoute,
    taskId: string,
    uploadId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'complete_jm_benchmark_upload'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const sha256 = parseJm(parseBenchmarkCompleteBody(body))
      const outcome = await completeBenchmarkUploadOp(deps, context, taskId, uploadId, sha256)
      this.access.audit(action, context, {
        taskId,
        uploadId,
        created: outcome.created,
        byteSize: outcome.benchmark.byteSize,
      })
      return {
        status: outcome.created ? 201 : 200,
        body: { status: 'ok', benchmark: outcome.benchmark },
      }
    })
  }

  async getBenchmark(route: JmProjectRoute, taskId: string): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'read_jm_benchmark', false, async (context, deps) => {
      const benchmark = await readBenchmarkOp(deps, context, taskId)
      return { status: 200, body: { status: 'ok', benchmark } }
    })
  }

  async issueBenchmarkReadGrant(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'issue_jm_benchmark_read_grant'
    return this.access.withProjectScope(route, action, false, async (context, deps) => {
      const purpose = parseJm(parseReadGrantBody(body))
      const grant = await issueBenchmarkReadGrantOp(deps, context, taskId, purpose)
      this.access.audit(action, context, { taskId, purpose })
      return { status: 200, body: { status: 'ok', grant } }
    })
  }

  async transcribe(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'start_jm_transcription'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseTranscribeBody(body))
      const transcription = await startTranscriptionOp(deps, context, taskId, input)
      this.access.audit(action, context, {
        taskId,
        transcriptionId: transcription.transcriptionId,
        modelProfileKey: input.modelProfileKey,
        transcribeModel: input.transcribeModel,
      })
      return { status: 202, body: { status: 'ok', transcription } }
    })
  }

  async getTranscription(route: JmProjectRoute, taskId: string): Promise<AccessResult> {
    return this.access.withProjectScope(route, 'read_jm_transcription', false, async (context, deps) => {
      const state = await readTranscriptionOp(deps, context, taskId, () =>
        this.access.withProjectScope(route, 'start_jm_transcription', true, async () => undefined),
      )
      return { status: 200, body: { status: 'ok', ...state } }
    })
  }

  async previewPunctuation(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'preview_jm_punctuation'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const result = await previewPunctuationOp(deps, context, taskId, body)
      this.access.audit(action, context, { taskId, changed: result.changed })
      return { status: 200, body: { status: 'ok', ...result } }
    })
  }
}
