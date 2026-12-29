'use client'

import { useEffect, useState } from 'react'
import { fetchModelCapabilities, modelSettingsBase } from '../../../../../../lib/model-settings-client.ts'
import {
  buildMemberParameters,
  initialMemberValues,
  type ModelCapability,
} from '../../../../../../lib/model-settings-model.ts'
import { scriptPairingErrorText } from '../../../../../../lib/script-pairing-client.ts'
import type { ScriptSpeechModel } from '../../../../../../lib/script-pairing-types.ts'

type ScriptSpeechModelResult = { ok: true; model: ScriptSpeechModel } | { ok: false; message: string }

export type ScriptPairingModelState = {
  capabilities: ModelCapability[]
  loading: boolean
  error: string | null
  selectedKey: string
  selectedProfile: ModelCapability | undefined
  values: Record<string, string | boolean>
  selectProfile: (key: string) => void
  updateValue: (name: string, value: string | boolean) => void
  inspect: () => void
  buildModel: () => ScriptSpeechModelResult
}

function chooseFirst(profiles: readonly ModelCapability[]): ModelCapability | undefined {
  return profiles.find((profile) => profile.available)
}

function buildSpeechModel(
  selectedProfile: ModelCapability | undefined,
  values: Record<string, string | boolean>,
): ScriptSpeechModelResult {
  if (!selectedProfile || !selectedProfile.available) {
    return { ok: false, message: '没有可用语音转写模型配置，请先在模型设置中启用模型。' }
  }
  const parameters = buildMemberParameters(selectedProfile.parameters, values)
  if (!parameters.ok) return { ok: false, message: `模型参数有误：${parameters.message}` }
  return {
    ok: true,
    model: {
      purpose: 'speech.transcribe',
      profileKey: selectedProfile.profileKey,
      parameters: parameters.value,
    },
  }
}

export function useScriptPairingModel(workspaceId: string, canWrite: boolean): ScriptPairingModelState {
  const [inspectedWorkspace, setInspectedWorkspace] = useState<string | null>(null)
  const enabled = canWrite || inspectedWorkspace === workspaceId
  const [capabilities, setCapabilities] = useState<ModelCapability[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedKey, setSelectedKey] = useState('')
  const [values, setValues] = useState<Record<string, string | boolean>>({})

  useEffect(() => {
    setCapabilities([])
    setSelectedKey('')
    setValues({})
    setError(null)
    setLoading(true)
    if (!enabled) return
    let active = true
    fetchModelCapabilities(modelSettingsBase(workspaceId, 'cy'), 'speech.transcribe')
      .then((profiles) => {
        if (!active) return
        setCapabilities(profiles)
        const first = chooseFirst(profiles)
        if (first) {
          setSelectedKey(first.profileKey)
          setValues(initialMemberValues(first.parameters))
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(scriptPairingErrorText(cause, '模型能力加载失败'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [enabled, workspaceId])

  const selectProfile = (key: string): void => {
    setSelectedKey(key)
    const profile = capabilities.find((entry) => entry.profileKey === key)
    setValues(profile ? initialMemberValues(profile.parameters) : {})
  }

  const updateValue = (name: string, value: string | boolean): void => {
    setValues((current) => ({ ...current, [name]: value }))
  }

  const selectedProfile = capabilities.find((profile) => profile.profileKey === selectedKey)

  const buildModel = (): ScriptSpeechModelResult => buildSpeechModel(selectedProfile, values)

  return {
    capabilities,
    loading,
    error,
    selectedKey,
    selectedProfile,
    values,
    selectProfile,
    updateValue,
    inspect: () => setInspectedWorkspace(workspaceId),
    buildModel,
  }
}
