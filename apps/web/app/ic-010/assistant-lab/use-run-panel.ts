import { useEffect, useState } from 'react'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import { loadTextCapabilities, runAssistant } from './assistant-api.ts'
import { buildModelParameters, type AssistantGrant, type AssistantRunResponse } from './assistant-types.ts'

type RunError = { code: string; message: string } | null

type RunInput = {
  workspaceId: string
  canvasId: string
  profileKey: string
  profile: ModelCapability | undefined
  message: string
  selectedGrantId: string
  onMutated: () => void
}

function useTextCapabilities(workspaceId: string) {
  const [capabilities, setCapabilities] = useState<ModelCapability[]>([])
  const [capabilityError, setCapabilityError] = useState<string | null>(null)
  const [profileKey, setProfileKey] = useState('')

  useEffect(() => {
    let active = true
    setCapabilities([])
    setCapabilityError(null)
    void loadTextCapabilities(workspaceId).then((loaded) => {
      if (!active) return
      if (!loaded.ok) {
        setCapabilityError(`${loaded.error.message}（${loaded.error.code}）`)
        return
      }
      setCapabilities(loaded.value)
      setProfileKey((previous) =>
        loaded.value.some((item) => item.profileKey === previous)
          ? previous
          : (loaded.value[0]?.profileKey ?? ''),
      )
    })
    return () => {
      active = false
    }
  }, [workspaceId])

  return { capabilities, capabilityError, profileKey, setProfileKey }
}

function useRunExecution(input: RunInput) {
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<AssistantRunResponse | null>(null)
  const [error, setError] = useState<RunError>(null)

  useEffect(() => {
    setResult(null)
    setError(null)
  }, [input.canvasId])

  async function execute(): Promise<void> {
    if (!input.canvasId || !input.profile) return
    setRunning(true)
    setError(null)
    const payload = {
      purpose: 'text.generate' as const,
      profileKey: input.profileKey,
      parameters: buildModelParameters(input.profile, input.message),
      messages: [{ role: 'user' as const, content: input.message.trim() }],
      ...(input.selectedGrantId ? { grantId: input.selectedGrantId } : {}),
    }
    const response = await runAssistant(input.workspaceId, input.canvasId, payload)
    setRunning(false)
    if (!response.ok) {
      setResult(null)
      setError({ code: response.error.code, message: response.error.message })
      input.onMutated()
      return
    }
    setResult(response.value)
    input.onMutated()
  }

  return { running, result, error, run: () => void execute() }
}

export function useRunPanelState(props: {
  workspaceId: string
  canvasId: string
  grants: readonly AssistantGrant[]
  onMutated: () => void
}) {
  const text = useTextCapabilities(props.workspaceId)
  const [message, setMessage] = useState('请在授权范围内更新画布节点标题与正文')
  const [selectedGrantId, setSelectedGrantId] = useState('')
  const activeGrants = props.grants.filter((grant) => grant.status === 'active')

  useEffect(() => {
    setSelectedGrantId((previous) =>
      activeGrants.some((grant) => grant.id === previous) ? previous : (activeGrants[0]?.id ?? ''),
    )
  }, [props.grants])

  const profile = text.capabilities.find((item) => item.profileKey === text.profileKey)
  const execution = useRunExecution({
    workspaceId: props.workspaceId,
    canvasId: props.canvasId,
    profileKey: text.profileKey,
    profile,
    message,
    selectedGrantId,
    onMutated: props.onMutated,
  })
  return {
    ...text,
    message,
    setMessage,
    activeGrants,
    selectedGrantId,
    setSelectedGrantId,
    ...execution,
  }
}
