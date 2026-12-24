import assert from 'node:assert/strict'
import type { WebServices } from './identity-web-services.mts'
import { permissionApiRequest } from './permissions-web-api.mts'

export const GALLERY_FUTURE = '2030-01-01T00:00:00.000Z'
export const GALLERY_PAST = '2020-01-01T00:00:00.000Z'

export type GalleryAuthorizationBody = {
  status: 'authorized' | 'unauthorized' | 'expired'
  scope: string
  licenseId: string | null
  expiresAt: string | null
}

export type GalleryEntrySeed = {
  entryKey: string
  library: string
  kind?: 'style' | 'effect'
  name: string
  family: string
  note: string
  coverSource: string
  previewSource: string | null
  authorization: GalleryAuthorizationBody
}

export type GalleryClipSeed = {
  title: string
  version: number
  authorization: GalleryAuthorizationBody
}

export type SeededGalleryClip = {
  clipId: string
  title: string
  version: number
}

export type SeededGalleryTemplate = {
  templateId: string
  version: number
  name: string
}

export function authorized(licenseId: string, expiresAt = GALLERY_FUTURE): GalleryAuthorizationBody {
  return { status: 'authorized', scope: '合成图鉴授权范围', licenseId, expiresAt }
}

export function unauthorized(scope = '合成未授权范围'): GalleryAuthorizationBody {
  return { status: 'unauthorized', scope, licenseId: null, expiresAt: null }
}

export function expired(licenseId: string, scope = '合成过期授权范围'): GalleryAuthorizationBody {
  return { status: 'expired', scope, licenseId, expiresAt: GALLERY_PAST }
}

export function galleryApiPath(workspaceId: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/cy/gallery`
}

export function galleryProjectApiPath(workspaceId: string, projectId: string): string {
  return `${galleryApiPath(workspaceId)}/projects/${projectId}`
}

export async function seedEntry(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  entry: GalleryEntrySeed,
): Promise<void> {
  const response = await permissionApiRequest(apiBase, `${galleryApiPath(workspaceId)}/entries`, {
    method: 'POST',
    cookie,
    body: { ...entry, kind: entry.kind ?? 'style' },
  })
  assert.equal(response.status, 201, `登记图鉴条目失败: ${response.status} ${response.text}`)
}

export async function seedClip(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  projectId: string,
  clip: GalleryClipSeed,
): Promise<SeededGalleryClip> {
  const response = await permissionApiRequest(
    apiBase,
    `${galleryProjectApiPath(workspaceId, projectId)}/history-clips`,
    { method: 'POST', cookie, body: clip },
  )
  assert.equal(response.status, 201, `登记历史成片失败: ${response.status} ${response.text}`)
  const created = response.body.clip as SeededGalleryClip
  return { clipId: created.clipId, title: created.title, version: created.version }
}

export async function seedTemplate(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  input: { name: string; entryId: string },
): Promise<SeededGalleryTemplate> {
  const response = await permissionApiRequest(apiBase, `${galleryApiPath(workspaceId)}/templates`, {
    method: 'POST',
    cookie,
    body: input,
  })
  assert.equal(response.status, 201, `登记风格模板失败: ${response.status} ${response.text}`)
  const template = response.body.template as SeededGalleryTemplate
  return { templateId: template.templateId, version: template.version, name: template.name }
}

export async function listTasksViaApi(
  services: WebServices,
  cookie: string,
  workspaceId: string,
  projectId: string,
): Promise<{ taskId: string; templateVersion: number }[]> {
  const response = await permissionApiRequest(
    services.apiBase,
    `${galleryProjectApiPath(workspaceId, projectId)}/tasks`,
    { cookie },
  )
  assert.equal(response.status, 200, `读取任务列表失败: ${response.status} ${response.text}`)
  return response.body.tasks as { taskId: string; templateVersion: number }[]
}
