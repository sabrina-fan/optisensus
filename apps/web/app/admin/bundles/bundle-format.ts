import { sources, type Batch, type Report } from '../../../lib/bundle-admin.ts'

export function batchHeading(batch: Batch) {
  return sources[batch.source] + ' · 版本 ' + batch.version
}
export function bindingText(report: Report) {
  if (report.targetUserId === undefined) return '个人绑定信息未提供'
  return report.targetUserId ? '个人绑定账号：' + report.targetUserId : '未绑定账号，个人资料暂缓。'
}
const statusLabels = new Map([
  ['active', '已发布'],
  ['withdrawn', '已撤回'],
  ['superseded', '历史版本'],
  ['failed', '失败'],
  ['shared', '工作台共享'],
  ['personal', '个人专用'],
  ['excluded', '排除'],
  ['hold', '待核实'],
  ['held', '待核实'],
])
export function stateName(status: string) {
  return statusLabels.get(status) ?? (/^[-.\w]{1,48}$/u.test(status) ? status : '状态待核实')
}
export function reasonText(reason: string) {
  switch (reason) {
    case 'approved':
      return '审核通过'
    case 'rights':
      return '使用许可待核实'
    case 'mixed':
      return '含个人资料，暂缓共享'
    case 'sensitive':
      return '含敏感内容'
    case 'media_unavailable':
      return '媒体缺失或校验未通过'
    case 'unbound':
      return '未绑定账号'
    case 'cache':
      return '缓存文件'
    case 'missing_media':
      return '缺少媒体'
    default:
      return reason || '—'
  }
}
