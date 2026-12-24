'use client'

import type { PointerEvent as ReactPointerEvent } from 'react'
import { formatNumber } from './format.ts'
import { metadataNumber, metadataString, type CanvasLabNode, type CanvasLabNodeType } from './model.ts'
import styles from './CanvasLab.module.css'

const WAVEFORM_BARS = [32, 58, 44, 76, 52, 88, 64, 40, 70, 48, 34, 60]

const NODE_TYPE_CLASS: Record<CanvasLabNodeType, string | undefined> = {
  text: styles.nodeText,
  audio: styles.nodeAudio,
  image: styles.nodeImage,
  video: styles.nodeVideo,
  config: styles.nodeConfig,
  group: styles.nodeGroup,
}

const NODE_TYPE_LABEL: Record<CanvasLabNodeType, string> = {
  text: '文本',
  audio: '音频',
  image: '图片',
  video: '视频',
  config: '配置',
  group: '分组',
}

function nodeTypeClass(type: CanvasLabNodeType): string {
  return NODE_TYPE_CLASS[type] ?? ''
}

function nodeTypeLabel(type: CanvasLabNodeType): string {
  return NODE_TYPE_LABEL[type]
}

function NodeHeader({ node, childCount }: { node: CanvasLabNode; childCount: number }) {
  return (
    <div className={styles.nodeHeader}>
      {node.type === 'group' ? null : <span className={styles.nodeType}>{nodeTypeLabel(node.type)}</span>}
      <span className={styles.nodeTitle}>{node.title}</span>
      {childCount > 0 ? <span className={styles.badge}>{childCount} 项</span> : null}
    </div>
  )
}

function TextBody({ node }: { node: CanvasLabNode }) {
  return <p className={styles.textContent}>{metadataString(node, 'content') ?? node.title}</p>
}

function AudioBody({ node }: { node: CanvasLabNode }) {
  const fileName = metadataString(node, 'fileName') ?? '合成音频'
  const duration = metadataNumber(node, 'durationSeconds')
  return (
    <div className={styles.audioBody}>
      <div className={styles.waveform} aria-hidden="true">
        {WAVEFORM_BARS.map((height, index) => (
          <span key={index} className={styles.waveBar} style={{ height: `${height}%` }} />
        ))}
      </div>
      <p className={styles.metaLine}>
        {fileName}
        {duration === undefined ? '' : ` · ${duration}s`}
      </p>
    </div>
  )
}

function MediaBody({ node }: { node: CanvasLabNode }) {
  const isVideo = node.type === 'video'
  const fileName = metadataString(node, 'fileName') ?? node.title
  return (
    <div className={styles.mediaBody}>
      <div className={isVideo ? styles.mediaPreviewVideo : styles.mediaPreview}>
        <span aria-hidden="true">{isVideo ? '▶' : '▧'}</span>
        <small>{isVideo ? '合成视频' : '合成图片'}</small>
      </div>
      <p className={styles.metaLine}>{fileName}</p>
    </div>
  )
}

function ConfigBody({ node }: { node: CanvasLabNode }) {
  const model = metadataString(node, 'model') ?? 'video-lab'
  const resolution = metadataString(node, 'resolution') ?? '720p'
  return (
    <div className={styles.configBody}>
      <div className={styles.configRow}>
        <span className={styles.configLabel}>模型</span>
        <span className={styles.configValue}>{model}</span>
      </div>
      <div className={styles.configRow}>
        <span className={styles.configLabel}>分辨率</span>
        <span className={styles.configValue}>{resolution}</span>
      </div>
    </div>
  )
}

function NodeBody({ node }: { node: CanvasLabNode }) {
  if (node.type === 'text') {
    return <TextBody node={node} />
  }
  if (node.type === 'audio') {
    return <AudioBody node={node} />
  }
  if (node.type === 'image' || node.type === 'video') {
    return <MediaBody node={node} />
  }
  if (node.type === 'config') {
    return <ConfigBody node={node} />
  }
  return null
}

export type CanvasNodeViewProps = {
  node: CanvasLabNode
  selected: boolean
  dropTarget: boolean
  groupChildCount: number
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>, nodeId: string) => void
}

export function CanvasNodeView(props: CanvasNodeViewProps) {
  const { node, selected, dropTarget, groupChildCount, onPointerDown } = props
  const groupId = metadataString(node, 'groupId')
  const classes = [
    styles.node,
    nodeTypeClass(node.type),
    selected ? styles.nodeSelected : '',
    dropTarget ? styles.nodeDropTarget : '',
  ]
    .filter((item): item is string => item !== undefined && item.length > 0)
    .join(' ')
  return (
    <div
      className={classes}
      data-testid={`canvas-node-${node.id}`}
      data-canvas-node=""
      data-node-id={node.id}
      data-node-type={node.type}
      data-selected={selected ? 'true' : 'false'}
      data-group-id={groupId ?? ''}
      data-x={formatNumber(node.position.x)}
      data-y={formatNumber(node.position.y)}
      data-drop-target={dropTarget ? 'true' : 'false'}
      style={{ left: node.position.x, top: node.position.y, width: node.width, height: node.height }}
      onPointerDown={(event) => onPointerDown(event, node.id)}
    >
      <NodeHeader node={node} childCount={groupChildCount} />
      <NodeBody node={node} />
    </div>
  )
}
