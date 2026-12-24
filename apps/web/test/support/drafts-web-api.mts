import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { WebServices } from './identity-web-services.mts'
import { permissionApiRequest } from './permissions-web-api.mts'

export type DraftWebAsset = {
  assetId: string
  versionId: string
  name: string
  bytes: Buffer
}

type DraftWorkbenchProject = {
  workspaceId: string
  workbench: string
  projectId: string
}

export function draftApiPath(input: DraftWorkbenchProject): string {
  return `/v1/workbench/workspaces/${input.workspaceId}/workbenches/${input.workbench}/projects/${input.projectId}/drafts`
}

function assetsApiPath(input: DraftWorkbenchProject): string {
  return `/v1/workbench/workspaces/${input.workspaceId}/workbenches/${input.workbench}/projects/${input.projectId}/assets`
}

function syntheticPngBytes(seed: number): Buffer {
  const bytes = Buffer.alloc(20, seed % 241)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0)
  bytes.writeUInt32BE(seed, 8)
  return bytes
}

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

async function putSinglePart(url: string, partNumber: number, bytes: Buffer): Promise<void> {
  const separator = url.includes('?') ? '&' : '?'
  const uploaded = await fetch(`${url}${separator}partNumber=${partNumber}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/png' },
    body: bytes as unknown as BodyInit,
  })
  assert.equal(uploaded.status, 200, `上传分片失败: ${await uploaded.text()}`)
}

async function uploadParts(url: string, bytes: Buffer, partSizeBytes: number): Promise<void> {
  for (let offset = 0, partNumber = 1; offset < bytes.length; offset += partSizeBytes, partNumber += 1) {
    await putSinglePart(url, partNumber, bytes.subarray(offset, offset + partSizeBytes))
  }
}

export async function uploadDraftWebAsset(
  services: WebServices,
  cookie: string,
  target: DraftWorkbenchProject,
  input: { seed: number; name: string },
): Promise<DraftWebAsset> {
  const bytes = syntheticPngBytes(input.seed)
  const started = await permissionApiRequest(services.apiBase, `${assetsApiPath(target)}/uploads`, {
    method: 'POST',
    cookie,
    body: { fileName: `${input.name}.png`, contentType: 'image/png', byteSize: bytes.length },
  })
  assert.equal(started.status, 201, `创建上传失败: ${started.text}`)
  const upload = started.body.upload as {
    uploadId: string
    partSizeBytes: number
    uploadGrant: { url: string }
  }
  await uploadParts(upload.uploadGrant.url, bytes, upload.partSizeBytes)
  const completed = await permissionApiRequest(
    services.apiBase,
    `${assetsApiPath(target)}/uploads/${upload.uploadId}/complete`,
    {
      method: 'POST',
      cookie,
      body: {
        sha256: sha256Hex(bytes),
        name: input.name,
        category: 'image',
        purpose: 'reference',
      },
    },
  )
  assert.equal(completed.status, 201, `完成上传失败: ${completed.text}`)
  const asset = completed.body.asset as { id: string }
  const version = completed.body.version as { versionId: string }
  return { assetId: asset.id, versionId: version.versionId, name: input.name, bytes }
}

export async function createPendingDraftViaApi(
  services: WebServices,
  cookie: string,
  target: DraftWorkbenchProject,
  input: { assetId: string; title: string; text: string },
): Promise<{ draftId: string; referenceId: string }> {
  services.assets.failNext('hold')
  const created = await permissionApiRequest(services.apiBase, draftApiPath(target), {
    method: 'POST',
    cookie,
    body: {
      title: input.title,
      text: input.text,
      references: [{ assetId: input.assetId }],
    },
  })
  assert.equal(created.status, 201, `创建离线待确认草稿失败: ${created.text}`)
  const draft = created.body.draft as {
    draftId: string
    references: { referenceId: string; state: string }[]
  }
  assert.equal(draft.references[0]?.state, 'pending_hold')
  return { draftId: draft.draftId, referenceId: draft.references[0]!.referenceId }
}
