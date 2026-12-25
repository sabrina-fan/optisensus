'use client'

import { useEffect, useState } from 'react'
import type { DepthJob, DepthSubmitInput } from '../../lib/depth-types.ts'
import {
  buildDepthSubmitInput,
  defaultDraft,
  DEPTH_STATUS_LABELS,
  hasCompleteTrajectory,
  type CanvasDepthTarget,
  type DepthFormDraft,
  type DepthStatusLine,
  type ResolvedDepthTarget,
} from './depth-job-model.ts'

function initialSelectedSource(target: CanvasDepthTarget): string {
  if (target.trigger === 'remake') return ''
  const usable = target.sources.find((source) => source.assetId && source.versionId)
  return usable?.nodeId ?? target.sources[0]?.nodeId ?? ''
}

export function jobLabelOf(job: DepthJob): string {
  if (job.status === 'succeeded') {
    return hasCompleteTrajectory(job) ? '成功（完整轨迹）' : '轨迹不完整'
  }
  return DEPTH_STATUS_LABELS[job.status] ?? job.status
}

export function initialDraft(
  target: CanvasDepthTarget,
  defaultProfileKey: string | undefined,
  defaultFrameCount: number | undefined,
): DepthFormDraft {
  const draft = defaultDraft(target.trigger, defaultFrameCount ?? (target.trigger === 'canvas' ? 6 : 5))
  return defaultProfileKey === undefined ? draft : { ...draft, profileKey: defaultProfileKey }
}

export function resolveTarget(
  target: CanvasDepthTarget,
  selectedSourceNodeId: string,
): ResolvedDepthTarget | null {
  if (target.trigger === 'remake') {
    if (!target.referenceId || !target.assetId || !target.versionId) return null
    return {
      trigger: 'remake',
      referenceId: target.referenceId,
      assetId: target.assetId,
      versionId: target.versionId,
    }
  }
  const source = target.sources.find((item) => item.nodeId === selectedSourceNodeId) ?? target.sources[0]
  if (!source || !source.assetId || !source.versionId) return null
  return {
    trigger: 'canvas',
    canvasId: target.canvasId,
    sourceNodeId: source.nodeId,
    expectedVersion: target.expectedVersion,
    assetId: source.assetId,
    versionId: source.versionId,
  }
}

export function missingTargetReason(target: CanvasDepthTarget): string {
  if (target.trigger === 'remake') return '参考片缺少锁定源版本，无法提交深度任务'
  if (target.sources.length === 0) return '画布没有带授权素材引用的来源视频节点，无法提交深度任务'
  return '来源视频节点缺少授权素材引用，无法提交深度任务'
}

export function useSourceSelection(target: CanvasDepthTarget) {
  const [selectedSourceNodeId, setSelectedSourceNodeId] = useState(() => initialSelectedSource(target))
  useEffect(() => {
    if (target.trigger !== 'canvas') return
    setSelectedSourceNodeId((current) => {
      if (target.sources.some((source) => source.nodeId === current)) return current
      const usable = target.sources.find((source) => source.assetId && source.versionId)
      return usable?.nodeId ?? target.sources[0]?.nodeId ?? ''
    })
  }, [target])
  return { selectedSourceNodeId, setSelectedSourceNodeId }
}

export function submitDraft(
  draft: DepthFormDraft,
  resolved: ResolvedDepthTarget | null,
  setFormError: (line: DepthStatusLine | null) => void,
  submit: (input: DepthSubmitInput) => Promise<void>,
): void {
  if (!resolved) return
  const built = buildDepthSubmitInput(draft, resolved)
  if (!built.ok) {
    setFormError({ state: 'error', code: built.code, message: `${built.message}（${built.code}）` })
    return
  }
  setFormError(null)
  void submit(built.value)
}
