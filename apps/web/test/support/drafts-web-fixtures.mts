import type { WebServices } from './identity-web-services.mts'
import {
  acceptInvitation,
  createProject,
  createSessionAccount,
  inviteMember,
} from './permissions-web-api.mts'
import type { WebPermissionData } from './permissions-web-setup.mts'
import { uploadDraftWebAsset, type DraftWebAsset } from './drafts-web-api.mts'

export type DraftWebData = {
  workspaceId: string
  workbench: 'cy'
  mainProjectId: string
  pendingProjectId: string
  assets: {
    active: DraftWebAsset
    pendingDelete: DraftWebAsset
    replacement: DraftWebAsset
  }
  viewerEmail: string
}

export type DraftWebContext = {
  services: WebServices
  data: WebPermissionData
  drafts: DraftWebData
}

async function prepareViewer(services: WebServices, data: WebPermissionData, email: string): Promise<void> {
  const viewer = await createSessionAccount(services.apiBase, email, '合成草稿只读成员')
  const invitationId = await inviteMember(
    services.apiBase,
    data.accounts.cy.cookie,
    data.workspaces.cy,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(services.apiBase, viewer.cookie, invitationId)
}

export async function prepareDraftWebData(
  services: WebServices,
  data: WebPermissionData,
): Promise<DraftWebData> {
  const workspaceId = data.workspaces.cy
  const cookie = data.accounts.cy.cookie
  const mainProjectId = data.projects.cy.id
  const target = { workspaceId, workbench: 'cy', projectId: mainProjectId }
  const active = await uploadDraftWebAsset(services, cookie, target, { seed: 71, name: '草稿素材甲' })
  const pendingDelete = await uploadDraftWebAsset(services, cookie, target, {
    seed: 72,
    name: '待删除素材',
  })
  const replacement = await uploadDraftWebAsset(services, cookie, target, {
    seed: 73,
    name: '替换素材',
  })
  const pending = await createProject(services.apiBase, cookie, workspaceId, 'cy', '草稿补登项目')
  const viewerEmail = 'draft-viewer@example.test'
  await prepareViewer(services, data, viewerEmail)
  return {
    workspaceId,
    workbench: 'cy',
    mainProjectId,
    pendingProjectId: pending.id,
    assets: { active, pendingDelete, replacement },
    viewerEmail,
  }
}
