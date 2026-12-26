import { audioBufferToMonoWav, decodeAudioUrl, sha256Hex } from './browser-media.ts'
import { FIXTURES } from './document.ts'
import { connectLabNodes, type DeleteResult, type DeriveInput, type DeriveResult } from './document-ops.ts'
import type { LabDocument, LabNode } from './model.ts'

export type PortOption = { value: string; label: string }

function portOptions(document: LabDocument, direction: 'input' | 'output'): PortOption[] {
  const options: PortOption[] = []
  for (const node of document.nodes) {
    for (const port of node.ports) {
      if (port.direction !== direction) continue
      options.push({
        value: `${node.id}:${port.id}`,
        label: `${node.title}（${node.id}:${port.id} ${port.mediaType}）`,
      })
    }
  }
  return options
}

function parsePortValue(value: string): { nodeId: string; portId?: string } {
  const separator = value.lastIndexOf(':')
  if (separator < 0) return { nodeId: value }
  return { nodeId: value.slice(0, separator), portId: value.slice(separator + 1) }
}

export function connectionInput(fromValue: string, toValue: string) {
  const from = parsePortValue(fromValue)
  const to = parsePortValue(toValue)
  return {
    fromNodeId: from.nodeId,
    toNodeId: to.nodeId,
    ...(from.portId === undefined ? {} : { fromPortId: from.portId }),
    ...(to.portId === undefined ? {} : { toPortId: to.portId }),
  }
}

export function graphPorts(document: LabDocument, from: string, to: string) {
  const sourceOptions = portOptions(document, 'output')
  const targetOptions = portOptions(document, 'input')
  const options = { sourceOptions, targetOptions }
  const source = sourceOptions.find((option) => option.value === from)
  const target = targetOptions.find((option) => option.value === to)
  if (source && target) return { ...options, fromValue: from, toValue: to }
  const starts = source ? [source] : sourceOptions
  const ends = target ? [target] : targetOptions
  return { ...options, ...firstAvailablePair(document, starts, ends) }
}

function firstAvailablePair(document: LabDocument, starts: PortOption[], ends: PortOption[]) {
  for (const start of starts) {
    for (const end of ends) {
      if (connectLabNodes(document, connectionInput(start.value, end.value)).ok) {
        return { fromValue: start.value, toValue: end.value }
      }
    }
  }
  return { fromValue: starts[0]?.value ?? '', toValue: ends[0]?.value ?? '' }
}

function uniqueNodeId(document: LabDocument, base: string): string {
  let serial = 1
  while (document.nodes.some((node) => node.id === `${base}-${serial}`)) serial += 1
  return `${base}-${serial}`
}

function uniqueMediaKey(document: LabDocument, base: string): string {
  let serial = 1
  while (document.media.some((entry) => entry.storageKey === `${base}-${serial}`)) serial += 1
  return `${base}-${serial}`
}

export function metadataSummary(node: LabNode): string {
  const storageKey = node.metadata.storageKey
  const reference = node.metadata.assetReference as { referenceId?: unknown } | undefined
  const parts: string[] = []
  if (typeof storageKey === 'string') parts.push(`media:${storageKey}`)
  if (typeof node.metadata.sourceStorageKey === 'string') {
    parts.push(`来源:${node.metadata.sourceStorageKey}`)
  }
  if (typeof reference?.referenceId === 'string') parts.push(`ref:${reference.referenceId}`)
  if (node.metadata.derivedKind === 'audio-extract') parts.push('已分离音轨')
  if (node.metadata.derivedKind === 'video-trim') parts.push('模拟裁剪')
  if (node.metadata.derivedKind === 'audio-trim') parts.push('PCM 裁剪')
  return parts.join(' · ')
}

export function deleteMessage(result: DeleteResult): string {
  const parts = [`已删除节点：${result.deletedNodeIds.join('、') || '无'}`]
  parts.push(`删除连线：${result.deletedEdgeIds.join('、') || '无'}`)
  parts.push(`移除未引用媒体：${result.deletedMediaKeys.join('、') || '无'}`)
  parts.push(`仍被引用的原片：${result.protectedMediaKeys.join('、') || '无'}`)
  parts.push(`保留素材引用：${result.protectedAssetReferences.join('、') || '无'}`)
  if (result.releasedAssetReferences.length > 0) {
    parts.push(`释放素材引用：${result.releasedAssetReferences.join('、')}`)
  }
  return parts.join('\n')
}

export type SplitOutcome = { ok: boolean; text: string }

export async function extractVideoAudio(
  source: LabNode,
  document: LabDocument,
  onDerive: (input: DeriveInput) => DeriveResult,
): Promise<SplitOutcome> {
  try {
    const audio = await decodeAudioUrl(FIXTURES.video)
    const wav = audioBufferToMonoWav(audio)
    const sha256 = await sha256Hex(wav)
    const nodeId = uniqueNodeId(document, 'audio-extract')
    const serial = nodeId.slice('audio-extract-'.length)
    const mediaKey = uniqueMediaKey(document, 'audio:extract')
    const result = onDerive({
      sourceNodeId: source.id,
      nodeId,
      edgeId: `edge-${nodeId}`,
      title: 'cfr30-sample 音频.wav',
      type: 'audio',
      media: {
        storageKey: mediaKey,
        path: `derived/cfr30-sample-audio-${serial}.wav`,
        mimeType: 'audio/wav',
        bytes: wav.byteLength,
        sha256,
      },
      metadata: {
        derivedKind: 'audio-extract',
        durationMs: Math.round(audio.duration * 1000),
        sampleRate: audio.sampleRate,
        channels: 1,
        sourceBytes: 41193,
      },
    })
    if (!result.ok) return { ok: false, text: `分离失败：${result.reason}` }
    return {
      ok: true,
      text: `已分离音轨：${nodeId} · ${audio.sampleRate} Hz · ${wav.byteLength} 字节 · sha256 ${sha256.slice(0, 12)}…；原视频节点保留`,
    }
  } catch (error) {
    return { ok: false, text: `分离失败：${error instanceof Error ? error.message : String(error)}` }
  }
}
