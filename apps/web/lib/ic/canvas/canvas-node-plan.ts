import type { CanvasDocument, CanvasNode } from '../../canvas-archive-types.ts'

import { asRecord } from '../../identity-client.ts'
import type { VideoGenerationReference } from '../../video-generation-types.ts'

import { composerDraft, nodeDraft } from './node-prompt.ts'

export { nodeDraft }

type Graph = Pick<CanvasDocument, 'nodes' | 'edges'>
export function field(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function upstream(doc: Graph, target: string) {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]))
  const config = doc.edges.find((e) => e.fromNodeId === target && byId.get(e.toNodeId)?.type === 'config')
  function incoming(id: string) {
    return doc.edges
      .filter((e) => e.toNodeId === id && e.fromNodeId !== target)
      .sort((a, b) => (a.referenceOrder ?? Infinity) - (b.referenceOrder ?? Infinity))
      .flatMap((e) => {
        const n = byId.get(e.fromNodeId)
        if (!n) throw new Error('输入连线已断开')
        if (n.type === 'text') return field(n.metadata.content) || field(n.metadata.prompt) ? [n] : []
        return ['image', 'audio', 'video', 'panorama'].includes(n.type) ? [n] : []
      })
  }
  const siblings = config ? incoming(config.toNodeId) : []
  return siblings.length ? siblings : incoming(target)
}

function original(n: CanvasNode) {
  return field(n.metadata.content) || field(n.metadata.prompt)
}

function image(n: CanvasNode) {
  return n.type === 'image' || n.type === 'panorama'
}

function reference(n: CanvasNode, role: VideoGenerationReference['role']): VideoGenerationReference {
  const asset = asRecord(n.metadata.assetReference)
  const assetId = field(asset?.assetId)
  const versionId = field(asset?.versionId)
  if (!assetId || !versionId) throw new Error(n.title + ' 缺少授权素材版本')
  return { role, assetId, versionId }
}

function frames(inputs: CanvasNode[], meta: CanvasNode['metadata']) {
  const result = new Map<string, VideoGenerationReference>()
  for (const key of ['firstFrameNodeId', 'lastFrameNodeId']) {
    const id = field(meta[key])
    if (!id) continue
    const n = inputs.find((item) => item.id === id && image(item))
    if (!n || result.has(id)) throw new Error('首尾帧已断开或重复')
    result.set(id, reference(n, key === 'firstFrameNodeId' ? 'first_frame' : 'last_frame'))
  }
  return result
}

function compose(
  inputs: CanvasNode[],
  source: string,
  ordered: boolean,
  allImages: boolean,
  frameMap: ReturnType<typeof frames>,
) {
  const selected = mentionsInOrder(inputs, source, ordered)
  const labels = new Map<string, string>()
  const blocks: string[] = []
  const pictures = allImages ? inputs.filter(image) : []
  const references = pictures.map((n) => reference(n, 'reference'))
  pictures.forEach((n, i) => labels.set(n.id, '图片' + (i + 1)))
  const counts = { image: 0, video: 0, audio: 0 }
  for (const n of selected) {
    if (labels.has(n.id)) continue
    const frame = frameMap.get(n.id)
    if (frame && ordered) {
      labels.set(n.id, frame.role === 'first_frame' ? '首帧' : '尾帧')
      continue
    }
    if (n.type !== 'text') {
      const type = mediaKind(n)
      const title = { image: '图片', video: '视频', audio: '音频' }[type]
      labels.set(n.id, title + ++counts[type])
      if (!frame) references.push(resource(n))
      continue
    }
    const label = '【文本' + (blocks.length + 1) + '】'
    labels.set(n.id, label)
    blocks.push(label + '\n' + original(n))
  }
  const prompt = [
    source.replace(/@\[node:([^\]]+)\]/gu, (_, id: string) => labels.get(id) ?? '').trim(),
    ...blocks,
  ]
    .join('\n\n')
    .trim()
  return { prompt, references }
}
function resource(n: CanvasNode) {
  return reference(n, image(n) ? 'reference' : n.type === 'audio' ? 'audio_reference' : 'video_reference')
}

