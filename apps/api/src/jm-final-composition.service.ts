import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { JmAccess, type JmProjectRoute } from './jm-access.js'
import { parseComposeBody, parseFinalReadGrantBody } from './jm/composition-policy.js'
import {
  composeFinalVideo as composeFinalVideoOp,
  issueFinalCompositionReadGrant as issueFinalCompositionReadGrantOp,
  readFinalCompositions,
} from './jm/final-composition.ops.js'
import { parseJm } from './jm/policy.js'

@Injectable()
export class JmFinalCompositionService {
  constructor(@Inject(JmAccess) private readonly access: JmAccess) {}

  async listFinalCompositions(route: JmProjectRoute, taskId: string): Promise<AccessResult> {
    const action = 'read_jm_final_compositions'
    return this.access.withProjectScope(route, action, false, async (context, deps) => {
      const state = await readFinalCompositions(deps, context, taskId)
      return { status: 200, body: { status: 'ok', ...state } }
    })
  }

  async composeFinalVideo(route: JmProjectRoute, taskId: string, body: unknown): Promise<AccessResult> {
    const action = 'compose_jm_final_video'
    return this.access.withProjectScope(route, action, true, async (context, deps) => {
      const input = parseJm(parseComposeBody(body))
      const result = await composeFinalVideoOp(deps, context, taskId, input)
      this.access.audit(action, context, {
        taskId,
        compositionId: result.composition.compositionId,
        versionNumber: result.composition.versionNumber,
        assetId: result.composition.asset.assetId,
        archiveId: result.composition.archive.archiveId,
        sourceVersions: result.composition.sourceSegments.map(
          (source) => `${source.index}:${source.versionNumber}`,
        ),
        licenseProvider: result.composition.license.provider,
        watermarkErase: result.composition.license.watermarkErase,
      })
      return {
        status: 201,
        body: {
          status: 'ok',
          composition: result.composition,
          state: { status: 'ok', ...result.state },
        },
      }
    })
  }

  async issueFinalCompositionReadGrant(
    route: JmProjectRoute,
    taskId: string,
    compositionId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const action = 'issue_jm_final_composition_read_grant'
    return this.access.withProjectScope(route, action, false, async (context, deps) => {
      const input = parseJm(parseFinalReadGrantBody(body))
      const grant = await issueFinalCompositionReadGrantOp(deps, context, taskId, compositionId, input)
      this.access.audit(action, context, {
        taskId,
        compositionId,
        purpose: input.purpose,
        versionId: grant.versionId,
      })
      return { status: 200, body: { status: 'ok', grant } }
    })
  }
}
