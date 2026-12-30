import { sessionAccountKey } from '../lib/workbench-session-identity.ts'
import { ok, root, target } from './business-ic-canvas-offline.mts'
import {
  historyAccount,
  historyActor,
  historyProject,
  projectAccess,
  voiceProfiles,
} from './business-ic-history-voice-fixtures.mts'
import type { HistoryHttp } from './business-ic-history-voice-history.mts'

type SharedState = { state: 'active' | 'revoked' }

function sharedFixture() {
  const scope = { ...target, accountKey: sessionAccountKey('alice') }
  const source = { assetId: 'a', versionId: 'v1', enrollmentProfileKey: 'enroll' }
  const order = { synthesisProfileKey: 'clone', text: '新稿', rate: 1.3, idempotencyKey: 'original-key' }
  const base = historyProject + '/speech/voice-clones/'
  const assets = historyProject + '/assets'
  const sample = {
    id: 'a',
    name: '合成',
    projectId: 'foreign',
    status: 'active',
    canWrite: true,
    category: 'audio',
    currentVersion: { versionId: 'v2', contentType: 'audio/wav' },
  }
  return {
    scope,
    source,
    selection: { scope, source },
    order,
    base,
    assets,
    sample,
    profiles: voiceProfiles(),
  }
}

function replySharedBase(path: string, data: ReturnType<typeof sharedFixture>, state: SharedState) {
  if (path === historyAccount) return ok(historyActor)
  if (path === root + '/projects') return ok(projectAccess())
  if (path === data.assets) return ok({ assets: [data.sample] })
  if (path === root + '/models/capabilities') return ok({ profiles: data.profiles })
  if (path === data.base + 'refresh') return ok({ voice: { state: 'ready', revision: 1 } })
  if (path === data.base + 'recover')
    return ok({
      synthesis: {
        synthesisId: 'wrong',
        purpose: 'speech.synthesize',
        voice: 'clone:one',
        profileKey: 'clone',
        rate: 1.3,
        text: '新稿',
        status: 'synthesizing',
      },
    })
  if (path !== data.assets + '/a') return undefined
  return ok({
    asset: {
      ...data.sample,
      reference: {
        assetId: 'a',
        versionId: 'v1',
        state: state.state,
        projectId: target.projectId,
      },
      versions: [data.sample.currentVersion, { versionId: 'v1', versionNumber: 1, contentType: 'audio/wav' }],
    },
  })
}

export function createVoiceSharedHarness(http: HistoryHttp) {
  const data = sharedFixture()
  const state: SharedState = { state: 'active' }
  http.reply = (path) => {
    const response = replySharedBase(path, data, state)
    if (!response) throw Error(path)
    return response
  }
  return {
    ...data,
    revoke() {
      state.state = 'revoked'
    },
  }
}
