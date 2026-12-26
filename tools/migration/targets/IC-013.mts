import { runAdapter } from '../adapter.mts'
import { selectFrameAt, type MediaTiming } from '../../../apps/web/app/ic-013/hypit-lab/frame-selection.ts'
import { compileRun, checkBuildGate } from '../../../apps/web/app/ic-013/hypit-lab/svrun-preview.ts'
import { importAllowedLink, importOwnUpload, type FetchLike } from '../../../apps/api/src/hypit/source.ts'

type Source =
  | { upload: string; content: string }
  | { url: string; response?: { body: string; status: number; headers: Record<string, string> } }
type Input = (MediaTiming & { at: number }) | Source | Parameters<typeof compileRun>[0]

async function importSource(input: Source) {
  let requests = 0
  const fetchImpl: FetchLike = async () => {
    requests++
    if (!('response' in input) || !input.response) throw new Error('未提供离线响应')
    const { body, status, headers } = input.response
    return new Response(body, { status, headers })
  }
  const policy = { allowedLinkOrigins: ['https://allowed.invalid'], fetchImpl }
  const result =
    'url' in input
      ? await importAllowedLink(input.url, policy)
      : importOwnUpload(
          { fileName: input.upload, bytes: Buffer.from(input.content), mimeType: 'video/mp4' },
          policy,
        )
  if (!result.ok) return { error: result.diagnostic.code, requests }
  const { kind, origin, bytes, sha256 } = result.source
  return { kind, origin, bytes, sha256, requests }
}

await runAdapter(async (input: Input) => {
  if ('url' in input || 'upload' in input) return importSource(input)
  if ('at' in input) {
    const frame = selectFrameAt(input, input.at)
    return frame.ok ? { hypit: frame.hypit, canvas: frame.canvas } : { error: frame.diagnostic.code }
  }
  const result = compileRun(input)
  if (!result.ok) throw new Error(result.diagnostic.message)
  const { project, plan } = result
  const gate = checkBuildGate(project, plan.targets)
  return {
    targets: plan.targets,
    local: plan.localRequestCount,
    provider: plan.providerRequestCount,
    frames: project.timeline.frameCount,
    tracks: project.tracks.length,
    gate: gate.ok ? { ok: gate.ok } : { error: gate.diagnostic.code, outputs: gate.outputCount },
  }
})
