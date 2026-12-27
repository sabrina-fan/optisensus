import { adminSqlExecute } from '../src/admin-sql.mts'
import type { ConnectedBusinessClient } from '../src/prisma.mts'

export async function replaceGrantTools(
  client: ConnectedBusinessClient,
  grantId: string,
  allowedTools: string[],
): Promise<number> {
  const result = await client.canvasAssistantGrant.updateMany({
    where: { id: grantId },
    data: { allowedTools },
  })
  return result.count
}

export async function invalidateTurnAudit(
  client: ConnectedBusinessClient,
  changeId: string,
  missing: 'binding' | 'receipt',
): Promise<number> {
  const result = await client.canvasAssistantAudit.updateMany({
    where: { changeId, action: 'assistant.run' },
    data: missing === 'binding' ? { details: {} } : { action: 'test.missing' },
  })
  return result.count
}

export async function overwriteChangeDocuments(
  adminUrl: string,
  changeId: string,
  afterDocument: unknown,
  beforeDocument?: unknown,
): Promise<number> {
  return adminSqlExecute(
    adminUrl,
    `UPDATE "business"."canvas_assistant_changes"
     SET after_document = $2::jsonb, before_document = COALESCE($3::jsonb, before_document)
     WHERE id = $1`,
    [
      changeId,
      JSON.stringify(afterDocument),
      beforeDocument === undefined ? null : JSON.stringify(beforeDocument),
    ],
  )
}
