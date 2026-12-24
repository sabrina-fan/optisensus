import type { MediaVersion, ObservedDisplay, SelectionResult } from './positioning.ts'
import type { FramePlayerConfig } from './samples.ts'

export const KIND_LABEL: Record<MediaVersion['kind'], string> = {
  material: '未剪辑素材',
  sample: '带字幕样片',
  final: '成片',
  output: '历史输出',
}

export function observationSourceLabel(source: ObservedDisplay['source']): string {
  if (source === 'frame-pixels') return '浏览器画面像素解码'
  if (source === 'test-double') return '固定注入测试替身'
  return '来源未知'
}

export function observationBanner(config: FramePlayerConfig): string {
  if (config.observationMode === 'frame-pixels') {
    return '观测方式：浏览器画面像素解码（从实际视频帧读取版本码与帧号，不使用截图或注入预期值）'
  }
  if (config.observationMode === 'test-double') {
    return `观测方式：固定注入测试替身（仅分支演练；绑定初始版本 ${config.testDoubleVersionId ?? '未指定'}，不代表真实画面）`
  }
  return '观测方式：无独立画面观测（测试替身，无法证实显示帧）'
}

export function selectionReasonLabel(reason: Extract<SelectionResult, { ok: true }>['reason']): string {
  if (reason === 'stage-match') return '当前阶段主播放器匹配'
  if (reason === 'details-last') return '详情最后一个播放器'
  return '输出列表点击项'
}
