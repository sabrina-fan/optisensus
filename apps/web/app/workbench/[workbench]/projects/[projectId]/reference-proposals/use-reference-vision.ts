'use client'

import { useEffect, useState } from 'react'
import { fetchModelCapabilities } from '../../../../../../lib/model-settings-client.ts'
import type { ModelCapability } from '../../../../../../lib/model-settings-types.ts'
import type { ReferenceVideoAsset } from '../../../../../../lib/reference-proposal-types.ts'
import { referenceAssetKey } from '../../../../../../lib/reference-proposal-model.ts'
import { currentCyActor, cyAttempt } from '../../../../../../lib/cy-attempt.ts'
import {
  ReferenceProposalApiError,
  referenceErrorText,
  visionRequest,
} from '../../../../../../lib/reference-proposal-client.ts'
import { asRecord } from '../../../../../../lib/identity-client.ts'
import { useReferenceRequestControl, type ReferenceRequestControl } from './reference-request-control.ts'

type Motion = {
  from: number
  to: number
  path: string
  easing: string
  transition: string
  adaptation: string
}
type Source = { assetId: string; versionId: string }
export type Session = {
  id: string
  parentId: string | null
  createdAt: string
  profileKey: string
  configVersion: number
  script: string
  video: Source
  reference: Source & { startSeconds: number; endSeconds: number }
  referenceTimes: number[]
  invocationIds: string[]
  analysis: { composition: string; typography: string; palette: string; material: string; motions: Motion[] }
}
function present(value: unknown) {
  return typeof value === 'string' && !!value.trim()
}
function validSource(value: unknown) {
  const source = asRecord(value)
  return source && present(source.assetId) && present(source.versionId)
}
function validMotion(value: unknown) {
  const row = asRecord(value)
  return (
    row &&
    Number.isFinite(row.from) &&
    Number.isFinite(row.to) &&
    [row.path, row.easing, row.transition, row.adaptation].every(present)
  )
}
function validAnalysis(value: unknown) {
  const a = asRecord(value)
  return (
    a &&
    [a.composition, a.typography, a.palette, a.material].every(present) &&
    Array.isArray(a.motions) &&
    a.motions.length >= 2 &&
    a.motions.every(validMotion)
  )
}
function parseSession(value: unknown): Session {
  const s = asRecord(value)
  if (
    !s ||
    !present(s.id) ||
    !present(s.profileKey) ||
    typeof s.script !== 'string' ||
    !validSource(s.video) ||
    !validSource(s.reference) ||
    !validAnalysis(s.analysis)
  )
    throw new Error('图文研究结果不完整')
  validateEvidence(s)
  return s as Session
}

const blank = { video: '', reference: '', start: '0', end: '', script: '', profileKey: '', ack: false }
function restored(s: Session) {
  return {
    video: referenceAssetKey(s.video),
    reference: referenceAssetKey(s.reference),
    start: String(s.reference.startSeconds),
    end: String(s.reference.endSeconds),
    script: s.script,
    profileKey: s.profileKey,
    ack: false,
  }
}
function choose(assets: ReferenceVideoAsset[], key: string) {
  const found = assets.find((a) => referenceAssetKey(a) === key)
  return found ? { assetId: found.assetId, versionId: found.versionId } : null
}

function useStudies(base: string, modelsBase: string, control: ReferenceRequestControl) {
  const [actor, setActor] = useState('')
  const [draft, setDraft] = useState(blank)
  const [sessions, setSessions] = useState<Session[]>([])
  const [selected, setSelected] = useState<Session | null>(null)
  const [models, setModels] = useState<ModelCapability[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    const token = control.nextSequence()
    setBusy(true)
    setActor('')
    setSelected(null)
    setDraft(blank)
    setSessions([])
    setModels([])
    setError('')
    Promise.all([
      fetchModelCapabilities(modelsBase, 'text.generate').catch(() => []),
      visionRequest(base, ''),
      currentCyActor(),
    ])
      .then(([profiles, history, user]) => {
        if (!active || !control.isLatestSequence(token)) return
        if (!Array.isArray(history.sessions)) throw new Error('历史记录响应异常')
        const entries = history.sessions.map(parseSession)
        setActor(user)
        setModels(profiles.filter(eligibleStudyModel))
        setSessions(entries)
        if (entries[0]) {
          setSelected(entries[0])
          setDraft(restored(entries[0]))
        }
      })
      .catch((e: unknown) => {
        if (active && control.isLatestSequence(token)) setError(referenceErrorText(e, '图文研究加载失败'))
      })
      .finally(() => {
        if (active && control.isLatestSequence(token)) setBusy(false)
      })
    return () => {
      active = false
    }
  }, [base, control, modelsBase])
  return {
    actor,
    draft,
    setDraft,
    sessions,
    setSessions,
    selected,
    setSelected,
    models,
    busy,
    setBusy,
    error,
    setError,
  }
}

