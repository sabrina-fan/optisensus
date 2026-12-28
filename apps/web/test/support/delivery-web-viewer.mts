import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import type { WebServices } from './identity-web-services.mts'
import {
  clickDownloadAndCapture,
  deliveryScreenshot,
  fetchGrantBytes,
  openArchive,
  projectApiPath,
  projectBrowserPath,
  sha256Of,
  type SyntheticDeliveryFile,
} from './delivery-web-flow.mts'
import type { DeliverySpecContext } from './delivery-web-scenarios.mts'
import { permissionApiRequest, type SessionAccount } from './permissions-web-api.mts'
import { openIcCanvasTool } from './panel-navigation.mts'

const pngBytes = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')

async function createOwnerArchive(
  services: WebServices,
  owner: SessionAccount,
  workspaceId: string,
  projectId: string,
  input: { date: string; key: string; file: SyntheticDeliveryFile; buffer: Buffer },
): Promise<string> {
  const created = await permissionApiRequest(
    services.apiBase,
    `${projectApiPath(workspaceId, 'ic', projectId)}/deliveries`,
    {
      method: 'POST',
      cookie: owner.cookie,
      body: {
        archiveDate: input.date,
        archiveKey: input.key,
        items: [
          {
            itemKey: 'item-1-canvas',
            kind: 'canvas',
            fileName: input.file.name,
            contentType: input.file.mimeType,
            byteSize: input.buffer.length,
            sha256: sha256Of(input.buffer),
            contentBase64: input.buffer.toString('base64'),
          },
        ],
      },
    },
  )
  assert.ok(created.status === 201 || created.status === 200, `创建归档失败: ${created.status}`)
  return (created.body.archive as { id: string }).id
}

type ViewerArchives = {
  partialId: string
  completeId: string
  completeBytes: Buffer
  canvasId: string
}

async function createOwnerCanvas(
  services: WebServices,
  owner: SessionAccount,
  workspaceId: string,
): Promise<string> {
  const created = await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/canvases`,
    { method: 'POST', cookie: owner.cookie, body: { name: '只读交付查看画布' } },
  )
  assert.equal(created.status, 201, created.text)
  return (created.body.canvas as { id: string }).id
}

async function prepareViewerArchives(
  { services, data }: DeliverySpecContext,
  owner: SessionAccount,
): Promise<ViewerArchives> {
  const ws = data.workspaces.ic
  const project = data.projects.ic
  const partialBytes = Buffer.concat([pngBytes, Buffer.from('viewer-partial-file')])
  services.assets.failNext('complete')
  const partialId = await createOwnerArchive(services, owner, ws, project.id, {
    date: '2026-12-20',
    key: 'viewer-partial',
    file: { name: 'partial.png', mimeType: 'image/png', buffer: partialBytes },
    buffer: partialBytes,
  })
  const completeBytes = Buffer.concat([pngBytes, Buffer.from('viewer-complete-file')])
  const completeId = await createOwnerArchive(services, owner, ws, project.id, {
    date: '2026-12-19',
    key: 'viewer-complete',
    file: { name: 'complete.png', mimeType: 'image/png', buffer: completeBytes },
    buffer: completeBytes,
  })
  const canvasId = await createOwnerCanvas(services, owner, ws)
  return { partialId, completeId, completeBytes, canvasId }
}

async function verifyViewerDenials(page: Page, deliveryApi: string, partialId: string): Promise<void> {
  const denied = await page.evaluate(
    async ({ deliveryApi: path, partialId: archiveId }) => {
      const createResponse = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          archiveDate: '2026-12-24',
          items: [
            {
              itemKey: 'item-1-canvas',
              kind: 'canvas',
              fileName: 'denied.png',
              contentType: 'image/png',
              byteSize: 1,
              sha256: 'a'.repeat(64),
              contentBase64: 'eA==',
            },
          ],
        }),
      })
      const retryResponse = await fetch(`${path}/${archiveId}/retry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      const crossWorkbench = await fetch(path.replace('/workbenches/ic/', '/workbenches/cy/'))
      return {
        create: { status: createResponse.status, body: (await createResponse.json()) as { code?: string } },
        retry: { status: retryResponse.status, body: (await retryResponse.json()) as { code?: string } },
        crossWorkbench: crossWorkbench.status,
      }
    },
    { deliveryApi, partialId },
  )
  assert.equal(denied.create.status, 403)
  assert.equal(denied.create.body.code, 'ROLE_FORBIDDEN')
  assert.equal(denied.retry.status, 403)
  assert.equal(denied.retry.body.code, 'ROLE_FORBIDDEN')
  assert.equal(denied.crossWorkbench, 403)
}

export async function verifyViewerReadOnly(ctx: DeliverySpecContext, page: Page): Promise<void> {
  const { services, data } = ctx
  const ws = data.workspaces.ic
  const project = data.projects.ic
  const archives = await prepareViewerArchives(ctx, data.accounts.ic)
  await openIcCanvasTool(page, services.webBase, ws, '交付归档', { canvasId: archives.canvasId })
  await expect(page.getByTestId('delivery-readonly-note')).toBeVisible()
  await expect(page.getByTestId('delivery-submit')).toBeDisabled()
  await expect(page.getByTestId('delivery-file-input')).toBeDisabled()
  await expect(page.getByTestId('delivery-project-select')).toHaveValue(project.id)

  const partialDetail = await openArchive(page, archives.partialId)
  await expect(partialDetail).toHaveAttribute('data-archive-id', archives.partialId)
  await expect(page.getByTestId('delivery-retry')).toHaveCount(0)
  await expect(page.getByTestId('delivery-download')).toBeDisabled()

  await openArchive(page, archives.completeId)
  await expect(page.getByTestId('delivery-download')).toBeEnabled()
  const grant = await clickDownloadAndCapture(page, page.getByTestId('delivery-download'))
  assert.equal(grant.status, 200)
  assert.deepEqual(await fetchGrantBytes(grant.url), archives.completeBytes)
  await deliveryScreenshot(page, 'delivery-viewer-readonly.png')
  await verifyViewerDenials(
    page,
    `${projectBrowserPath(ws, 'ic', project.id)}/deliveries`,
    archives.partialId,
  )
}
