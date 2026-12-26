import type { ConnectedBusinessClient } from '@optisensus/database'
import { accessFail } from './access-policy.js'
import { isRecord } from './mp-005-contract.js'

const defaults = { image: '', video: '', text: '', workflow: '', workflowAgent: '' }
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
  const table = client.icSystemPrompts
  return {
    async read(scope: Scope): Promise<Prompts> {
      const row = await table.findUnique({
        where: { workspaceId_ownerNamespace: keyOf(scope) },
        select: { image: true, video: true, text: true, workflow: true, workflowAgent: true },
      })
      return row ? parsePrompts(row) : { ...defaults }
    },
    async save(scope: Scope & { userId: string }, body: unknown): Promise<Prompts> {
      const key = keyOf(scope)
      const prompts = parsePrompts(body)
      const data = { ...prompts, updatedByUserId: scope.userId }
      await table.upsert({
        where: { workspaceId_ownerNamespace: key },
        create: { ...key, ...data },
        update: data,
      })
      return prompts
    },
  }
}
