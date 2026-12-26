import assert from 'node:assert/strict'
import { signActorToken, FULL_SERVICE_SCOPE } from '../../../../tools/dev/integration/identity-token.mts'
import type { LocalStack } from './qa-cy-local-stack.mts'

export function speechReader(stack: LocalStack, namespace: string, actorId: string) {
  const { manifest, runtimeSecrets, tlsProxyBase } = stack
  const { tenantId, primary, environment } = manifest.identity
  const context = {
    clientId: primary.clientId,
    tenantId,
    environment,
    actorId,
    namespace,
    traceId: 'qa-speech-read',
  }
  return async (path: string, status: number, body?: Record<string, unknown>) => {
    const storage = path.startsWith('/v1/storage/')
    const { token } = signActorToken({
      manifest,
      runtimeSecrets,
      actor: 'primary',
      ownerNamespace: namespace,
      actorId,
      scope: FULL_SERVICE_SCOPE + ' speech.read',
    })
    const response = await fetch(tlsProxyBase + path, {
      headers: {
        Authorization: 'Bearer ' + token,
        'x-tenant-id': tenantId,
        'x-namespace': namespace,
        'x-actor-id': actorId,
        'x-trace-id': context.traceId,
        'content-type': 'application/json',
      },
      ...(body && {
        method: 'POST',
        body: JSON.stringify(storage ? body : { ...body, contractVersion: '0.5.0', context }),
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    })
    const data = (await response.json()) as Record<string, unknown>
    assert.equal(response.status, status, String(data.code))
    return data
  }
}
