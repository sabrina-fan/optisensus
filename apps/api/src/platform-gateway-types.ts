import type { ModelCost, ModelQuote } from './model-cost.js'
import type { ModelGatewayCaller } from './model-gateway.client.js'
import type { ModelCapabilitiesQuery, ModelInvocationInput } from './mp-005-contract.js'
import type { ModelCapabilityView, ModelInvocationSubmitResult, ModelInvocationView } from './mp-005-views.js'
import type { SpeechAnalysisView } from './mp-006-analysis-views.js'
import type {
  SpeechAnalysisSubmitInput,
  SpeechSubmitInput,
  SpeechSynthesisRequest,
} from './mp-006-contract.js'
import type { SpeechSynthesisView } from './mp-006-synthesis-views.js'
import type { SpeechTranscriptionView } from './mp-006-views.js'
import type {
  SpeechGatewayCaller,
  SpeechLookupInput,
  SpeechAnalysisLookupInput,
} from './speech-gateway.client.js'
import type { UnifiedUsageDetail } from './unified-usage.js'

export type PlatformGatewayScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
  readonly projectId?: string
}

export type ModelGatewayApi = {
  listCapabilities(
    caller: ModelGatewayCaller,
    query: ModelCapabilitiesQuery,
    traceId: string,
  ): Promise<ModelCapabilityView[]>
  submitInvocation(
    caller: ModelGatewayCaller,
    input: ModelInvocationInput,
    traceId: string,
    beforeResubmit?: () => Promise<void>,
  ): Promise<ModelInvocationSubmitResult>
  lookupInvocation(caller: ModelGatewayCaller, key: string, traceId: string): Promise<ModelInvocationView>
  getInvocation(caller: ModelGatewayCaller, id: string, traceId: string): Promise<ModelInvocationView>
  cancelInvocation(caller: ModelGatewayCaller, id: string, traceId: string): Promise<ModelInvocationView>
  quoteCost?(caller: ModelGatewayCaller, input: ModelInvocationInput, traceId: string): Promise<ModelQuote>
  getUsageCost?(caller: ModelGatewayCaller, usageId: string, traceId: string): Promise<ModelCost>
  getUsageDetail(caller: ModelGatewayCaller, usageId: string, traceId: string): Promise<UnifiedUsageDetail>
}

export type SpeechGatewayApi = {
  lookupTranscription(
    caller: SpeechGatewayCaller,
    input: SpeechLookupInput,
    traceId: string,
  ): Promise<SpeechTranscriptionView>
  submitTranscription(
    caller: SpeechGatewayCaller,
    input: SpeechSubmitInput,
    traceId: string,
    recovery?: 'retry-original',
  ): Promise<SpeechTranscriptionView>
  getTranscription(
    caller: SpeechGatewayCaller,
    id: string,
    traceId: string,
    expected?: SpeechLookupInput,
  ): Promise<SpeechTranscriptionView>
  cancelTranscription(
    caller: SpeechGatewayCaller,
    id: string,
    traceId: string,
  ): Promise<SpeechTranscriptionView>
  lookupAnalysis(
    caller: SpeechGatewayCaller,
    input: SpeechAnalysisLookupInput,
    traceId: string,
  ): Promise<SpeechAnalysisView>
  submitAnalysis(
    caller: SpeechGatewayCaller,
    input: SpeechAnalysisSubmitInput,
    traceId: string,
  ): Promise<SpeechAnalysisView>
  getAnalysis(
    caller: SpeechGatewayCaller,
    id: string,
    traceId: string,
    expected?: SpeechAnalysisLookupInput,
  ): Promise<SpeechAnalysisView>
  cancelAnalysis(caller: SpeechGatewayCaller, id: string, traceId: string): Promise<SpeechAnalysisView>
  lookupSynthesis(
    caller: SpeechGatewayCaller,
    input: SpeechSynthesisRequest,
    traceId: string,
  ): Promise<SpeechSynthesisView>
  submitSynthesis(
    caller: SpeechGatewayCaller,
    input: SpeechSynthesisRequest,
    traceId: string,
  ): Promise<SpeechSynthesisView>
  getSynthesis(
    caller: SpeechGatewayCaller,
    id: string,
    traceId: string,
    expected?: SpeechSynthesisRequest,
  ): Promise<SpeechSynthesisView>
}

export function speechTerminal(status: string): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled'
}
