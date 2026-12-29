import { useEffect, useState } from 'react'
import {
  buildMemberParameters,
  initialMemberValues,
  type ModelCapability,
} from '../../../../../../lib/model-settings-model.ts'
import { fetchModelCapabilities, modelSettingsBase } from '../../../../../../lib/model-settings-client.ts'
import {
  defaultTranscriptionMode,
  speechEditableFields,
  type TranscriptionFormResult,
} from '../../../../../../lib/jm-transcription-form.ts'
import type { JmTranscribePayload } from '../../../../../../lib/jm-transcription-types.ts'
import { buildTranscribePayload } from '../../../../../../lib/jm-transcription-form.ts'
import { useLatestRequest } from './use-latest-request.ts'

export type SpeechTranscriptionModelState = {
  profiles: ModelCapability[]
  loading: boolean
  error: string | null
  selectedKey: string
  selectedProfile: ModelCapability | undefined
  parameterValues: Record<string, string | boolean>
  transcribeModel: string
  keywords: string
  selectProfile: (key: string) => void
  setParameterValue: (name: string, value: string | boolean) => void
  setTranscribeModel: (value: string) => void
  setKeywords: (value: string) => void
  buildPayload: () => TranscriptionFormResult<JmTranscribePayload>
  buildParameters: () => TranscriptionFormResult<Record<string, unknown>>
}

function chooseFirst(profiles: readonly ModelCapability[]): ModelCapability | undefined {
  return profiles.find((profile) => profile.available)
}

function valuesFor(profile: ModelCapability | undefined): Record<string, string | boolean> {
  if (!profile) return {}
  return initialMemberValues(speechEditableFields(profile.parameters))
}

function useSpeechProfiles(workspaceId: string) {
  const [profiles, setProfiles] = useState<ModelCapability[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedKey, setSelectedKey] = useState('')
  const [parameterValues, setParameterValues] = useState<Record<string, string | boolean>>({})
  const requests = useLatestRequest()

  useEffect(() => {
    const ticket = requests.begin()
    setLoading(true)
    setError(null)
    fetchModelCapabilities(modelSettingsBase(workspaceId, 'jm'), 'speech.transcribe')
      .then((loaded) => {
        if (!requests.isCurrent(ticket)) return
        setProfiles(loaded)
        const first = chooseFirst(loaded)
        setSelectedKey(first?.profileKey ?? '')
        setParameterValues(valuesFor(first))
      })
      .catch((cause: unknown) => {
        if (!requests.isCurrent(ticket)) return
        setError(cause instanceof Error ? cause.message : '语音模型能力加载失败')
      })
      .finally(() => {
        if (requests.isCurrent(ticket)) setLoading(false)
      })
    return () => {
      requests.invalidate()
    }
  }, [workspaceId, requests])

  const selectProfile = (key: string): void => {
    setSelectedKey(key)
    setParameterValues(valuesFor(profiles.find((profile) => profile.profileKey === key)))
  }

  const setParameterValue = (name: string, value: string | boolean): void => {
    setParameterValues((current) => ({ ...current, [name]: value }))
  }

  return { profiles, loading, error, selectedKey, parameterValues, selectProfile, setParameterValue }
}

export function useSpeechTranscriptionModel(workspaceId: string): SpeechTranscriptionModelState {
  const base = useSpeechProfiles(workspaceId)
  const [transcribeModel, setTranscribeModel] = useState('medium')
  const [keywords, setKeywords] = useState('')
  const selectedProfile = base.profiles.find((profile) => profile.profileKey === base.selectedKey)

  useEffect(() => {
    setTranscribeModel(selectedProfile ? defaultTranscriptionMode(selectedProfile.parameters) : 'medium')
  }, [selectedProfile])

  const buildPayload = (): TranscriptionFormResult<JmTranscribePayload> =>
    buildTranscribePayload({
      profile: selectedProfile,
      values: base.parameterValues,
      transcribeModel,
      keywords,
    })

  const buildParameters = (): TranscriptionFormResult<Record<string, unknown>> => {
    if (!selectedProfile) return { ok: false, message: '请选择语音转写模型' }
    return buildMemberParameters(speechEditableFields(selectedProfile.parameters), base.parameterValues)
  }

  return {
    ...base,
    selectedProfile,
    transcribeModel,
    keywords,
    selectProfile: (key) => {
      const profile = base.profiles.find((entry) => entry.profileKey === key)
      base.selectProfile(key)
      setTranscribeModel(defaultTranscriptionMode(profile?.parameters ?? {}))
    },
    setTranscribeModel,
    setKeywords,
    buildPayload,
    buildParameters,
  }
}
