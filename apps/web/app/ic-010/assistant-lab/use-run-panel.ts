import { mediaGrant } from './media-tools.ts'
import { useEffect, useState, useRef } from 'react'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import { loadTextCapabilities, runAssistant } from './assistant-api.ts'
import { buildModelParameters, type AssistantGrant, type AssistantRunResponse } from './assistant-types.ts'

type RunError = { code: string; message: string } | null

type RunInput = {
  workspaceId: string
  canvasId: string
  profile: ModelCapability | undefined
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

export function turnPayload(
  profile: ModelCapability,
  grantId: string,
  question: string,
  selectedNodeIds: string[],
  previousTurnKey?: string,
) {
  return {
    purpose: 'text.generate' as const,
    profileKey: profile.profileKey,
    parameters: buildModelParameters(profile, question),
    messages: [{ role: 'user' as const, content: question }],
    ...(grantId ? { grantId } : {}),
    ...(previousTurnKey ? { previousTurnKey } : {}),
    selectedNodeIds,
  }
}
export function useRunExecution(input: RunInput) {
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<AssistantRunResponse | null>(null)
  const [error, setError] = useState<RunError>(null)

  const [message, setMessage] = useState(input.selectedGrantId ? '请在授权范围内更新画布节点标题与正文' : '')
  const [selectedNodeIds, setSelected] = useState<string[]>([])
  const [turns, setTurns] = useState<{ key: string; question: string; answer: string }[]>([])
  const pending = useRef<{ signature: string; key: string } | null>(null)
  const busy = useRef(false)
  function toggle(id: string) {
    setSelected((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]))
  }
  async function execute() {
    const question = message.trim()
    if (!question || !input.canvasId || !input.profile || busy.current) return
    const payload = turnPayload(
      input.profile,
      input.selectedGrantId,
      question,
      selectedNodeIds,
      turns.at(-1)?.key,
    )
    const signature = JSON.stringify(payload)
    const key = pending.current?.signature === signature ? pending.current.key : crypto.randomUUID()
    pending.current = { signature, key }
    busy.current = true
    setRunning(true)
    setError(null)
    const response = await runAssistant(input.workspaceId, input.canvasId, {
      ...payload,
      idempotencyKey: key,
    })
    busy.current = false
    setRunning(false)
    if (!response.ok) {
      setResult(null)
      setError(response.error)
      input.onMutated()
      return
    }
    pending.current = null
    setTurns((previous) => [...previous.slice(-8), { key, question, answer: response.value.reply }])
    setSelected([])
    setMessage('')
    setResult(response.value)
    input.onMutated()
  }
  return {
    running,
    result,
    error,
    run: () => void execute(),
    message,
    setMessage,
    turns,
    selectedNodeIds,
    toggle,
  }
}

export function useRunPanelState(props: {
  workspaceId: string
  canvasId: string
  grants: readonly AssistantGrant[]
}) {
  const text = useTextCapabilities(props.workspaceId)

  const [selectedGrantId, selectGrant] = useState('')
  const storageKey = 'ica-choice:' + props.workspaceId + ':' + props.canvasId
  const loaded = useRef('')
  const { capabilities, setProfileKey } = text
  function setSelectedGrantId(id: string) {
    const grant = props.grants.find((item) => item.id === id)
    selectGrant(id)
    if (grant && mediaGrant(grant.allowedTools)) {
      sessionStorage.setItem(storageKey, id)
      sessionStorage.setItem(storageKey + ':' + id, text.profileKey)
    } else sessionStorage.removeItem(storageKey)
  }
  const activeGrants = props.grants.filter(
    (grant) => grant.canvasId === props.canvasId && grant.status === 'active',
  )

  useEffect(() => {
    if (!capabilities.length || !props.grants.some((g) => g.canvasId === props.canvasId)) return
    if (loaded.current !== storageKey) {
      loaded.current = storageKey
      const id = sessionStorage.getItem(storageKey) ?? ''
      const model = sessionStorage.getItem(storageKey + ':' + id)
      if (model && capabilities.some((c) => c.profileKey === model)) setProfileKey(model)
      selectGrant(id)
    }
    selectGrant((previous) =>
      props.grants.some(
        (grant) => grant.canvasId === props.canvasId && grant.id === previous && grant.status === 'active',
      )
        ? previous
        : '',
    )
  }, [props.grants, props.canvasId, storageKey, capabilities, setProfileKey])

  const profile = text.capabilities.find((item) => item.profileKey === text.profileKey)
  const grant = activeGrants.find((item) => item.id === selectedGrantId)
  const media = grant && mediaGrant(grant.allowedTools) ? grant : undefined
  const readable =
    media ||
    grant?.allowedTools.some((name) =>
      ['get_node', 'get_canvas_summary', 'query_canvas_nodes'].includes(name),
    )
  return {
    ...text,
    setProfileKey: (key: string) => {
      if (media) sessionStorage.setItem(storageKey + ':' + media.id, key)
      setProfileKey(key)
    },
    profile,
    media,
    activeGrants,
    selectedGrantId: grant?.id ?? '',
    setSelectedGrantId,
    readable: readable ? (grant?.allowedNodeIds ?? []) : [],
  }
}
