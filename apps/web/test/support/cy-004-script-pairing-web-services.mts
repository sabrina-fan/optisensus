import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Page } from '@playwright/test'
import type { Mp005Simulator } from '../../../api/test/support/mp-005-simulator.mts'
import type { AssetsPlatformStub } from '../../../api/test/support/assets-platform-stub.mts'
import { closeParts, startEditorRuntime, type EditorRuntime } from './editor-web-infra.mts'
import { root } from './identity-fixtures.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
} from './permissions-web-api.mts'
import { configureWebModelBudget } from './model-budget-web-api.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'

const CY004_SCREENSHOT_DIR = resolve(root, '.scratch/delivery/evidence/cy-004')

export type ScriptPairingWebServices = {
  apiBase: string
  webBase: string
  platform: AssetsPlatformStub
  speechSimulator: Mp005Simulator
  email: string
  password: string
  cookie: string
  workspaceId: string
  projectId: string
  namespace: string
  close: () => Promise<void>
}

export function syntheticVideo(seed: number, length = 64): Buffer {
  const bytes = Buffer.alloc(length, (seed + 17) % 251)
  Buffer.from('ftypmp42', 'ascii').copy(bytes, 4)
  bytes.writeUInt32BE(seed >>> 0, 12)
  return bytes
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

const transcriptionModel = 'asr-synthetic-v1'

function seedSpeechProfiles(simulator: Mp005Simulator, namespace: string): void {
  simulator.seedCredential(namespace, {
    alias: 'synth-speech-cred',
    provider: 'http',
    mode: 'encrypted',
    secret: 'synthetic-secret-cy004',
  })
  simulator.seedProfile(namespace, {
    purpose: 'speech.transcribe',
    profileKey: 'speech-a-basic',
    displayName: '合成语音转写',
    modelId: transcriptionModel,
    provider: 'http',
    credentialAlias: 'synth-speech-cred',
    capabilities: ['speech.transcribe'],
    parameters: {
      language: { type: 'enum', enum: ['zh', 'en'], default: 'zh' },
      punctuation: { type: 'boolean', default: true },
    },
  })
  simulator.seedProfile(namespace, {
    purpose: 'speech.transcribe',
    profileKey: 'speech-b-alt',
    displayName: '合成备用转写',
    modelId: 'asr-synthetic-alt',
    provider: 'http',
    credentialAlias: 'synth-speech-cred',
    capabilities: ['speech.transcribe'],
    parameters: {
      language: { type: 'enum', enum: ['en', 'zh'], default: 'en' },
    },
  })
}

function servicesOf(
  runtime: EditorRuntime,
  speechSimulator: Mp005Simulator,
  seed: {
    email: string
    cookie: string
    workspaceId: string
    projectId: string
    namespace: string
  },
): ScriptPairingWebServices {
  let closed = false
  return {
    apiBase: runtime.api.base,
    webBase: runtime.web.base,
    platform: runtime.platform,
    speechSimulator,
    email: seed.email,
    password: permissionPasswords.changed,
    cookie: seed.cookie,
    workspaceId: seed.workspaceId,
    projectId: seed.projectId,
    namespace: seed.namespace,
    close: async () => {
      if (closed) return
      closed = true
      await closeParts(runtime)
    },
  }
}

export async function startScriptPairingWebServices(): Promise<ScriptPairingWebServices> {
  await mkdir(CY004_SCREENSHOT_DIR, { recursive: true })
  const runtime = await startEditorRuntime({
    readGrantTtlSeconds: 600,
    models: true,
    apiLabel: 'CY-004 原片配稿 API',
    batchLabel: 'cy004web',
  })
  try {
    const email = 'web-cy-004-owner@example.test'
    const account = await createSessionAccount(runtime.api.base, email, 'CY-004 原片配稿用户')
    const workspaceId = await createWorkspace(runtime.api.base, email, 'CY-004 原片配稿空间')
    const namespace = await grantEntitlement(runtime.api.base, account.cookie, workspaceId, 'cy')
    const project = await createProject(
      runtime.api.base,
      account.cookie,
      workspaceId,
      'cy',
      'CY-004 原片配稿项目',
    )
    const speechSimulator = runtime.modelsSimulator
    assert.ok(speechSimulator, '应启动 MP-005/MP-006 语音模拟器')
    seedSpeechProfiles(speechSimulator, namespace)
    await configureWebModelBudget(runtime.api.base, account, {
      workbench: 'cy',
      workspaceId,
      model: transcriptionModel,
      operation: 'speech.transcribe',
      taskKind: 'speech',
    })
    return servicesOf(runtime, speechSimulator, {
      email,
      cookie: account.cookie,
      workspaceId,
      projectId: project.id,
      namespace,
    })
  } catch (error) {
    await closeParts(runtime)
    throw error
  }
}

export async function scriptPairingScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(CY004_SCREENSHOT_DIR, { recursive: true })
  await page.screenshot({ path: resolve(CY004_SCREENSHOT_DIR, name), fullPage: true })
}

export type BoardVideoRecord = {
  videoId: string
  fileName: string
  versionId: string
  sha256: string
  byteSize: number
  manuscript: string | null
  pairing: {
    status: string
    scriptId: string | null
    candidates: { scriptId: string; fileName: string; format: string }[]
  }
  draft: {
    status: string
    transcriptionId: string | null
    revision: number
    error: { code: string; message: string; retryable: boolean } | null
    reviewRequired: boolean
    reviewReasons: string[]
    original: { sentenceCount: number; wordCount: number; gapCount: number; reviewRequired: boolean } | null
    corrected: { revision: number; sentences: { index: number; text: string }[] } | null
  } | null
}

export type BoardRecord = {
  videos: BoardVideoRecord[]
  scripts: { scriptId: string; fileName: string; format: string; content: string }[]
  unmatchedScripts: { scriptId: string; fileName: string }[]
}

export async function readPairingBoard(services: ScriptPairingWebServices): Promise<BoardRecord> {
  const path = `/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects/${services.projectId}/script-pairings`
  const response = await fetch(`${services.apiBase}${path}`, {
    headers: { Accept: 'application/json', Cookie: services.cookie },
  })
  assert.equal(response.status, 200, await response.clone().text())
  const payload = (await response.json()) as { status?: string; board?: BoardRecord }
  assert.equal(payload.status, 'ok')
  assert.ok(payload.board, '响应应包含 board')
  return payload.board
}

export function boardVideo(board: BoardRecord, fileName: string): BoardVideoRecord {
  const found = board.videos.find((video) => video.fileName === fileName)
  assert.ok(found, `缺少原片 ${fileName}`)
  return found
}
