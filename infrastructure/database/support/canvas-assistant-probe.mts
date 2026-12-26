import { adminSqlExecute } from '../src/admin-sql.mts'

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
