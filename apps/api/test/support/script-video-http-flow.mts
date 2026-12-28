import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { TestSpace } from '@optisensus/database'
import type { SimParameterField } from './mp-005-simulator-types.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { ApiResponse } from './identity-http-client.mts'
import { createApiClient } from './identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './identity-http-fixtures.mts'
import { seedLProfile } from './mp-005-l-fixtures.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  type PermissionContext,
} from './permissions-http-flow.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'
import type { WorkbenchRole } from '../../src/access-policy.ts'

export const SCRIPTS_TWO = [
  '场景：办公室收箱子\n竖屏 8 秒\n女1 把笔记本放进纸箱。\n女2：你就这么走了？',
  '场景：客厅遛狗\n横屏 12 秒\n傍晚，小狗叼着牵引绳转圈。\n主人：走，我们去散步。',
].join('\n\n---\n\n')

export type ScriptVideoTarget = {
  group: SyntheticGroup
  project: ProjectIdentity
}

export function scriptVideoContextOf(input: {
  base: string
  space: TestSpace
  output: () => string
}): PermissionContext {
  return {
    client: createApiClient(input.base),
    authUrl: input.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: input.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: input.output,
    adminToken,
    sessionSecret,
    privatePem,
  }
}

export function scriptVideoContext(env: ApiHttpTestEnvironment): PermissionContext {
  return scriptVideoContextOf({
    base: env.base,
    space: env.space,
    output: () => env.running.output(),
  })
}

function scriptVideoPath(
  group: SyntheticGroup,
  projectId: string,
  suffix = '',
  workbench: SyntheticGroup['workbench'] = group.workbench,
): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${workbench}/projects/${projectId}/script-videos${suffix}`
}

export function scriptVideoRequest(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  method: 'GET' | 'POST' | 'PATCH',
  suffix = '',
  ...extra: [body?: unknown, cookie?: string, workbench?: SyntheticGroup['workbench']]
): Promise<ApiResponse> {
  const [body, cookie = target.group.account.cookie, workbench] = extra
  return ctx.client.request(scriptVideoPath(target.group, target.project.id, suffix, workbench), {
    method,
    cookie,
    ...(body === undefined ? {} : { body }),
  })
}

export async function createScriptVideoTarget(
  ctx: PermissionContext,
  label: string,
): Promise<ScriptVideoTarget> {
  const group = await createSyntheticGroup(ctx, `sv-${label}`, 'ic')
  const project = await createNamedProject(ctx, group, `脚本视频 ${label}`)
  return { group, project }
}

export async function addScriptVideoMember(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  label: string,
  role: WorkbenchRole,
): Promise<string> {
  const email = `sv-${label}-${role}@example.test`
  const account = await createActiveAccount(ctx, email, `SV ${label} ${role}`)
  const invitationId = await inviteMember(
    ctx,
    target.group.account.cookie,
    target.group.workspaceId,
    email,
    role,
  )
  await acceptInvitation(ctx, account.cookie, invitationId)
  return account.cookie
}

export function seedScriptVideoProfile(
  simulator: Mp005Simulator,
  ns: string,
  input: {
    profileKey: string
    modelId: string
    purpose: 'script.storyboard' | 'media.generate'
    parameters?: Record<string, SimParameterField>
  },
): void {
  const mediaGenerate = input.purpose === 'media.generate'
  seedLProfile(simulator, ns, {
    profileKey: input.profileKey,
    modelId: input.modelId,
    purpose: input.purpose,
    parameters:
      input.parameters ??
      (mediaGenerate
        ? {
            prompt: { type: 'string', minLength: 1 },
            aspectRatio: { type: 'enum', enum: ['16:9', '9:16'] },
            durationSec: { type: 'integer', min: 4, max: 30 },
            generateAudio: { type: 'boolean' },
          }
        : {}),
    capabilities: mediaGenerate ? ['media.generate', 'generation.video'] : [input.purpose],
    ...(mediaGenerate
      ? {
          generation: {
            kinds: ['video'],
            aspectRatios: ['16:9', '9:16'],
            maxCount: 2,
            referenceRoles: ['reference'],
            maxReferences: 4,
            workflows: [],
            resolutions: [],
          },
        }
      : {}),
  })
}

export function seedScriptVideoModels(simulator: Mp005Simulator, target: ScriptVideoTarget): void {
  seedScriptVideoProfile(simulator, target.group.namespace, {
    profileKey: 'storyboard-default',
    modelId: 'vendor-l-storyboard-v1',
    purpose: 'script.storyboard',
  })
  seedScriptVideoProfile(simulator, target.group.namespace, {
    profileKey: 'video-default',
    modelId: 'vendor-l-video-v1',
    purpose: 'media.generate',
  })
}

export function bodyOf<T = Record<string, unknown>>(response: ApiResponse, status: number): T {
  assert.equal(response.status, status, response.text)
  return response.body as T
}

export function errorOf(response: ApiResponse, status: number, code: string): void {
  assert.equal(response.status, status, response.text)
  const body = response.body as { code?: unknown; message?: unknown }
  assert.equal(body.code, code)
  assert.equal(typeof body.message, 'string')
}

export type ExampleDetail = {
  exampleId: string
  digest: string
  rows: { itemKey: string }[]
  scriptsText: string
  preview: ScriptPreview
}

export function twoRowSettings() {
  return [
    { ratio: '9:16', seconds: 8 },
    { ratio: '16:9', seconds: 12 },
  ]
}

export type ScriptPreview = {
  nodeCount: number
  edgeCount: number
  nodes: {
    id: string
    kind: string
    role: string
    title: string
    content: string
    metadata: Record<string, unknown>
  }[]
  edges: { id: string; from: string; to: string; referenceOrder: number }[]
  rows: { itemKey: string; ratio: string; seconds: number; secondsValid: boolean; warning: string | null }[]
  settings: Record<string, unknown>
  canCreate: boolean
}

export type ScriptTaskView = {
  taskId: string
  version: number
  kind: 'storyboard' | 'video'
  itemKey: string
  status: 'pending' | 'succeeded' | 'failed'
  attempt: number
  profileKey: string
  invocationId: string | null
  result: Record<string, unknown>
  errorCode: string | null
}

export type ScriptRenderView = {
  renderId: string
  version: number
  requestKey: string
  status: 'pending' | 'succeeded' | 'failed'
  attempt: number
  recipeDigest: string
  outputVersionId: string | null
  outputSha256: string | null
  outputBytes: number | null
  fileName: string | null
  manifest: Record<string, unknown>
  archiveId: string | null
  errorCode: string | null
  playback?: { url: string; method: string; versionId: string; purpose: string; expiresAt: string }
}

export type ScriptDetail = {
  copy: {
    copyId: string
    name: string
    sourceExampleId: string | null
    latestVersion: number
  }
  version: {
    version: number
    name: string
    snapshotDigest: string
    rows: { itemKey: string; ratio: string; seconds: number; title: string; text: string }[]
    settings: Record<string, unknown>
  }
  versions: { version: number; name: string; snapshotDigest: string }[]
  scriptsText: string
  preview: ScriptPreview
  tasks: ScriptTaskView[]
  renders: ScriptRenderView[]
}
