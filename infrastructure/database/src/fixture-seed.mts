import { clientForRole, type RuntimeDatabase } from './prisma.mts'
import { OWNERSHIP } from './roles.mts'
import type { SyntheticBatch } from './fixture-types.mts'

type Row = Record<string, unknown>

export function batchRows(batch: SyntheticBatch): Record<string, Row[]> {
  return {
    'auth.user': [batch.auth.user],
    'auth.session': [batch.auth.session],
    'auth.account': [batch.auth.account],
    'auth.verification': [batch.auth.verification],
    'auth.organization': [batch.auth.organization],
    'auth.member': [batch.auth.member],
    'auth.invitation': [batch.auth.invitation],
    'auth.password_reset_request': [batch.auth.passwordResetRequest],
    'business.workspaces': [batch.business.workspace],
    'business.memberships': [batch.business.membership],
    'business.invitations': [batch.business.invitation],
    'business.workbench_entitlements': batch.business.entitlements,
    'business.projects': batch.business.projects,
    'business.assets': batch.business.assets,
    'business.asset_upload_intents': batch.business.uploadIntents,
    'business.asset_version_links': batch.business.versionLinks,
    'business.asset_references': batch.business.references,
    'business.asset_hold_outbox': batch.business.holdOutbox,
    'business.templates': batch.business.templates,
    'business.template_versions': batch.business.templateVersions,
    'business.canvas_projects': batch.business.canvasProjects,
    'business.books': batch.business.books,
    'business.book_pages': batch.business.bookPages,
    'business.book_page_images': batch.business.bookPageImages,
    'business.import_preflights': batch.business.importPreflights,
    'business.project_imports': batch.business.projectImports,
    'business.library_items': batch.business.libraryItems,
    'business.library_jobs': batch.business.libraryJobs,
    'business.delivery_archives': batch.business.deliveryArchives,
    'business.delivery_items': batch.business.deliveryItems,
    'business.delivery_download_grants': batch.business.deliveryDownloadGrants,
    'business.business_tasks': batch.business.businessTasks,
    'business.business_task_intents': batch.business.businessTaskIntents,
    'business.business_task_outbox': batch.business.businessTaskOutbox,
    'business.business_task_events': batch.business.businessTaskEvents,
    'business.workflows': batch.business.workflows,
    'business.workflow_versions': batch.business.workflowVersions,
    'business.workflow_runs': batch.business.workflowRuns,
    'business.workflow_step_runs': batch.business.workflowStepRuns,
  }
}

type Seeder = {
  create(args: { data: Row }): Promise<unknown>
}

function seederOf(client: object, name: string): Seeder {
  const candidate = (client as Record<string, unknown>)[name]
  if (
    typeof candidate !== 'object' ||
    candidate === null ||
    typeof (candidate as { create?: unknown }).create !== 'function'
  ) {
    throw new Error(`Prisma 客户端缺少模型委托 ${name}`)
  }
  return candidate as Seeder
}

export async function seedSyntheticBatch(db: RuntimeDatabase, batch: SyntheticBatch): Promise<void> {
  const rows = batchRows(batch)
  for (const entry of OWNERSHIP) {
    const seeder = seederOf(clientForRole(db, entry.role), entry.delegate)
    for (const data of rows[`${entry.schema}.${entry.table}`] ?? []) {
      await seeder.create({ data })
    }
  }
}
