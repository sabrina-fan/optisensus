import type { StudioReferenceInput } from './book-studio-reference-types.ts'
import { STUDIO_CATEGORIES } from './book-studio-client.ts'
import { asRecord } from './identity-client.ts'

export const extraFields = [
  ['query', '搜索词', 150],
  ['url', '链接（仅文本）', 2000],
  ['observedAt', '观察时间', 80],
  ['likes', '点赞', 30],
  ['shares', '分享', 30],
  ['sales', '销量', 60],
  ['note', '备注', 2000],
] as const

export type ReferenceFields = Omit<StudioReferenceInput, 'referenceVideo'>
export const blankReference: ReferenceFields = { account: '', caption: '' }

const textFields = [['account', '参考账号', 120], ['caption', '参考文案', 2000], ...extraFields] as const

function invalidText(value: string) {
  return value.includes('\0') || /\p{Surrogate}/u.test(value)
}

export function referenceIssue(fields: ReferenceFields) {
  for (const [key, label, limit] of textFields) {
    const value = fields[key]
    if (!value) continue
    if (invalidText(value)) return `${label}含无效字符，请删除后重试。`
    const count = Array.from(value).length
    if (count > limit) return `${label}最多 ${limit} 字，当前 ${count} 字，请缩短后再登记。`
  }
  return ''
}

export function referenceBody(fields: ReferenceFields): ReferenceFields {
  const body: ReferenceFields = { account: fields.account.trim(), caption: fields.caption.trim() }
  if (fields.category) body.category = fields.category
  for (const [key] of extraFields) {
    const value = fields[key]
    if (value) body[key] = value
  }
  return body
}

const allowed = new Set<string>([
  'account',
  'caption',
  'category',
  'video',
  ...extraFields.map(([key]) => key),
])

async function readObject(file: File) {
  if (file.size > 100000) throw new Error('JSON 文件不能超过 100000 字节。')
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    const row = asRecord(JSON.parse(text))
    if (row) return row
  } catch {
    throw new Error('无法读取，请检查 UTF-8 编码和 JSON 格式。')
  }
  throw new Error('请导入单个 JSON 对象。')
}

export async function importReference(file: File) {
  const row = await readObject(file)
  if (Object.keys(row).some((key) => !allowed.has(key) && !(key === 'verified' && row.verified === false)))
    throw new Error('文件含不支持的字段。请移除核实状态、研究轮次或其他非登记字段。')
  const fields = requiredFields(row)
  if (row.category !== undefined) {
    const category = STUDIO_CATEGORIES.find((c) => c.value === row.category)
    if (!category) throw new Error('请检查参考分类。')
    fields.category = category.value
  }
  const video = row.video
  if (video != null && typeof video !== 'string') throw new Error('请检查旧视频字段。')
  if (video && invalidText(video)) throw new Error('旧视频字段含无效字符。')
  readExtras(row, fields)
  const issue = referenceIssue(fields)
  if (issue) throw new Error(issue)
  return { fields, legacyVideo: Boolean(video) }
}

function requiredFields(row: Record<string, unknown>): ReferenceFields {
  const { account, caption } = row
  if (typeof account !== 'string' || !account.trim() || typeof caption !== 'string' || !caption.trim())
    throw new Error('请提供参考账号和文案。')
  return { account: account.trim(), caption: caption.trim() }
}

function readExtras(row: Record<string, unknown>, fields: ReferenceFields) {
  for (const [key, label] of extraFields) {
    const raw = row[key]
    if (raw === undefined) continue
    const text = typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : raw
    if (typeof text !== 'string') throw new Error(`${label}应为文本。`)
    fields[key] = text
  }
}
