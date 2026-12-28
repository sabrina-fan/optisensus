import { videoPrice, videoBudget } from '../../../api/test/support/ic-video-price.mts'
import assert from 'node:assert/strict'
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
import { configureWebModelBudget } from './model-budget-web-api.mts'
import { root } from './identity-fixtures.mts'
import { startWebServices, type WebServices } from './identity-web-services.mts'
import {
  chromiumPathForTests,
  ffmpegPathForTests,
  ffprobePathForTests,
} from '../../../api/test/support/hypit-fixtures.mts'
import { seedScriptVideoProfile } from '../../../api/test/support/script-video-http-flow.mts'

export const IC017_EMAIL = 'web-ic-017-owner@example.test'
export const IC017_MEMBER_EMAIL = 'web-ic-017-member@example.test'
export const IC017_VIEWER_EMAIL = 'web-ic-017-viewer@example.test'
export const IC017_EVIDENCE_DIR = resolve(
  root,
  process.env.IC017_EVIDENCE_DIR ?? '.scratch/delivery/evidence/ic-017',
)
export const IC017_SCRIPTS_TWO = [
  '场景：办公室收箱子\n竖屏 8 秒\n女1 把笔记本放进纸箱。\n女2：你就这么走了？',
  '场景：客厅遛狗\n横屏 12 秒\n傍晚，小狗叼着牵引绳转圈。\n主人：走，我们去散步。',
].join('\n\n---\n\n')

export type ScriptVideoRuntime = {
  readonly services: WebServices
  readonly workspaceId: string
  readonly projectId: string
  readonly namespace: string
  readonly owner: SessionAccount
  readonly member: SessionAccount
  readonly viewer: SessionAccount
  close: () => Promise<void>
}

export type ExampleView = {
  exampleId: string
  digest: string
  scriptsText: string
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
  const owner = await createSessionAccount(apiBase, IC017_EMAIL, 'IC-017 脚本视频主人')
  const workspaceId = await createWorkspace(apiBase, IC017_EMAIL, 'IC-017 脚本视频空间')
  const namespace = await grantEntitlement(apiBase, owner.cookie, workspaceId, 'ic')
  const project = await createProject(apiBase, owner.cookie, workspaceId, 'ic', 'IC-017 脚本视频项目')
  const member = await inviteRoleAccount(apiBase, owner, workspaceId, {
    email: IC017_MEMBER_EMAIL,
    name: 'IC-017 脚本视频成员',
    role: 'member',
  })
  const viewer = await inviteRoleAccount(apiBase, owner, workspaceId, {
    email: IC017_VIEWER_EMAIL,
    name: 'IC-017 脚本视频只读',
    role: 'viewer',
  })
  return { owner, member, viewer, workspaceId, projectId: project.id, namespace }
}

async function seedProfiles(services: WebServices, seeded: SeededAccounts): Promise<void> {
  const { namespace } = seeded
  const profiles = [
    {
      profileKey: 'storyboard-default',
      modelId: 'vendor-l-storyboard-v1',
      purpose: 'script.storyboard',
    },
    {
      profileKey: 'video-default',
      modelId: 'vendor-l-video-v1',
      purpose: 'media.generate',
    },
  ] as const
  videoPrice(services.modelSimulator, 'video-default')
  for (const profile of profiles) {
    seedScriptVideoProfile(services.modelSimulator, namespace, profile)
    await configureWebModelBudget(services.apiBase, seeded.owner, {
      workspaceId: seeded.workspaceId,
      workbench: 'ic',
      model: profile.modelId,
      operation: profile.purpose,
      ...(profile.purpose === 'media.generate' && videoBudget),
    })
  }
}

function rendererEnv(): Record<string, string> {
  return {
    NODE_ENV: 'test',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
    HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
    OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
    OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
  }
}

export async function setupScriptVideoRuntime(): Promise<ScriptVideoRuntime> {
  await mkdir(IC017_EVIDENCE_DIR, { recursive: true })
  let services: WebServices | undefined
  try {
    services = await startWebServices({ apiEnv: rendererEnv() })
    const seeded = await seedAccounts(services.apiBase)
    await seedProfiles(services, seeded)
    return {
      services,
      ...seeded,
      close: async () => {
        await services?.close().catch(() => undefined)
      },
    }
  } catch (error) {
    await services?.close().catch(() => undefined)
    throw error
  }
}

export function scriptVideoApiPath(runtime: ScriptVideoRuntime, suffix = ''): string {
  return (
    `/v1/workbench/workspaces/${runtime.workspaceId}/workbenches/ic` +
    `/projects/${runtime.projectId}/script-videos${suffix}`
  )
}

export function scriptVideoApi(
  runtime: ScriptVideoRuntime,
  suffix: string,
  options: { method?: string; body?: unknown; cookie?: string } = {},
): Promise<ApiResult> {
  return permissionApiRequest(runtime.services.apiBase, scriptVideoApiPath(runtime, suffix), {
    cookie: options.cookie ?? runtime.owner.cookie,
    ...(options.method === undefined ? {} : { method: options.method }),
    ...(options.body === undefined ? {} : { body: options.body }),
  })
}

export async function fetchExampleView(runtime: ScriptVideoRuntime): Promise<ExampleView> {
  const response = await scriptVideoApi(runtime, '/examples/pet-four-scripts')
  assert.equal(response.status, 200, response.text)
  const example = response.body.example as ExampleView | undefined
  assert.ok(example)
  return example
}

export async function createCopyThroughApi(
  runtime: ScriptVideoRuntime,
  input: {
    requestKey: string
    name: string
    sourceExampleId?: string
    scriptsText?: string
    rowSettings?: unknown[]
  },
): Promise<{ copy: { copyId: string; latestVersion: number }; version: { snapshotDigest: string } }> {
  const response = await scriptVideoApi(runtime, '', {
    method: 'POST',
    body: {
      requestKey: input.requestKey,
      name: input.name,
      ...(input.sourceExampleId === undefined ? {} : { sourceExampleId: input.sourceExampleId }),
      ...(input.scriptsText === undefined ? {} : { scriptsText: input.scriptsText }),
      ...(input.rowSettings === undefined ? {} : { rowSettings: input.rowSettings }),
      settings: { aiStoryboard: false, autoGenerate: false },
    },
  })
  assert.equal(response.status, 201, response.text)
  return response.body as {
    copy: { copyId: string; latestVersion: number }
    version: { snapshotDigest: string }
  }
}
