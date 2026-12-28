import type { ModelCapabilityView } from '../mp-005-views.ts'
import { MP006_UNPINNED_VERSION } from '../mp-006-contract.ts'
import { policyFingerprintOf } from '../policy-fingerprint.ts'
import { JM_PACE_ANALYSIS, JM_PACE_MODEL_PARAMETERS, JM_PACE_NORMALIZATION } from './pace-calibration.ts'
import { JmError } from './errors.ts'
import { normalizeModelParameters } from './model-params.ts'
import type { JmJsonObject, JmTaskMediaRecord } from './types.ts'

const languageFields = ['language_hints', 'language', 'languageHints']

// 旧 HTTP 分析通道使用数组。MP-005 的 speech-analysis 档案只能声明标量。
export function paceParameters(capability: ModelCapabilityView): JmJsonObject {
  const field = languageFields.find((name) => Object.hasOwn(capability.parameters, name))
  if (capability.provider === 'http' && Object.keys(capability.parameters).length === 0)
    return JM_PACE_MODEL_PARAMETERS
  return field ? { [field]: 'zh' } : {}
}

export function validatePaceParameters(capability: ModelCapabilityView, parameters: JmJsonObject) {
  if (parameters === JM_PACE_MODEL_PARAMETERS) return
  const result = normalizeModelParameters(capability.parameters, parameters)
  if (!result.ok) throw new JmError('JM_MODEL_PARAMETERS_INVALID', result.message, 'invalid_jm_input')
}

export const paceLookupParameters: JmJsonObject[] = [
  JM_PACE_MODEL_PARAMETERS,
  ...languageFields.map((field) => ({ [field]: 'zh' })),
  {},
]

export type PacePolicyScope = {
  readonly userId: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
  readonly projectId: string
}

export function pacePolicyFingerprint(input: {
  readonly scope: PacePolicyScope
  readonly voice: JmTaskMediaRecord
  readonly capability: ModelCapabilityView
}): string {
  const { capability, voice } = input
  return policyFingerprintOf({
    schema: { cache: 'jm-pace-analysis-v2', contract: MP006_UNPINNED_VERSION },
    scope: input.scope,
    media: {
      kind: 'audio',
      role: 'voice',
      versionId: voice.platformVersionId,
      sha256: voice.sha256,
      byteSize: voice.byteSize,
      contentType: voice.contentType,
    },
    model: {
      purpose: capability.purpose,
      profileKey: capability.profileKey,
      provider: capability.provider,
      modelId: capability.modelId,
      configVersion: capability.configVersion,
      parametersSchema: capability.parameters,
      requestParameters: paceParameters(capability),
    },
    timeGranularity: {
      unit: 'millisecond',
      contract: MP006_UNPINNED_VERSION,
      analysis: 'speech-rate',
      silenceMinDurationMs: JM_PACE_ANALYSIS.silence.minDurationMs,
    },
    authorizationBoundary: {
      action: 'jm.pace.calibrate',
      state: capability.authorization.state,
      authorized: capability.authorization.authorized,
      expiresAt: capability.authorization.expiresAt,
    },
    recipe: {
      id: 'jm-pace-analysis-v1',
      normalization: JM_PACE_NORMALIZATION,
      analysis: JM_PACE_ANALYSIS,
    },
  })
}
