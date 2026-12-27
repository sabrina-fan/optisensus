import { replaceIcSkills, type ConnectedBusinessClient } from '@optisensus/database'
import { accessFail } from './access-policy.js'
import { isRecord } from './mp-005-contract.js'
import { parseSkills, skillOptions, skillSnapshot } from './ic-system-skills.js'

const defaults = { image: '', video: '', text: '', workflow: '', workflowAgent: '' }
const promptFields = { image: true, video: true, text: true, workflow: true, workflowAgent: true }
type Prompts = typeof defaults
type Scope = { workspaceId: string; ownerNamespace: string; workbench: string }

function keyOf(scope: Scope) {
  if (scope.workbench !== 'ic') {
    accessFail('WORKBENCH_FORBIDDEN', '仅无限画布可用', 403, 'wrong_workbench')
  }
  return { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace }
}

function parsePrompts(body: unknown): Prompts {
  if (!isRecord(body) || Object.keys(body).length !== Object.keys(defaults).length) {
    accessFail('INVALID_INPUT', '需要完整的五项系统提示词', 400, 'invalid_input')
  }
  const prompts = { ...defaults }
  for (const key of Object.keys(defaults) as (keyof Prompts)[]) {
    const value = body[key]
    if (typeof value !== 'string' || value.includes('\0') || /[\uD800-\uDFFF]/u.test(value)) {
      accessFail('INVALID_INPUT', '系统提示词必须为有效文本', 400, 'invalid_input')
    }
    prompts[key] = value.trim() ? value : ''
  }
  return prompts
}

export function icPromptOperations(client: ConnectedBusinessClient) {
  async function configuration(scope: Scope) {
    const row = await client.icSystemPrompts.findUnique({
      where: { workspaceId_ownerNamespace: keyOf(scope) },
      select: { ...promptFields, skills: true, skillsVersion: true },
    })
    const { skills: raw, skillsVersion, ...fields } = row ?? { ...defaults, skills: [], skillsVersion: 0n }
    if (typeof skillsVersion !== 'bigint')
      accessFail('INVALID_INPUT', '系统技能版本无效', 400, 'invalid_input')
    const skills = skillSnapshot(raw)
    return { prompts: parsePrompts(fields), skills, options: skillOptions(scope, skills, skillsVersion) }
  }
  return {
    configuration,
    async read(scope: Scope) {
      const row = await client.icSystemPrompts.findUnique({
        where: { workspaceId_ownerNamespace: keyOf(scope) },
        select: promptFields,
      })
      return row ? parsePrompts(row) : { ...defaults }
    },
    async save(scope: Scope & { userId: string }, body: unknown) {
      const key = keyOf(scope)
      if (!isRecord(body)) accessFail('INVALID_INPUT', '需要完整的五项系统提示词', 400, 'invalid_input')
      const { systemSkills, ...fields } = body
      const skills = parseSkills(systemSkills)
      const prompts = parsePrompts(fields)
      const data = { ...prompts, updatedByUserId: scope.userId }
      const write = {
        where: { workspaceId_ownerNamespace: key },
        create: { ...key, ...data },
        update: data,
      }
      if (systemSkills === undefined) await client.icSystemPrompts.upsert(write)
      else
        await client.$transaction(async (tx) => {
          const row = await tx.icSystemPrompts.upsert(write)
          await replaceIcSkills(tx, key, skills, row.updatedAt)
        })
      return { ...prompts, ...(skills.length && { systemSkills: JSON.stringify(skills) }) }
    },
  }
}