export function nodeInputs(doc: Graph, id: string, draft?: string) {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node) throw new Error('请选择生成节点')
  const meta = node.metadata
  const config = node.type === 'config'
  const kind = nodeKind(node)
  const source = draft ?? nodeDraft(node)
  const inputs = upstream(doc, id)
  const frameMap = frames(inputs, kind === 'video' ? meta : {})
  const ordered = doc.edges.some((e) => e.toNodeId === id && e.referenceOrder !== undefined)
  const composer = config && Boolean(field(composerDraft(node)).trim() || source.includes('@[node:'))
  if (!composer && source.includes('@[node:')) throw new Error('请在配置节点使用引用')
  const result = composer
    ? compose(inputs, source, ordered, kind === 'image', frameMap)
    : plain(node, inputs, source, frameMap)
  return { kind, prompt: result.prompt, inputs, references: [...frameMap.values(), ...result.references] }
}

export function planNode(doc: Graph, id: string, draft?: string) {
  const result = nodeInputs(doc, id, draft)
  if (!result.prompt) throw new Error('请填写提示词或连接文本')
  return result
}

function mentionsInOrder(inputs: CanvasNode[], source: string, ordered: boolean) {
  const mentions = Array.from(new Set(Array.from(source.matchAll(/@\[node:([^\]]+)\]/gu), (m) => m[1])))
  const selected = inputs.filter((n) => mentions.includes(n.id))
  if (selected.length !== mentions.length) throw new Error('引用已断开或内容为空，请重新连线')
  if (!ordered) selected.sort((a, b) => mentions.indexOf(a.id) - mentions.indexOf(b.id))
  return selected
}

function plain(node: CanvasNode, inputs: CanvasNode[], source: string, frameMap: ReturnType<typeof frames>) {
  const content = node.type === 'text' ? field(node.metadata.content).trim() : ''
  const instruction = content
    ? `请根据要求修改以下文本。\n\n原文：\n${content}\n\n修改要求：\n${source}`
    : source
  const texts = inputs.filter((n) => n.type === 'text').map(original)
  return {
    prompt: [instruction, ...(node.metadata.excludeUpstreamText ? [] : texts)].join('\n\n').trim(),
    references: inputs.filter((n) => n.type !== 'text' && !frameMap.has(n.id)).map(resource),
  }
}

export function nodeKind(node: CanvasNode) {
  return node.type === 'config' ? field(node.metadata.generationMode) || 'image' : node.type
}

function mediaKind(n: CanvasNode) {
  return image(n) ? 'image' : n.type === 'video' ? 'video' : 'audio'
}

export function appendTextResult(
  doc: CanvasDocument,
  source: CanvasNode,
  result: { id: string; output: string },
  prompt: string,
): CanvasDocument {
  if (doc.nodes.some((n) => n.metadata.generationInvocationId === result.id)) return doc
  const current = doc.nodes.find((n) => n.id === source.id)
  if (!current) throw new Error('生成节点已删除')
  const metadata = { generationInvocationId: result.id, content: result.output, prompt, status: 'success' }
  if (current.type === 'text' && !field(current.metadata.content).trim()) {
    const nodes = doc.nodes.map((n) =>
      n === current ? { ...n, metadata: { ...n.metadata, ...metadata } } : n,
    )
    return { ...doc, nodes }
  }
  const port = current.ports.find((p) => p.direction === 'output' && ['any', 'text'].includes(p.mediaType))
  if (!port) throw new Error('节点没有输出端口')
  const id = crypto.randomUUID()
  const offset = doc.edges.filter((e) => e.fromNodeId === source.id).length
  const child: CanvasNode = {
    id,
    type: 'text',
    title: prompt.slice(0, 32),
    position: {
      x: source.position.x + source.width + 96,
      y: source.position.y + offset * (source.height + 36),
    },
    width: source.width,
    height: source.height,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'text' },
      { id: 'out', direction: 'output', mediaType: 'text' },
    ],
    metadata,
  }
  return {
    ...doc,
    nodes: [...doc.nodes, child],
    edges: [
      ...doc.edges,
      { id: crypto.randomUUID(), fromNodeId: source.id, fromPortId: port.id, toNodeId: id, toPortId: 'in' },
    ],
  }
}

export function textTargetCount(node: CanvasNode, requested?: number) {
  if (node.type !== 'config' || nodeKind(node) !== 'text') return 1
  const count = Number(requested ?? node.metadata.count ?? 1)
  if (!Number.isSafeInteger(count) || count < 1 || count > 15) throw new Error('文本生成数量应为 1 至 15')
  return count
}
