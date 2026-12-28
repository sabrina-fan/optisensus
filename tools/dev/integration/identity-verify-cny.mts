import { isDeepStrictEqual } from 'node:util'
import {
  PRIMARY_ACTOR,
  expectProblem,
  expectStatus,
  tokenFor,
  traceHeaders,
  usageDetail,
} from './identity-verify-http.mts'
import { type IsolationContext, secretsOf } from './identity-verify-context.mts'
import { bearer, requestJson } from './platform-http.mts'
import { IntegrationError, isRecord } from './safety.mts'
import { signWorkerToken } from './worker-identity.mts'

const unit = 'provider_fee_micros'
const amount = { currency: 'CNY', amount: '3.256800' }
const oldMeter = { unit, source: 'measured', quantity: 3256800 }

async function submitFee(ctx: IsolationContext, legacy: boolean) {
  const { input, namespaces, a1 } = ctx
  const key = input.workerPrivateKeys.primary
  const token = signWorkerToken(input, 'primary', key, PRIMARY_ACTOR, namespaces.primary)
  const path = '/v2/executions/' + a1 + '/usage-receipts' + (legacy ? '' : '-cny')
  const response = await requestJson(input.platformBaseUrl + path, {
    method: 'POST',
    headers: bearer(token),
    bodyJson: {
      provider: 'synthetic',
      providerRequestId: a1,
      receiptKey: 'cny-' + input.runId,
      sequence: 1,
      outcome: 'succeeded',
      meters: [legacy ? oldMeter : { unit, source: 'measured', quantityCny: amount }],
    },
  })
  expectStatus('人民币用量回执', response.status, 200, response.json)
  if (!isRecord(response.json) || response.json.duplicate !== legacy)
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '同单新旧回执重复计量')
}

async function queryFee(ctx: IsolationContext, actorId: string) {
  const { input, namespaces, usageA1 } = ctx
  return requestJson(input.platformBaseUrl + '/v1/usage/' + usageA1 + '/cny', {
    headers: {
      ...bearer(tokenFor(input, 'primary', namespaces.primary, { actorId })),
      ...traceHeaders(namespaces.primary, actorId, input.manifest.identity.tenantId),
    },
  })
}

export async function verifyCnyReplay(ctx: IsolationContext) {
  const { input, namespaces, usageA1 } = ctx
  await submitFee(ctx, false)
  await submitFee(ctx, true)
  const denied = await queryFee(ctx, 'other-synthetic-actor')
  expectProblem('同一应用跨员工读取人民币费用', denied, 404, 'NOT_FOUND', secretsOf(ctx))
  const current = await queryFee(ctx, PRIMARY_ACTOR)
  expectStatus('本人读取人民币费用', current.status, 200, current.json)
  const expected = {
    usageId: usageA1,
    subjectKind: 'media_execution',
    subjectId: ctx.a1,
    state: 'released',
    measuredCny: amount,
    estimatedCny: null,
    unknownCount: 0,
  }
  if (!isDeepStrictEqual(current.json, expected))
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '迟到人民币回执金额或释放状态不符')
  const old = await usageDetail(input, 'primary', namespaces.primary, usageA1)
  expectStatus('旧客户端读取原单位', old.status, 200, old.json)
  const receipts = isRecord(old.json) ? old.json.receipts : null
  if (
    !Array.isArray(receipts) ||
    receipts.length !== 1 ||
    !isRecord(receipts[0]) ||
    !isDeepStrictEqual(receipts[0].meters, [oldMeter])
  )
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '旧客户端未收到唯一原单位回执')
  return { ...expected, duplicateReplay: true, otherActorStatus: denied.status }
}
