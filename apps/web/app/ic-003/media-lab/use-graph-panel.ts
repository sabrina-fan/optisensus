'use client'

import { useState } from 'react'
import type { PanelFeedback } from './AudioTrimParts.tsx'
import type { LabConnectionInput } from './connection-rules.ts'
import type { ConnectResult, DeleteResult, DeriveInput, DeriveResult } from './document-ops.ts'
import { connectionInput, deleteMessage, extractVideoAudio, graphPorts } from './graph-actions.ts'
import type { LabDocument, LabNode } from './model.ts'

export type GraphPanelProps = {
  document: LabDocument
  onConnect: (input: LabConnectionInput) => ConnectResult
  onDisconnect: (edgeId: string) => ConnectResult
  onDelete: (nodeIds: readonly string[]) => DeleteResult
  onDerive: (input: DeriveInput) => DeriveResult
}

const IDLE_FEEDBACK: PanelFeedback = { state: 'idle', text: '' }

export function useGraphPanel(props: GraphPanelProps) {
  const [from, setFromValue] = useState('video-1:out')
  const [to, setToValue] = useState('audio-1:in')
  const ports = graphPorts(props.document, from, to)
  const [connectFeedback, setConnectFeedback] = useState<PanelFeedback>(IDLE_FEEDBACK)
  const [deleteFeedback, setDeleteFeedback] = useState<PanelFeedback>(IDLE_FEEDBACK)
  const [splitFeedback, setSplitFeedback] = useState<PanelFeedback>(IDLE_FEEDBACK)
  const [splitting, setSplitting] = useState(false)

  const changeConnection = (result: ConnectResult, verb: string): void => {
    if (!result.ok) {
      setConnectFeedback({ state: 'error', text: `拒绝连线：${result.reason}` })
      return
    }
    const { edge } = result
    setConnectFeedback({
      state: 'ok',
      text: `已${verb}：${edge.fromNodeId} → ${edge.toNodeId}（${edge.id}）`,
    })
  }

  const handleDelete = (nodeId: string): void => {
    try {
      const result = props.onDelete([nodeId])
      const next = graphPorts(result.document, ports.fromValue, ports.toValue)
      setFromValue(next.fromValue)
      setToValue(next.toValue)
      setConnectFeedback(IDLE_FEEDBACK)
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
    ...ports,
    setFromValue,
    setToValue,
    connectFeedback,
    deleteFeedback,
    splitFeedback,
    splitting,
    handleConnect: () =>
      changeConnection(props.onConnect(connectionInput(ports.fromValue, ports.toValue)), '连接'),
    handleDisconnect: (edgeId: string) => changeConnection(props.onDisconnect(edgeId), '断开'),
    handleDelete,
    handleSplit,
  }
}
