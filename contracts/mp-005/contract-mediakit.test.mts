import { expect, test } from 'vitest'
import { fixture, versions } from './contract-fixture.mts'

for (const version of versions) {
  const { compileBody, compileNamed, doc, invocationExample, prefix, requests } = fixture(version)
  const submission = doc.paths[prefix + '/invocations']!.post!.requestBody!.content['application/json']
  const submit = compileBody(submission.schema)
  const stream = compileBody(
    doc.paths[prefix + '/invocations/stream']!.post!.requestBody!.content['application/json'].schema,
  )
  const base = submission.examples.submit!.value
  const expectedModel = { modelId: 'synthetic', configVersion: 1 }

  test(`MP-005 ${version} 普通与 SSE 入口隔离，两个入口自 0.7.0 起支持锁定模型`, () => {
    for (const contractVersion of requests) {
      const ordinary = { ...base, contractVersion }
      const streaming = { ...ordinary, input: { stream: true, prompt: 'synthetic' } }
      expect(submit(ordinary)).toBe(true)
      expect(stream(streaming)).toBe(true)
      expect(submit({ ...ordinary, expectedPriceVersion: 'quote-v1' })).toBe(true)
      expect(stream({ ...streaming, expectedPriceVersion: 'quote-v1' })).toBe(true)
      expect(stream({ ...streaming, expectedPriceVersion: ' quote-v1' })).toBe(false)
      expect(stream(ordinary)).toBe(false)
      expect(submit(streaming)).toBe(false)
      expect(submit({ ...ordinary, expectedModel })).toBe(contractVersion !== '0.6.0')
      expect(stream({ ...streaming, expectedModel })).toBe(contractVersion !== '0.6.0')
      expect(submit({ ...submission.examples.submitDepth!.value, contractVersion })).toBe(true)
    }
  })

  const sample = { assetVersionId: 'av_1', digest: 'a'.repeat(64), mediaType: 'video/mp4' }
  const depth = {
    kind: 'video-depth',
    sample,
    width: 2560,
    height: 1440,
    durationMs: 3000,
    frameCount: 90,
    fpsNumerator: 30,
    fpsDenominator: 1,
  }
  const vad = { kind: 'detect-voice-activity', sample: { ...sample, mediaType: 'audio/wav' } }
  const split = { kind: 'separate-voice', sample, scene: 'Narrate', outputFormat: 'wav' }
  function request(purpose: string, mediaTool: unknown) {
    return { ...base, contractVersion: '0.8.0', purpose, parameters: {}, input: { mediaTool } }
  }

  for (const [purpose, tool] of [
    ['vision.depth', depth],
    ['speech.vad', vad],
    ['audio.separation', split],
  ] as const) {
    test(`MP-005 ${version} ${purpose} 仅允许当前普通入口、匹配的工具和授权版本`, () => {
      const body = request(purpose, tool)
      expect(submit(body)).toBe(true)
      expect(submit({ ...body, expectedModel })).toBe(true)
      expect(stream({ ...body, input: { mediaTool: tool, stream: true } })).toBe(false)
      for (const change of [
        { contractVersion: '0.6.0' },
        { contractVersion: '0.7.0' },
        { purpose: 'text.chat' },
        { parameters: { model: 'x' } },
        { input: { mediaTool: tool, stream: false } },
        { input: { mediaTool: tool, depth: {} } },
        { input: { mediaTool: { ...tool, url: 'https://example.invalid' } } },
        { input: { mediaTool: { ...tool, sample: { ...sample, digest: 'A'.repeat(64) } } } },
      ])
        expect(submit({ ...body, ...change })).toBe(false)
    })
  }

  test(`MP-005 ${version} 拒绝错配用途、零帧、超限视频、错误音轨类型与场景`, () => {
    expect(submit(request('vision.depth', { ...depth, width: 1440, height: 2560 }))).toBe(true)
    for (const fields of [
      { frameCount: 0 },
      { frameCount: 18001 },
      { width: 2561 },
      { height: 1441 },
      { durationMs: 600001 },
      { fpsNumerator: 29 },
      { fpsDenominator: 1001 },
      { sample: vad.sample },
    ]) {
      expect(submit(request('vision.depth', { ...depth, ...fields }))).toBe(false)
    }
    expect(submit(request('vision.depth', vad))).toBe(false)
    expect(submit(request('speech.vad', split))).toBe(false)
    expect(submit(request('speech.vad', { ...vad, sample: { ...sample, mediaType: 'image/png' } }))).toBe(
      false,
    )
    expect(submit(request('audio.separation', { ...split, scene: 'audio' }))).toBe(false)
    expect(submit(request('audio.separation', { ...split, outputFormat: 'mp3' }))).toBe(false)
  })

  const invocation = compileNamed('InvocationView')
  function receipt(purpose: string, output: unknown) {
    return {
      ...invocationExample.invocation,
      provider: 'volcengine-mediakit',
      purpose,
      parameters: {},
      output,
    }
  }
  const artifact = {
    platformVersionId: 'av_result',
    digest: 'b'.repeat(64),
    mediaType: 'video/mp4',
    byteSize: 4096,
  }
  const video = {
    kind: 'video-depth',
    sample,
    durationMs: 3000,
    artifact,
    codec: 'hevc',
    representation: 'relative-grayscale',
  }
  const detected = {
    ...vad,
    durationMs: 3000,
    precisionMs: 10,
    segments: [
      { startMs: 250, endMs: 1120 },
      { startMs: 1050, endMs: 2880 },
    ],
  }

  test(`MP-005 ${version} MediaKit 仅成功回执携带匹配用途的受控产物，旧深度请求不受影响`, () => {
    const result = receipt('vision.depth', video)
    expect(invocation(result)).toBe(true)
    expect(invocation({ ...result, status: 'running', output: null })).toBe(true)
    for (const change of [
      { provider: 'http' },
      { purpose: 'speech.vad' },
      { parameters: { url: 'x' } },
      { status: 'failed' },
      { stream: { complete: true, chunkCount: 1 } },
      { output: null },
      { output: { text: 'depth' } },
      { output: { ...video, codec: 'h264' } },
      { output: { ...video, representation: 'absolute' } },
      { output: { ...video, artifact: { ...artifact, url: 'https://example.invalid' } } },
      { output: { ...video, artifact: { ...artifact, byteSize: 0 } } },
    ])
      expect(invocation({ ...result, ...change })).toBe(false)
  })

  test(`MP-005 ${version} 端点允许空数组和有序重叠，拒绝非 10 ms 精度和超限段数`, () => {
    const valid = (output: unknown) => invocation(receipt('speech.vad', output))
    expect(valid(detected)).toBe(true)
    expect(valid({ ...detected, segments: [] })).toBe(true)
    for (const change of [
      { precisionMs: 1 },
      { durationMs: 0 },
      { segments: [{ startMs: 1, endMs: 50 }] },
      { segments: [{ startMs: 0, endMs: 0 }] },
      { segments: Array(5001).fill(detected.segments[0]) },
      { segments: [{ startMs: 0, endMs: 10, url: 'x' }] },
    ])
      expect(valid({ ...detected, ...change })).toBe(false)
  })

  function track(role: string) {
    return { role, artifact: { ...artifact, platformVersionId: 'av_' + role, mediaType: 'audio/wav' } }
  }

  test(`MP-005 ${version} 分离回执依场景校验必需角色、数量及 WAV 类型`, () => {
    for (const scene of ['Audio', 'Music', 'Drama', 'Narrate', 'Game']) {
      const pair = ['background', 'voice'].map(track)
      const trio = ['sfx', 'voice', 'music'].map(track)
      const two = scene === 'Audio' || scene === 'Music'
      const valid = (tracks: unknown[]) =>
        invocation(receipt('audio.separation', { kind: split.kind, sample, scene, durationMs: 3000, tracks }))
      expect(valid(two ? pair : trio)).toBe(true)
      expect(valid(two ? trio : pair)).toBe(false)
      expect(
        valid(two ? [track('voice'), track('voice')] : [track('voice'), track('music'), track('music')]),
      ).toBe(false)
      expect(valid([{ role: 'voice', artifact }, track('background')])).toBe(false)
    }
  })

  test(`MP-005 ${version} SSE 完成事件不得携带 MediaKit 回执，旧版本不能作为响应`, () => {
    const completed = compileNamed('StreamCompletedEvent')
    const result = receipt('speech.vad', detected)
    const response = { ...invocationExample, invocation: result }
    const lookup = compileNamed('InvocationResponse')
    expect(lookup(response)).toBe(true)
    expect(completed({ ...response, replayed: false })).toBe(false)
    for (const contractVersion of ['0.7.0', '0.6.0'])
      expect(lookup({ ...response, contractVersion })).toBe(false)
  })

  test(`MP-005 ${version} 中台接收 30 fps 单帧与 600 秒视频，业务工作帧上限不限制独立供应商`, () => {
    for (const [frameCount, durationMs] of [
      [1, 33],
      [5400, 180000],
      [18000, 600000],
    ]) {
      expect(submit(request('vision.depth', { ...depth, frameCount, durationMs }))).toBe(true)
      expect(invocation(receipt('vision.depth', { ...video, durationMs }))).toBe(true)
    }
    expect(submit(request('vision.depth', { ...depth, frameCount: 1, durationMs: 32 }))).toBe(false)
    expect(invocation(receipt('vision.depth', { ...video, durationMs: 32 }))).toBe(false)
  })
}
