import {
  FULL_SERVICE_SCOPE,
  PRIMARY_ACTOR,
  asRecordOrThrow,
  cancelExecution,
  eventAttemptStarts,
  executionEvents,
  expectProblem,
  expectStatus,
  getExecution,
  jobStatusOf,
  submitFrame,
  tokenFor,
  traceHeaders,
  usageRecord,
  type IdentityTarget,
} from './identity-verify-http.mts'
import { IntegrationError } from './safety.mts'

export type ForgeryContext = {
  primaryNamespace: string
  secondNamespace: string
  primaryExecutionId: string
  primaryUsageId: string
}

function protectedValues(ctx: ForgeryContext): string[] {
  return [ctx.primaryExecutionId, ctx.primaryUsageId, ctx.primaryNamespace, ctx.secondNamespace]
}

function assertUnauthenticated(label: string, response: Awaited<ReturnType<typeof getExecution>>): void {
  expectProblem(label, response, 401, 'UNAUTHENTICATED')
}

function assertForbidden(
  label: string,
  response: Awaited<ReturnType<typeof getExecution>>,
  ctx: ForgeryContext,
): void {
  expectProblem(label, response, 403, 'FORBIDDEN', protectedValues(ctx))
}

async function assertBadTokens(input: IdentityTarget, ctx: ForgeryContext): Promise<number> {
  const namespace = ctx.primaryNamespace
  const executionId = ctx.primaryExecutionId
  const cases = [
    { label: '缺少 actorId', token: tokenFor(input, 'primary', namespace, { omitActorId: true }) },
    {
      label: '错误私钥签名',
      token: tokenFor(input, 'primary', namespace, {
        signingKeyPem: input.runtimeSecrets.secondPrivateKeyPem,
      }),
    },
    {
      label: '错误 clientId',
      token: tokenFor(input, 'primary', namespace, { clientId: 'forged-client-id' }),
    },
    {
      label: '错误 tenantId',
      token: tokenFor(input, 'primary', namespace, { tenantId: 'forged-tenant-id' }),
    },
    {
      label: '错误 environment',
      token: tokenFor(input, 'primary', namespace, { environment: 'forged-environment' }),
    },
    { label: '错误 issuer', token: tokenFor(input, 'primary', namespace, { issuer: 'forged-issuer' }) },
    {
      label: '错误 audience',
      token: tokenFor(input, 'primary', namespace, { audience: 'forged-audience' }),
    },
    {
      label: '超范围 model.admin',
      token: tokenFor(input, 'primary', namespace, { scope: `${FULL_SERVICE_SCOPE} model.admin` }),
    },
    {
      label: '过期令牌',
      token: tokenFor(input, 'primary', namespace, {
        now: new Date(Date.now() - 10_000),
        ttlSeconds: 1,
      }),
    },
  ]
  for (const item of cases) {
    const response = await getExecution(input, 'primary', namespace, executionId, { token: item.token })
    if (item.label === '缺少 actorId') {
      assertForbidden(item.label, response, ctx)
    } else {
      assertUnauthenticated(item.label, response)
    }
  }
  const pinned = await getExecution(input, 'second', namespace, executionId, {
    token: tokenFor(input, 'second', namespace),
  })
  assertUnauthenticated('第二应用越界命名空间', pinned)
  return cases.length + 1
}

async function assertProbeOnlyScope(input: IdentityTarget, ctx: ForgeryContext): Promise<number> {
  const namespace = ctx.primaryNamespace
  const executionId = ctx.primaryExecutionId
  const probeToken = () => tokenFor(input, 'primary', namespace, { scope: 'platform.probe' })
  const read = await getExecution(input, 'primary', namespace, executionId, { token: probeToken() })
  assertForbidden('仅探针作用域读取执行', read, ctx)
  const cancel = await cancelExecution(input, 'primary', namespace, executionId, { token: probeToken() })
  assertForbidden('仅探针作用域取消执行', cancel, ctx)
  const submit = await submitFrame(input, {
    actor: 'primary',
    namespace,
    idempotencyKey: `forged-probe-${input.runId}`,
    token: probeToken(),
  })
  expectProblem('仅探针作用域提交执行', submit, 403, 'FORBIDDEN', protectedValues(ctx))
  return 3
}

