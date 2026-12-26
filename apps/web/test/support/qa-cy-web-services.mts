import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { root } from './identity-fixtures.mts'
import {
  permissionApiRequest,
  createProject,
  grantEntitlement,
  type ProjectView,
} from './permissions-web-api.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'
import { ensurePlatformAdminSession } from './platform-admin-web.ts'
import { qaCyModelProfiles } from './qa-cy-local-stack-platform.mts'
import { configureWebModelBudget } from './model-budget-web-api.mts'
import { startLocalStack, type LocalStack } from './qa-cy-local-stack.mts'
import { uploadCyAsset, type UploadedAsset } from './editor-web-infra.mts'

export const qaCyEvidenceDir = resolve(root, '.scratch/delivery/evidence/qa-cy')

type QaCyPlatformControl = {
  url: string
  failNext: (kind: 'writeComplete') => void
}

export type QaCyServices = {
  apiBase: string
  webBase: string
  platform: QaCyPlatformControl
  simulator?: undefined
  modelsSimulator?: undefined
  speechSimulator?: undefined
  email: string
  password: string
  cookie: string
  userId: string
  workspaceId: string
  namespace: string
  allowedOrigins: string[]
  fullStack: LocalStack
  close: () => Promise<Record<string, unknown>>
}

export type QaProject = ProjectView & { sourceAssetId?: string; sourceVersionId?: string }

export async function qaApi(
  services: Pick<QaCyServices, 'apiBase' | 'cookie'>,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown>; text: string }> {
  const response = await fetch(`${services.apiBase}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      Cookie: services.cookie,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  let parsed: unknown = {}
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = {}
  }
  const record =
    typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  return { status: response.status, body: record, text }
}

async function adminApi(
  stack: LocalStack,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown>; text: string; cookies: string[] }> {
  const session = await ensurePlatformAdminSession(stack.apiBase, stack.secrets.adminToken)
  const response = await fetch(`${stack.apiBase}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      Cookie: session.cookie,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  let parsed: unknown = {}
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = {}
  }
  const record =
    typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  return { status: response.status, body: record, text, cookies: response.headers.getSetCookie() }
}

function sessionCookie(cookies: readonly string[]): string {
  const raw = cookies.find((value) => value.startsWith('better-auth.session_token='))
  assert.ok(raw, `响应应设置 Better Auth 会话 Cookie: ${cookies.join(' | ')}`)
  return raw.split(';', 1)[0]!
}

async function createLocalAccount(
  stack: LocalStack,
  email: string,
  name: string,
): Promise<{ email: string; userId: string; cookie: string }> {
  const created = await adminApi(stack, 'POST', '/v1/admin/users', {
    email,
    name,
    password: permissionPasswords.initial,
  })
  assert.equal(created.status, 201, `创建本地账号失败: ${created.text}`)
  const userId = (created.body.user as { id: string }).id
  const first = await permissionApiRequest(stack.apiBase, '/api/auth/sign-in/email', {
    method: 'POST',
    body: { email, password: permissionPasswords.initial },
  })
  assert.equal(first.status, 200, `首次登录失败: ${first.text}`)
  const firstCookie = sessionCookie(first.cookies)
  const changed = await permissionApiRequest(stack.apiBase, '/api/auth/change-password', {
    method: 'POST',
    cookie: firstCookie,
    body: {
      currentPassword: permissionPasswords.initial,
      newPassword: permissionPasswords.changed,
    },
  })
  assert.equal(changed.status, 200, `修改合成账号密码失败: ${changed.text}`)
  const second = await permissionApiRequest(stack.apiBase, '/api/auth/sign-in/email', {
    method: 'POST',
    body: { email, password: permissionPasswords.changed },
  })
  assert.equal(second.status, 200, `二次登录失败: ${second.text}`)
  return { email, userId, cookie: sessionCookie(second.cookies) }
}

async function createLocalWorkspace(stack: LocalStack, ownerEmail: string, name: string): Promise<string> {
  const created = await adminApi(stack, 'POST', '/v1/admin/workspaces', {
    name,
    ownerEmail,
  })
  assert.equal(created.status, 201, `创建本地空间失败: ${created.text}`)
  return (created.body.workspace as { id: string }).id
}

async function seedModelBudgets(
  apiBase: string,
  account: { cookie: string; userId: string },
  workspaceId: string,
): Promise<void> {
  for (const { modelId, purpose } of qaCyModelProfiles()) {
    await configureWebModelBudget(apiBase, account, {
      workspaceId,
      workbench: 'cy',
      model: modelId,
      operation: purpose,
      taskKind:
        purpose === 'speech.transcribe'
          ? 'speech'
          : purpose === 'book.free'
            ? 'book_free'
            : 'model_invocation',
      // 中台模型按真实回执计量。compute_ms 属于媒体执行器，不能以端到端延时替代。
      terms:
        purpose === 'book.free'
          ? [
              { unit: 'provider_fee_micros', estimateAmount: 2400 },
              { unit: 'total_tokens', estimateAmount: 100 },
            ]
          : [{ unit: 'provider_fee_micros', estimateAmount: 100 }],
    })
  }
}

export async function startQaCyServices(label = 'QA-CY 验收'): Promise<QaCyServices> {
  await mkdir(qaCyEvidenceDir, { recursive: true })
  const stack = await startLocalStack({ label })
  try {
    const email = 'qa-cy-owner@example.test'
    const account = await createLocalAccount(stack, email, 'QA-CY 独立验收用户')
    const workspaceId = await createLocalWorkspace(stack, email, 'QA-CY 独立验收空间')
    const namespace = await grantEntitlement(stack.apiBase, account.cookie, workspaceId, 'cy')
    await seedModelBudgets(stack.apiBase, account, workspaceId)
    const allowedOrigins = [
      new URL(stack.platformApiBase).origin,
      new URL(stack.tlsProxyBase).origin,
      new URL(stack.apiBase).origin,
    ]
    const platform: QaCyPlatformControl = {
      url: stack.tlsProxyBase,
      failNext: (kind) => {
        if (kind === 'writeComplete') stack.failNextWriteComplete()
      },
    }
    return {
      apiBase: stack.apiBase,
      webBase: stack.webBase,
      platform,
      email,
      password: permissionPasswords.changed,
      cookie: account.cookie,
      userId: account.userId,
      workspaceId,
      namespace,
      allowedOrigins,
      fullStack: stack,
      close: async () => await stack.stop(),
    }
  } catch (error) {
    await stack.stop().catch(() => undefined)
    throw error
  }
}

export async function qaCreateProject(services: QaCyServices, name: string): Promise<QaProject> {
  return createProject(services.apiBase, services.cookie, services.workspaceId, 'cy', name)
}

export async function qaUploadAsset(
  services: QaCyServices,
  projectId: string,
  input: {
    bytes: Buffer
    fileName: string
    contentType: string
    name: string
    category: string
    purpose: string
  },
): Promise<UploadedAsset> {
  return uploadCyAsset(services.apiBase, services.cookie, services.workspaceId, projectId, input)
}

export async function qaUploadVideoAsset(
  services: QaCyServices,
  projectId: string,
  bytes: Buffer,
  fileName: string,
  _dimensions: { width: number; height: number; fps: number; durationMs: number },
): Promise<UploadedAsset> {
  return qaUploadAsset(services, projectId, {
    bytes,
    fileName,
    contentType: 'video/mp4',
    name: `${fileName} 合成视频`,
    category: 'video',
    purpose: 'source',
  })
}
