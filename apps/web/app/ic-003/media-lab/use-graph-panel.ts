'use client'

import { useState } from 'react'
import type { PanelFeedback } from './AudioTrimParts.tsx'
import type { LabConnectionInput } from './connection-rules.ts'
import type { ConnectResult, DeleteResult, DeriveInput, DeriveResult } from './document-ops.ts'
import { deleteMessage, extractVideoAudio, parsePortValue } from './graph-actions.ts'
import type { LabDocument, LabNode } from './model.ts'

export type GraphPanelProps = {
  document: LabDocument
  onConnect: (input: LabConnectionInput) => ConnectResult
  onDelete: (nodeIds: readonly string[]) => DeleteResult
  onDerive: (input: DeriveInput) => DeriveResult
}

const IDLE_FEEDBACK: PanelFeedback = { state: 'idle', text: '' }

export function useGraphPanel(props: GraphPanelProps) {
  const [fromValue, setFromValue] = useState('video-1:out')
  const [toValue, setToValue] = useState('audio-1:in')
  const [connectFeedback, setConnectFeedback] = useState<PanelFeedback>(IDLE_FEEDBACK)
  const [deleteFeedback, setDeleteFeedback] = useState<PanelFeedback>(IDLE_FEEDBACK)
  const [splitFeedback, setSplitFeedback] = useState<PanelFeedback>(IDLE_FEEDBACK)
  const [splitting, setSplitting] = useState(false)

  const handleConnect = (): void => {
    const from = parsePortValue(fromValue)
    const to = parsePortValue(toValue)
    const input: LabConnectionInput = {
      fromNodeId: from.nodeId,
      toNodeId: to.nodeId,
      ...(from.portId === undefined ? {} : { fromPortId: from.portId }),
      ...(to.portId === undefined ? {} : { toPortId: to.portId }),
    }
    const result = props.onConnect(input)
    setConnectFeedback(
      result.ok
        ? {
            state: 'ok',
            text: `已连接：${result.edge.fromNodeId} → ${result.edge.toNodeId}（${result.edge.id}）`,
          }
        : { state: 'error', text: `拒绝连线：${result.reason}` },
    )
  }

  const handleDelete = (nodeId: string): void => {
    try {
      const result = props.onDelete([nodeId])
      setDeleteFeedback({ state: 'ok', text: deleteMessage(result) })
    } catch (error) {
      setDeleteFeedback({
        state: 'error',
        text: error instanceof Error ? error.message : String(error),
      })
    }
  }

  const handleSplit = async (source: LabNode): Promise<void> => {
    setSplitting(true)
    setSplitFeedback({ state: 'idle', text: '正在本机分离合成音轨…' })
    const outcome = await extractVideoAudio(source, props.document, props.onDerive)
    setSplitFeedback({ state: outcome.ok ? 'ok' : 'error', text: outcome.text })
    setSplitting(false)
  }

  return {
    fromValue,
    toValue,
    setFromValue,
    setToValue,
    connectFeedback,
    deleteFeedback,
    splitFeedback,
    splitting,
    handleConnect,
    handleDelete,
    handleSplit,
  }
}
