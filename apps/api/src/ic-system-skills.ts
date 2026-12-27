import { accessFail } from './access-policy.js'
import { isRecord } from './mp-005-contract.js'
import { digest } from './canvas-assistant/turn-key.js'

type Attachment = { path: string; content: string }
export type SystemSkill = { id: string; enabled: boolean; instruction: string; files: Attachment[] }

function invalid(): never {
  return accessFail('INVALID_INPUT', '请检查系统技能格式、重复标识、正文引用及附件名', 400, 'invalid_input')
}

function validText(value: unknown, limit: number): value is string {
  return (
    typeof value === 'string' && !!value.trim() && value.length <= limit && !/[\0\uD800-\uDFFF]/u.test(value)
  )
}

function attachment(value: unknown): Attachment {
  if (!isRecord(value) || Object.keys(value).length !== 2) return invalid()
  const { path, content } = value
  if (
    typeof path !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,64}\.(md|txt)$/u.test(path) ||
    /^skill\.md$/iu.test(path) ||
    !validText(content, 8000)
  )
    return invalid()
  return { path, content }
}

function skillAttachments(files: unknown[], instruction: string): Attachment[] {
  const attachments = files.map(attachment)
  const names = attachments.map((file) => file.path)
  const references = instruction.split(/[^a-zA-Z0-9_.%:/\\-]+/u)
  if (new Set(names).size !== names.length || names.some((name) => !references.includes(name)))
    return invalid()
  return attachments
}

function parseSkill(value: unknown): SystemSkill {
  if (!isRecord(value) || Object.keys(value).length !== 4) return invalid()
  const { id, enabled, instruction, files } = value
  if (
    typeof id !== 'string' ||
    !/^[a-z][a-z0-9_-]{0,47}$/u.test(id) ||
    typeof enabled !== 'boolean' ||
    !validText(instruction, 2000) ||
    !Array.isArray(files) ||
    files.length > 8
  )
    return invalid()
  return { id, enabled, instruction, files: skillAttachments(files, instruction) }
}

function parse(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return invalid()
  }
}

export function parseSkills(raw: unknown) {
  if (raw === undefined || raw === '') return []
  if (!validText(raw, 48000)) return invalid()
  return skillSnapshot(parse(raw))
}

export function skillSnapshot(list: unknown) {
  if (!Array.isArray(list) || list.length > 12) return invalid()
  const skills = list.map(parseSkill)
  if (new Set(skills.map((skill) => skill.id)).size !== skills.length) return invalid()
  return skills
}

export function skillOptions(
  scope: { workspaceId: string; ownerNamespace: string },
  skills: SystemSkill[],
  version: bigint,
) {
  return skills
    .filter((skill) => skill.enabled)
    .map((skill) => ({
      id: skill.id,
      selection: digest([scope.workspaceId, scope.ownerNamespace, version.toString(), skill]),
    }))
}