function studyActions({ sessions, setDraft, setSelected, setError }: ReturnType<typeof useStudies>) {
  function update(patch: Partial<typeof blank>) {
    setDraft((current) => ({ ...current, ack: false, ...patch }))
    if (!('ack' in patch)) setSelected(null)
    setError('')
  }
  function select(id: string) {
    const item = sessions.find((s) => s.id === id) ?? null
    setSelected(item)
    setDraft(item ? restored(item) : blank)
    setError('')
  }
  return { select, update }
}

type StudySubmission = {
  readonly base: string
  readonly control: ReferenceRequestControl
  readonly state: ReturnType<typeof useStudies>
  readonly video: Source
  readonly ref: Source
  readonly model: ModelCapability
  readonly startSeconds: number
  readonly endSeconds: number
}

async function submitStudyDraft(input: StudySubmission): Promise<boolean> {
  const { base, control, state, video, ref, model, startSeconds, endSeconds } = input
  const { draft, selected, setDraft, setSessions, setSelected, setBusy, setError } = state
  const lease = control.begin()
  if (!lease) return false
  setBusy(true)
  setError('')
  try {
    const body = {
      command: selected ? 'rechoose' : 'start',
      profileKey: model.profileKey,
      video,
      reference: { ...ref, startSeconds, endSeconds },
      draft: {
        ack: true,
        script: draft.script,
        configVersion: model.configVersion,
        parentId: selected?.id ?? null,
      },
    }
    const saved = await submitStudy(state.actor, base, body)
    if (!control.isCurrent(lease)) return false
    setSessions((current) => [saved, ...current.filter((s) => s.id !== saved.id)].slice(0, 20))
    setSelected(saved)
    return true
  } catch (e) {
    if (control.isCurrent(lease)) setError(referenceErrorText(e, '图文研究失败'))
    return false
  } finally {
    if (control.isCurrent(lease)) {
      setBusy(false)
      setDraft((current) => ({ ...current, ack: false }))
      control.finish(lease)
    }
  }
}

export function useVision(base: string, modelsBase: string, assets: ReferenceVideoAsset[]) {
  const control = useReferenceRequestControl(JSON.stringify([base, modelsBase]))
  const state = useStudies(base, modelsBase, control)
  const { draft, sessions, selected, models, busy, error } = state
  const video = choose(assets, draft.video),
    ref = choose(assets, draft.reference)
  const model = models.find((p) => p.profileKey === draft.profileKey)
  const startSeconds = Number(draft.start),
    endSeconds = Number(draft.end)
  const valid = validInterval(draft)
  const ready = !!state.actor && !busy && !!video && !!ref && !!model && valid && draft.ack
  const submit = () =>
    ready && model && video && ref
      ? submitStudyDraft({ base, control, state, video, ref, model, startSeconds, endSeconds })
      : Promise.resolve(false)
  return {
    actor: state.actor,
    draft,
    selected,
    sessions,
    models,
    model,
    busy,
    ready,
    valid,
    error,
    submit,
    ...studyActions(state),
  }
}
export type VisionState = ReturnType<typeof useVision>

function validateEvidence(s: Record<string, unknown>) {
  if (
    !Array.isArray(s.referenceTimes) ||
    !s.referenceTimes.every(Number.isFinite) ||
    new Set(s.referenceTimes).size < 6
  )
    throw new Error('缺少参考帧证据')
  if (!Array.isArray(s.invocationIds) || !s.invocationIds.length || !s.invocationIds.every(present))
    throw new Error('缺少调用记录')
}

async function submitStudy(actor: string, base: string, body: Record<string, unknown>) {
  if ((await currentCyActor()) !== actor) throw new Error('登录账号已切换，请刷新页面后再研究')
  const attempt = await cyAttempt('cy005', [actor, base, body])
  try {
    const response = await visionRequest(base, '', { ...body, idempotencyKey: attempt.key })
    const saved = parseSession(response.session)
    attempt.clear()
    return saved
  } catch (error) {
    if (
      error instanceof ReferenceProposalApiError &&
      ([400, 404, 422].includes(error.status) || error.code === 'CY_REFERENCE_MODEL_OUTPUT_INVALID')
    ) {
      attempt.clear()
    }
    throw error
  }
}

function eligibleStudyModel(profile: ModelCapability) {
  return (
    profile.available &&
    profile.authorization.authorized &&
    profile.capabilities.includes('vision.analyze') &&
    profile.capabilities.includes('text.generate')
  )
}
function validInterval({ start, end }: typeof blank) {
  return !!start && !!end && Number(start) >= 0 && Number(end) > Number(start) && Number(end) <= 1800
}
