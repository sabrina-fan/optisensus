import { runAdapter } from '../adapter.mts'
import {
  archiveView,
  createManifest,
  DeliveryError,
  parseCreateArchiveBody,
  parseManifest,
  type DeliveryItemRecord,
  type DeliveryManifest,
  type DeliveryWorkbench,
} from '../../../apps/api/src/delivery/index.ts'
const { readGrantExpiry } = await import('../../../apps/api/src/delivery-grant-support.ts')

type Archive = {
  header: Omit<Parameters<typeof createManifest>[0], 'items'>
  rows: (Pick<
    DeliveryItemRecord,
    'itemKey' | 'kind' | 'fileName' | 'contentType' | 'byteSize' | 'sha256' | 'position' | 'status'
  > & { versionId: string | null })[]
  status?: 'partial_failure'
}
type Input =
  | Archive
  | { body: unknown; workbench: DeliveryWorkbench; now: string }
  | { manifest: DeliveryManifest; digest: string }
  | { grant: Parameters<typeof readGrantExpiry>[0]; version: string }

function archiveResult({ header, rows, status }: Archive) {
  const now = new Date(header.generatedAt)
  const common = {
    workspaceId: 'ws',
    ownerNamespace: 'sandbox',
    workbench: header.workbench,
    projectId: header.projectId,
    createdAt: now,
    updatedAt: now,
  }
  const items = rows.map(
    ({ versionId, ...row }): DeliveryItemRecord => ({
      ...common,
      ...row,
      id: row.itemKey,
      archiveId: header.archiveId,
      platformVersionId: versionId,
      content: null,
      attempts: 1,
      lastErrorCode: null,
    }),
  )
  if (!status) return createManifest({ ...header, items })
  const view = archiveView(
    {
      ...common,
      id: header.archiveId,
      archiveDate: header.archiveDate,
      archiveKey: null,
      requestHash: '',
      status,
      createdByUserId: 'tester',
      manifest: null,
      manifestSha256: null,
      generatedAt: null,
    },
    items,
  )
  return {
    uploadedCount: view.uploadedCount,
    manifest: view.manifest,
    files: view.items.map((item) => [item.kind, item.status, item.versionId]),
  }
}

await runAdapter((input: Input) => {
  if ('body' in input) {
    const result = parseCreateArchiveBody(input.body, input.workbench, new Date(input.now))
    if (!result.ok) return result.code
    return {
      date: result.value.archiveDate,
      files: result.value.items.map((item) => [item.kind, item.content.toString('utf8')]),
    }
  }
  if ('grant' in input) return readGrantExpiry(input.grant, input.version)?.toISOString() ?? null
  try {
    if ('manifest' in input) return parseManifest(input.manifest, input.digest)
    return archiveResult(input)
  } catch (error) {
    if (
      error instanceof DeliveryError &&
      ['DELIVERY_ARCHIVE_INCOMPLETE', 'DELIVERY_STATE_INCONSISTENT'].includes(error.code)
    )
      return error.code
    throw error
  }
})
