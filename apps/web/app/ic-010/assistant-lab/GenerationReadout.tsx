import { asRecord } from '../../../lib/identity-client.ts'
import type { AssistantToolResult } from './assistant-types.ts'

const names = new Map([
  ['text', '文字'],
  ['image', '图片'],
  ['video', '视频'],
  ['audio', '音频'],
  ['panorama', '全景'],
])
const labels = new Map([
  ['durationSec', '时长（秒）'],
  ['seconds', '秒数'],
  ['generateAudio', '带声'],
  ['quality', '质量'],
  ['resolution', '分辨率'],
  ['voice', '音色'],
  ['language', '语言'],
  ['rate', '语速'],
  ['speed', '语速'],
  ['format', '格式'],
  ['watermark', '水印'],
  ['fps', '帧率'],
  ['size', '尺寸'],
  ['aspectRatio', '比例'],
])
function scalar(value: unknown) {
  if (typeof value === 'boolean') return value ? '是' : '否'
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}
function list(value: unknown) {
  return Array.isArray(value) ? value.map(scalar).filter(Boolean).join('、') : ''
}
function describe(value: unknown) {
  const profile = asRecord(value)
  if (!profile) return ''
  const fields = [
    scalar(profile.profileKey),
    scalar(profile.modelId),
    list(profile.aspectRatios),
    list(profile.resolutions),
  ]
  for (const [key, label] of labels) {
    const field = asRecord(asRecord(profile.settings)?.[key])
    if (!field) continue
    const range =
      field.min !== undefined && field.max !== undefined
        ? scalar(field.min) + '–' + scalar(field.max)
        : list(field.enum)
    const preset = field.default === undefined ? '' : ' 默认' + scalar(field.default)
    fields.push(label + ' ' + range + preset)
  }
  return fields.filter(Boolean).join(' · ')
}
const status = new Map([
  ['idle', '未生成'],
  ['unknown', '无法核验任务'],
  ['succeeded', '已完成'],
  ['failed', '失败'],
  ['cancelled', '已取消'],
  ['pending', '等待中'],
  ['running', '生成中'],
])
export function GenerationReadout({ tool }: { tool: AssistantToolResult }) {
  const data = asRecord(tool.result)
  if (!data || tool.kind !== 'read') return null
  if (tool.name === 'get_generation_config')
    return (
      <div>
        {['text', 'image', 'video', 'audio'].map((key) => {
          const profiles = data[key]
          const entries = Array.isArray(profiles) ? profiles.map(describe).filter(Boolean) : []
          return (
            <div key={key}>
              {names.get(key)}
              {entries.length ? ' · ' + entries.join('；') : '不可用'}
            </div>
          )
        })}
        <div>只读查询，未发起媒体生成。</div>
      </div>
    )
  if (!['get_generation_task', 'get_media_task_status'].includes(tool.name)) return null
  const ref = asRecord(data.assetReference)
  return (
    <div>
      {[
        names.get(scalar(data.type)),
        scalar(data.nodeId),
        status.get(scalar(data.status)),
        scalar(data.taskId),
        scalar(ref?.versionId),
      ]
        .filter(Boolean)
        .join(' · ')}
    </div>
  )
}