async function assertWrongNamespace(input: IdentityTarget, ctx: ForgeryContext): Promise<number> {
  const wrongNamespace = `ns_${input.runId}_forged`
  const token = tokenFor(input, 'primary', wrongNamespace)
  const headers = traceHeaders(wrongNamespace, PRIMARY_ACTOR, input.manifest.identity.tenantId)
  const response = await getExecution(input, 'primary', ctx.primaryNamespace, ctx.primaryExecutionId, {
    token,
    headers,
  })
  assertForbidden('错误命名空间读取执行', response, ctx)
  return 1
}

async function assertHeaderMismatch(input: IdentityTarget, ctx: ForgeryContext): Promise<number> {
  const namespace = ctx.primaryNamespace
  const tenantId = input.manifest.identity.tenantId
  const cases = [
    { label: '租户头不一致', headers: traceHeaders(namespace, PRIMARY_ACTOR, 'forged-tenant-id') },
    { label: '命名空间头不一致', headers: traceHeaders('ns_forged_header', PRIMARY_ACTOR, tenantId) },
    { label: '操作者头不一致', headers: traceHeaders(namespace, 'forged-actor-id', tenantId) },
  ]
  for (const item of cases) {
    const response = await getExecution(input, 'primary', namespace, ctx.primaryExecutionId, {
      token: tokenFor(input, 'primary', namespace),
      headers: item.headers,
    })
    assertForbidden(item.label, response, ctx)
  }
  return cases.length
}

async function assertForgedSubmit(input: IdentityTarget): Promise<number> {
  const token = tokenFor(input, 'primary', `ns_${input.runId}_forged`, { clientId: 'forged-client-id' })
  const response = await submitFrame(input, {
    actor: 'primary',
    namespace: `ns_${input.runId}_forged`,
    idempotencyKey: `forged-client-${input.runId}`,
    token,
  })
  assertUnauthenticated('错误 clientId 提交执行', response)
  return 1
}

export async function verifyForgedIdentity(input: IdentityTarget, ctx: ForgeryContext) {
  const before = await getExecution(input, 'primary', ctx.primaryNamespace, ctx.primaryExecutionId)
  expectStatus('伪造请求前读取主执行', before.status, 200, before.json)
  const statusBefore = jobStatusOf(before, '伪造请求前读取主执行')
  const eventsBefore = await executionEvents(input, 'primary', ctx.primaryNamespace, ctx.primaryExecutionId)
  const attemptsBefore = eventAttemptStarts(eventsBefore, '伪造请求前事件')
  const rejectedCount =
    (await assertBadTokens(input, ctx)) +
    (await assertProbeOnlyScope(input, ctx)) +
    (await assertWrongNamespace(input, ctx)) +
    (await assertHeaderMismatch(input, ctx)) +
    (await assertForgedSubmit(input))
  const after = await getExecution(input, 'primary', ctx.primaryNamespace, ctx.primaryExecutionId)
  expectStatus('伪造请求后读取主执行', after.status, 200, after.json)
  const statusAfter = jobStatusOf(after, '伪造请求后读取主执行')
  const eventsAfter = await executionEvents(input, 'primary', ctx.primaryNamespace, ctx.primaryExecutionId)
  const attemptsAfter = eventAttemptStarts(eventsAfter, '伪造请求后事件')
  if (statusAfter !== statusBefore || attemptsAfter !== attemptsBefore) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '伪造身份请求改变了主应用执行状态')
  }
  const usage = await usageRecord(input, 'primary', ctx.primaryNamespace, ctx.primaryUsageId)
  expectStatus('伪造请求后读取主应用用量', usage.status, 200, usage.json)
  const usageRecordView = asRecordOrThrow(usage.json, '伪造请求后读取主应用用量')
  if (usageRecordView.executionId !== ctx.primaryExecutionId) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '主应用用量记录归属不符')
  }
  return {
    rejectedCount,
    statusBefore,
    statusAfter,
    attemptsBefore,
    attemptsAfter,
    ownUsageReadable: usage.status,
  }
}
