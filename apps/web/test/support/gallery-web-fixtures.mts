import type { WebServices } from './identity-web-services.mts'
import {
  authorized,
  expired,
  seedClip,
  seedEntry,
  seedTemplate,
  unauthorized,
  type GalleryClipSeed,
  type GalleryEntrySeed,
  type SeededGalleryClip,
  type SeededGalleryTemplate,
} from './gallery-web-api.mts'
import {
  acceptInvitation,
  createSessionAccount,
  inviteMember,
  type SessionAccount,
} from './permissions-web-api.mts'
import type { WebPermissionData } from './permissions-web-setup.mts'

export type GalleryEntryKey =
  | 'OPUS-001'
  | 'OPUS-002'
  | 'LOCAL-PET-HOOK'
  | 'ADAPTED-001'
  | 'HUB-EXAMPLE'
  | 'UNAUTHORIZED-001'
  | 'EXPIRED-001'

export type GalleryWebData = {
  cy: {
    workspaceId: string
    projectId: string
    clip: SeededGalleryClip
  }
  multi: {
    workspaceId: string
    projectId: string
    clip: SeededGalleryClip
    template: SeededGalleryTemplate
    viewerEmail: string
  }
}

const CORE_ENTRIES: readonly GalleryEntrySeed[] = [
  {
    entryKey: 'OPUS-001',
    library: 'opus',
    name: '原库参考样片',
    family: 'OPUS',
    note: '带原库样片与预览的合成风格',
    coverSource: 'source',
    previewSource: 'source',
    authorization: authorized('LIC-OPUS-001'),
  },
  {
    entryKey: 'OPUS-002',
    library: 'opus',
    name: '合成夏日风格',
    family: 'OPUS',
    note: '用于模板版本更新的合成风格',
    coverSource: 'source',
    previewSource: 'native',
    authorization: authorized('LIC-OPUS-002'),
  },
  {
    entryKey: 'LOCAL-PET-HOOK',
    library: 'local',
    name: '本地示意封面',
    family: 'LOCAL',
    note: '只有示意封面，可绑定风格但不可作参考片',
    coverSource: 'illustration',
    previewSource: null,
    authorization: authorized('LIC-LOCAL-001'),
  },
  {
    entryKey: 'ADAPTED-001',
    library: 'hub',
    kind: 'effect',
    name: '旧版近似演示',
    family: 'HUB',
    note: '旧版近似样片，不可作参考片',
    coverSource: 'illustration',
    previewSource: 'adapted',
    authorization: authorized('LIC-ADAPTED-001'),
  },
  {
    entryKey: 'HUB-EXAMPLE',
    library: 'hub',
    name: '本地演示样片',
    family: 'HUB',
    note: '本地演示样片，不可代替原库参考',
    coverSource: 'hub-example',
    previewSource: 'hub-example',
    authorization: authorized('LIC-HUB-001'),
  },
  {
    entryKey: 'UNAUTHORIZED-001',
    library: 'studio',
    name: '未授权条目',
    family: 'STUDIO',
    note: '未授权，不能引用',
    coverSource: 'source',
    previewSource: 'source',
    authorization: unauthorized(),
  },
  {
    entryKey: 'EXPIRED-001',
    library: 'showreel',
    name: '过期授权条目',
    family: 'SHOWREEL',
    note: '授权已过期，不能引用',
    coverSource: 'source',
    previewSource: 'source',
    authorization: expired('LIC-EXP-001'),
  },
]

const CLIP_SEED: GalleryClipSeed = {
  title: '历史成片甲',
  version: 2,
  authorization: authorized('LIC-CLIP-A'),
}

export const galleryEntryKeys = CORE_ENTRIES.map((entry) => entry.entryKey)

async function seedEntries(services: WebServices, cookie: string, workspaceId: string): Promise<void> {
  for (const entry of CORE_ENTRIES) {
    await seedEntry(services.apiBase, cookie, workspaceId, entry)
  }
}

async function prepareViewer(
  services: WebServices,
  data: WebPermissionData,
  email: string,
): Promise<SessionAccount> {
  const viewer = await createSessionAccount(services.apiBase, email, '合成图鉴只读成员')
  const invitationId = await inviteMember(
    services.apiBase,
    data.accounts.multi.cookie,
    data.workspaces.multi,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(services.apiBase, viewer.cookie, invitationId)
  return viewer
}

export async function prepareGalleryWebData(
  services: WebServices,
  data: WebPermissionData,
): Promise<GalleryWebData> {
  const cyCookie = data.accounts.cy.cookie
  await seedEntries(services, cyCookie, data.workspaces.cy)
  const cyClip = await seedClip(
    services.apiBase,
    cyCookie,
    data.workspaces.cy,
    data.projects.cy.id,
    CLIP_SEED,
  )
  const multiCookie = data.accounts.multi.cookie
  await seedEntries(services, multiCookie, data.workspaces.multi)
  const multiClip = await seedClip(
    services.apiBase,
    multiCookie,
    data.workspaces.multi,
    data.projects.multiCy.id,
    CLIP_SEED,
  )
  const template = await seedTemplate(services.apiBase, multiCookie, data.workspaces.multi, {
    name: '跨区拒绝模板',
    entryId: 'OPUS-001',
  })
  const viewerEmail = 'gallery-viewer@example.test'
  await prepareViewer(services, data, viewerEmail)
  return {
    cy: {
      workspaceId: data.workspaces.cy,
      projectId: data.projects.cy.id,
      clip: cyClip,
    },
    multi: {
      workspaceId: data.workspaces.multi,
      projectId: data.projects.multiCy.id,
      clip: multiClip,
      template,
      viewerEmail,
    },
  }
}

export type GalleryWebContext = {
  services: WebServices
  data: WebPermissionData
  fixtures: GalleryWebData
}
