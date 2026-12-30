export type ReferenceInput = {
  requestId: string
  referenceId: string
  title: string
  summary: string
  scope?: 'summary' | 'private'
  sourceLabel: string
  collectedAt: string
  usage: string
  pendingVerification?: boolean
  sourceUrl?: string
  text?: string
  mediaEntryId?: string
}
export type ReferenceDetail = Omit<ReferenceInput, 'requestId' | 'scope' | 'pendingVerification'> & {
  id: string
  version: string
  scope: 'summary' | 'private'
  pendingVerification: true
  mediaVersion?: string
}

const keys = [
  'requestId',
  'referenceId',
  'title',
  'summary',
  'scope',
  'sourceLabel',
  'collectedAt',
  'usage',
  'pendingVerification',
  'sourceUrl',
  'text',
  'mediaEntryId',
]
function identifier(value: unknown) {
  return typeof value === 'string' && /^[\w.:-]{1,128}$/u.test(value) && value !== '.' && value !== '..'
}
function filled(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' && !!value.trim() && value.length <= max && !/[\0\p{Surrogate}]/u.test(value)
  )
}
function timestamp(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(Z|[+-]\d\d:\d\d)$/u.test(value) ||
    !Number.isFinite(Date.parse(value))
  )
    return false
  return new Date(value.slice(0, 10)).toISOString().slice(0, 10) === value.slice(0, 10)
}
function validLink(value: unknown) {
  if (!filled(value, 2048) || !/^https?:\/\//iu.test(value) || /\s/u.test(value) || !URL.canParse(value))
    return false
  const url = new URL(value)
  return !url.username && !url.password
}
function safe(value: unknown, max: number) {
  return (
    filled(value, max) &&
    !/[/\\]|(?:file|data|blob|https?):|(?:token|signature|authorization|sig)=/iu.test(value)
  )
}
export function validateReferenceInput(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '请填写对标资料'
  const data = value as Record<string, unknown>
  if (
    Object.keys(data).some((k) => !keys.includes(k)) ||
    !identifier(data.requestId) ||
    !identifier(data.referenceId)
  )
    return '请检查资料编号和字段'
  return validateDescription(data)
}
function validateDescription(data: Record<string, unknown>): string | null {
  if (!safe(data.title, 200) || !safe(data.sourceLabel, 120) || !safe(data.summary, 2000))
    return '请填写标题、来源和摘要，不含路径或授权链接'
  if (!timestamp(data.collectedAt)) return '请填写有效的采集时间'
  if (!filled(data.usage, 200)) return '请填写用途'
  return validateScope(data) ?? validateSource(data)
}
function validateScope(data: Record<string, unknown>) {
  if (data.scope !== undefined && data.scope !== 'private' && data.scope !== 'summary')
    return '请检查使用范围'
  if (data.pendingVerification !== undefined && data.pendingVerification !== true)
    return '手动登记须标记为待核实'
  return null
}
function validateSource(data: Record<string, unknown>) {
  if (data.sourceUrl !== undefined && !validLink(data.sourceUrl))
    return '请填写不含账号密码的 HTTP 或 HTTPS 来源链接'
  if (data.mediaEntryId !== undefined && !identifier(data.mediaEntryId)) return '请重新选择本人素材'
  if (data.text !== undefined && !filled(data.text, 20000)) return '原文应为 1 至 20000 个字符'
  if (!data.sourceUrl && !data.text && !data.mediaEntryId) return '请填写原文、来源链接或选择媒体'
  return null
}
