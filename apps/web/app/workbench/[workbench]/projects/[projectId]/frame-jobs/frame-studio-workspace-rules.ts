'use client'

import type {
  StudioDisplay,
  StudioReadinessResponse,
  StudioSource,
} from '../../../../../../lib/frame-studio-api.ts'
import {
  MAX_STUDIO_ATTACHMENTS,
  type AttachmentFailure,
} from '../../../../../../lib/frame-studio-attachments.ts'
import type { FrameMapping, FrameMediaTime } from '../../../../../../lib/frame-studio-rational.ts'
import type { FrameProofState, SourceSelection } from './frame-studio-workspace-model.ts'

export type AttachRuleInput = {
  readonly canWrite: boolean
  readonly attachmentCount: number
  readonly selectedSource: SourceSelection | null
  readonly readiness: StudioReadinessResponse | null
  readonly mapping: FrameMapping | null
  readonly point: FrameMediaTime | null
  readonly proof: FrameProofState
}

export function attachDisabledReasonOf(input: AttachRuleInput): string {
  if (!input.canWrite) return '只读成员不能附图或提交取帧任务'
  if (input.attachmentCount >= MAX_STUDIO_ATTACHMENTS) {
    return `图片已满 ${MAX_STUDIO_ATTACHMENTS} 张，请先移除一张后再附当前帧`
  }
  if (!input.selectedSource || input.readiness?.readiness.state !== 'locatable') {
    return '源版本尚不可定位或状态失败，禁止附图'
  }
  if (!input.mapping || !input.point) return '尚未确定请求时刻的精确映射帧'
  if (!input.proof?.ok) return '尚未证明浏览器实际显示帧与映射一致，禁止附图'
  return ''
}

export type SubmitRuleInput = {
  readonly canWrite: boolean
  readonly processing: boolean
  readonly selectedSource: SourceSelection | null
  readonly readiness: StudioReadinessResponse | null
  readonly source: StudioSource | null
  readonly display: StudioDisplay | null
  readonly mapping: FrameMapping | null
  readonly point: FrameMediaTime | null
  readonly attachmentValidation: AttachmentFailure | undefined
  readonly hasCurrent: boolean
  readonly proof: FrameProofState
}

function submitReadinessReason(input: SubmitRuleInput): string {
  if (!input.selectedSource) return '源版本未就绪或不可定位，禁止提交'
  if (input.readiness?.readiness.state !== 'locatable') return '源版本未就绪或不可定位，禁止提交'
  if (!input.source) return '缺少探测、展示尺寸、映射或请求点'
  if (!input.display) return '缺少探测、展示尺寸、映射或请求点'
  if (!input.mapping || !input.point) return '缺少探测、展示尺寸、映射或请求点'
  return ''
}

function submitEvidenceReason(input: SubmitRuleInput): string {
  if (input.attachmentValidation) return input.attachmentValidation.message
  if (!input.hasCurrent) return '尚未附上当前帧截图，禁止提交'
  if (!input.proof?.ok) return '浏览器实际显示帧未证明，禁止提交'
  return ''
}

export function submitDisabledReasonOf(input: SubmitRuleInput): string {
  if (!input.canWrite) return '只读成员不能提交取帧任务'
  if (input.processing) return '正在处理，请稍候'
  const readiness = submitReadinessReason(input)
  if (readiness.length > 0) return readiness
  return submitEvidenceReason(input)
}
