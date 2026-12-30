import { startLocalTlsGrantProxy } from '../../../api/test/support/local-tls-grant-proxy.mts'
import { startMp003Simulator } from '../../../api/test/support/mp-003-simulator.mts'
import { startWebServices } from './identity-web-services.mts'
import { startWebPlatformCombined } from './web-platform-combined.mts'

export async function startRemakeServices() {
  const cleanup = new AsyncDisposableStack()
  try {
    const platform = await startWebPlatformCombined()
    cleanup.defer(() => platform.close())
    const simulator = await startMp003Simulator({
      allowLoopbackHttpGrants: true,
      frameOutputMode: 'write-grant',
    })
    cleanup.defer(() => simulator.close())
    const proxy = await startLocalTlsGrantProxy(
      (path) => (path.startsWith('/v2/') || path.startsWith('/v3/') ? simulator.url : platform.url),
      platform.assets.url,
    )
    cleanup.defer(() => proxy.close())
    const services = await startWebServices({
      apiEnv: {
        NODE_ENV: 'test',
        OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
        TC_PLATFORM_BASE_URL: proxy.proxyUrl,
        NODE_EXTRA_CA_CERTS: proxy.caCertPath,
      },
    })
    cleanup.defer(() => services.close())
    return {
      apiBase: services.apiBase,
      webBase: services.webBase,
      simulator,
      modelSimulator: platform.modelSimulator,
      assets: platform.assets,
      proxyUrl: proxy.proxyUrl,
      tlsUrl: proxy.tlsUrl,
      close: () => cleanup.disposeAsync(),
    }
  } catch (error) {
    await cleanup.disposeAsync()
    throw error
  }
}
