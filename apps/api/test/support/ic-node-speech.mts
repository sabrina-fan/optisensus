import assert from 'node:assert/strict'
export async function speechLookup(base: string) {
  const { createServer, request } = await import('node:http')
  const { once } = await import('node:events')
  const synth = '/v1/speech/syntheses'
  let accepted = ''
  const calls: string[] = []
  const server = createServer((req, res) => {
    const path = req.url ?? '/'
    if (path.startsWith(synth)) calls.push(req.method + ' ' + path)
    if (path === synth + '/lookup') {
      req.resume()
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(accepted)
      return
    }
    const upstream = request(base + path, { method: req.method, headers: req.headers }, (reply) => {
      res.writeHead(reply.statusCode ?? 502, reply.headers)
      if (path === synth && reply.statusCode === 202)
        reply.on('data', (chunk: Buffer) => {
          accepted += chunk.toString()
        })
      reply.pipe(res)
    })
    upstream.on('error', () => res.destroy())
    req.pipe(upstream)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  return { calls, server, url: 'http://127.0.0.1:' + addr.port }
}

export async function voiceScene(origin: string) {
  const { startModelHarness } = await import('./mp-005-harness.mts')
  const { startAssetsPlatformStub } = await import('./assets-platform-stub.mts')
  const { startPlatformGateway } = await import('./platform-gateway.mts')
  const { identityConfig, publicKey } = await import('./identity-http-fixtures.mts')
  const { makeWav, speechAudioFixture, seedPlatformVersion } = await import('./popost-fixtures.mts')
  const { closeResources } = await import('./startup-cleanup.mts')
  const steps: Array<() => Promise<void>> = []
  const close = () => closeResources(steps)
  try {
    const h = await startModelHarness()
    steps.unshift(() => h.close())
    const proxy = await speechLookup(h.simulator.url)
    steps.unshift(() => proxy.server[Symbol.asyncDispose]())
    let host = ''
    const assets = await startAssetsPlatformStub({
      ...identityConfig,
      environment: 'test',
      publicKey,
      readGrantHost: () => host,
    })
    steps.unshift(() => assets.close())
    const gateway = await startPlatformGateway({
      routes: ['/v1/models', '/v1/speech'].map((prefix) => ({ prefix, target: proxy.url })),
      fallback: assets.url,
    })
    steps.unshift(() => gateway.close())
    host = new URL(gateway.url).host
    h.setEnv({ TC_PLATFORM_BASE_URL: gateway.url, OPTISENSUS_PUBLIC_WEB_URL: origin })
    await h.restart()
    const sc = await h.newScenario('ic')
    const project = await h.createProject(sc, '合成音频')
    const versionId = 'av_node_voice_002'
    const bytes = makeWav({ seconds: 2.5, frequency: 440 })
    seedPlatformVersion(assets, sc.group.namespace, {
      versionId,
      bytes,
      contentType: 'audio/wav',
      fileName: 'voice.wav',
    })
    h.simulator.setSynthesisAudio(speechAudioFixture(versionId, bytes))
    const { createEmptyCanvasDocument } = await import('../../src/canvas/document.ts')
    return { h, sc, project, document: createEmptyCanvasDocument(), versionId, calls: proxy.calls, close }
  } catch (e) {
    await close()
    throw e
  }
}
