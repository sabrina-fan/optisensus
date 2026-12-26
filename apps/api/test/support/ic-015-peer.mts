import type { TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { startOnFreePort } from '../../../../tools/dev/services-harness.mts'
import { createApiClient } from './identity-http-client.mts'
import { startLocalTlsGrantProxy } from './local-tls-grant-proxy.mts'
import type { RemakePlanHarness } from './remake-plan-http-harness.mts'
import { taskApiEnv } from './tasks-env.mts'

export async function startRemakePeer(t: TestContext, h: RemakePlanHarness, submitUrl?: string) {
  const proxy = await startLocalTlsGrantProxy((path) => {
    if (submitUrl !== undefined && path === '/v1/models/invocations') return submitUrl
    if (path.startsWith('/v1/speech/analyses') || path.startsWith('/v1/usage/usage_spa_'))
      return h.modelSimulator.analysisUrl
    if (path.startsWith('/v1/usage/') || path.startsWith('/v1/models/') || path.startsWith('/v1/speech/'))
      return h.modelSimulator.url
    if (/^\/v[23]\//u.test(path)) return h.simulator.url
    return h.platform.url
  }, h.platform.url)
  t.after(() => proxy.close())
  const config = {
    runtimeEnv: h.space.runtimeEnv,
    simulatorUrl: proxy.proxyUrl,
    extraEnv: {
      NODE_ENV: 'test',
      NODE_EXTRA_CA_CERTS: proxy.caCertPath,
      OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
    },
  }
  const api = await startOnFreePort({
    cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
    args: ['apps/api/dist/main.js'],
    label: 'IC-015 peer',
    env: (port) => ({ ...process.env, ...taskApiEnv(config, port) }),
    health: (port) => `http://127.0.0.1:${port}/health`,
  })
  t.after(() => api.running.stop())
  return createApiClient('http://127.0.0.1:' + api.port)
}
