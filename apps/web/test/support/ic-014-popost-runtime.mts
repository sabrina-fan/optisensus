import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { ApiResult, SessionAccount } from './permissions-web-api.mts'
import {
  acceptInvitation,
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  permissionApiRequest,
} from './permissions-web-api.mts'
import { root } from './identity-fixtures.mts'
import { startWebServices, type WebServices } from './identity-web-services.mts'
import {
  chromiumPathForTests,
  ffmpegPathForTests,
  ffprobePathForTests,
} from '../../../api/test/support/hypit-fixtures.mts'
import { seedLProfile } from '../../../api/test/support/mp-005-l-fixtures.mts'
import {
  makeSyntheticPng,
  makeWav,
  seedPlatformVersion,
  speechAudioFixture,
} from '../../../api/test/support/popost-fixtures.mts'

export const IC014_EMAIL = 'web-ic-014-owner@example.test'
export const IC014_MEMBER_EMAIL = 'web-ic-014-member@example.test'
export const IC014_VIEWER_EMAIL = 'web-ic-014-viewer@example.test'
export const IC014_EVIDENCE_DIR = resolve(root, '.scratch/delivery/evidence/ic-014')

export const IC014_APPROVAL = JSON.stringify({
  'internal-popost': {
    approved: true,
    basis: '内部单组织许可验证批准（合成场景自测）',
    evidenceRef: 'ENG-RIGHTS#popost',
    approvedVersion: '4.6.28-compatible',
    singleOrganization: true,
    internalOnly: true,
  },
})

export type PopostRuntimeMedia = {
  readonly visualVersionId: string
  readonly uploadedAudioVersionId: string
  readonly uploadedWav: Buffer
  readonly synthVersionId: string
  readonly synthWav: Buffer
}

export type PopostRuntime = {
  readonly services: WebServices
  readonly workspaceId: string
  readonly projectId: string
  readonly namespace: string
  readonly owner: SessionAccount
  readonly member: SessionAccount
  readonly viewer: SessionAccount
  readonly media: PopostRuntimeMedia
  close: () => Promise<void>
}

type SeededAccounts = {
  owner: SessionAccount
  member: SessionAccount
  viewer: SessionAccount
  workspaceId: string
  projectId: string
  namespace: string
}

async function inviteRoleAccount(
  apiBase: string,
  owner: SessionAccount,
  workspaceId: string,
  input: { email: string; name: string; role: 'member' | 'viewer' },
): Promise<SessionAccount> {
  const account = await createSessionAccount(apiBase, input.email, input.name)
  const invitationId = await inviteMember(apiBase, owner.cookie, workspaceId, input.email, input.role)
  await acceptInvitation(apiBase, account.cookie, invitationId)
  return account
}

async function seedAccounts(apiBase: string): Promise<SeededAccounts> {
  const owner = await createSessionAccount(apiBase, IC014_EMAIL, 'IC-014 场景渲染主人')
  const workspaceId = await createWorkspace(apiBase, IC014_EMAIL, 'IC-014 场景渲染空间')
  const namespace = await grantEntitlement(apiBase, owner.cookie, workspaceId, 'ic')
  const project = await createProject(apiBase, owner.cookie, workspaceId, 'ic', 'IC-014 场景渲染项目')
  const member = await inviteRoleAccount(apiBase, owner, workspaceId, {
    email: IC014_MEMBER_EMAIL,
    name: 'IC-014 场景渲染成员',
    role: 'member',
  })
  const viewer = await inviteRoleAccount(apiBase, owner, workspaceId, {
    email: IC014_VIEWER_EMAIL,
    name: 'IC-014 场景渲染只读',
    role: 'viewer',
  })
  return { owner, member, viewer, workspaceId, projectId: project.id, namespace }
}

function seedSpeech(services: WebServices, namespace: string): void {
  seedLProfile(services.modelSimulator, namespace, {
    profileKey: 'synthesis-default',
    modelId: 'vendor-l-speech-v1',
    purpose: 'speech.synthesize',
    capabilities: ['speech.synthesize'],
    parameters: {},
  })
}

function seedMedia(services: WebServices, namespace: string): PopostRuntimeMedia {
  const visualVersionId = 'av_ic014_visual'
  const uploadedAudioVersionId = 'av_ic014_voice_upload'
  const synthVersionId = 'av_ic014_synth_audio'
  seedPlatformVersion(services.assets, namespace, {
    versionId: visualVersionId,
    bytes: makeSyntheticPng(360, 640, '合成背景'),
    contentType: 'image/png',
    fileName: 'visual.png',
  })
  const uploadedWav = makeWav({ seconds: 0.8, frequency: 330 })
  seedPlatformVersion(services.assets, namespace, {
    versionId: uploadedAudioVersionId,
    bytes: uploadedWav,
    contentType: 'audio/wav',
    fileName: 'uploaded.wav',
  })
  const synthWav = makeWav({ seconds: 1.8, frequency: 520 })
  seedPlatformVersion(services.assets, namespace, {
    versionId: synthVersionId,
    bytes: synthWav,
    contentType: 'audio/wav',
    fileName: 'synth.wav',
  })
  services.modelSimulator.setSynthesisAudio(speechAudioFixture(synthVersionId, synthWav))
  return { visualVersionId, uploadedAudioVersionId, uploadedWav, synthVersionId, synthWav }
}

function rendererEnv(): Record<string, string> {
  return {
    HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
    OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
    OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    OPTISENSUS_POPOST_APPROVAL: IC014_APPROVAL,
  }
}

export async function setupPopostRuntime(): Promise<PopostRuntime> {
  await mkdir(IC014_EVIDENCE_DIR, { recursive: true })
  let services: WebServices | undefined
  try {
    services = await startWebServices({ apiEnv: rendererEnv() })
    const seeded = await seedAccounts(services.apiBase)
    seedSpeech(services, seeded.namespace)
    const media = seedMedia(services, seeded.namespace)
    return {
      services,
      ...seeded,
      media,
      close: async () => {
        await services?.close().catch(() => undefined)
      },
    }
  } catch (error) {
    await services?.close().catch(() => undefined)
    throw error
  }
}

export function popostApiPath(runtime: PopostRuntime, suffix = ''): string {
  return (
    `/v1/workbench/workspaces/${runtime.workspaceId}/workbenches/ic` +
    `/projects/${runtime.projectId}/popost${suffix}`
  )
}

export function popostApi(
  runtime: PopostRuntime,
  suffix: string,
  options: { method?: string; body?: unknown; cookie?: string } = {},
): Promise<ApiResult> {
  return permissionApiRequest(runtime.services.apiBase, popostApiPath(runtime, suffix), {
    cookie: options.cookie ?? runtime.owner.cookie,
    ...(options.method === undefined ? {} : { method: options.method }),
    ...(options.body === undefined ? {} : { body: options.body }),
  })
}
