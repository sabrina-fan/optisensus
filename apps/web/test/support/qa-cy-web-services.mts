import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { root } from './identity-fixtures.mts'
import {
  createSessionAccount,
  createWorkspace,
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
    await ensurePlatformAdminSession(stack.apiBase, stack.secrets.adminToken)
    const account = await createSessionAccount(stack.apiBase, email, 'QA-CY 独立验收用户')
    const workspaceId = await createWorkspace(stack.apiBase, email, 'QA-CY 独立验收空间')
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
