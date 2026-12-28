import { submittedText } from './dialog-interaction.ts'
import { useTurnScope, type ScopeContext } from './use-turn-scope.ts'
import { useDialog } from './use-dialog.ts'
import { mediaGrant } from './media-tools.ts'
import { useEffect, useState, useRef } from 'react'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import { loadTextCapabilities, runAssistant, type RunAssistantInput, type ToolMode } from './assistant-api.ts'
import { buildModelParameters, type AssistantGrant, type AssistantRunResponse } from './assistant-types.ts'

type RunError = { code: string; message: string } | null

type RunInput = ScopeContext & {
  canWrite: boolean
  workspaceId: string
  canvasId: string
  canvasVersion: number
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
    expectedModel: { modelId: profile.modelId, configVersion: profile.configVersion },
    parameters: buildModelParameters(profile, question),
    messages: [{ role: 'user' as const, content: question }],
    ...(grantId ? { grantId } : {}),
    ...(previousTurnKey ? { previousTurnKey } : {}),
    selectedNodeIds,
  }
}
function useSummary(input: RunInput) {
  const [accepted, setAccepted] = useState(false)
  const { profile, canvasVersion } = input
  const compression =
    accepted && profile
      ? {
          accepted: true as const,
          modelId: profile.modelId,
          configVersion: profile.configVersion,
          canvasVersion,
        }
      : undefined
  return { accepted, setAccepted, compression, profile }
}
async function requestKey(slot: string, payload: RunAssistantInput) {
  const data = new TextEncoder().encode(JSON.stringify(payload))
  const signature = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data))).join('.')
  const draft = slot + ':draft'
  if (sessionStorage.getItem(draft) === signature) {
    const key = sessionStorage.getItem(draft + ':key')
    if (key) return key
  }
  const key = crypto.randomUUID()
  sessionStorage.setItem(draft + ':key', key)
  sessionStorage.setItem(draft, signature)
  sessionStorage.setItem(slot + ':previous', payload.previousTurnKey ?? '')
  return key
}
function useSubmission(input: RunInput, dialog: ReturnType<typeof useDialog>) {
  const [running, setRunning] = useState(false)
  const busy = useRef(false)
  async function submit(payload: RunAssistantInput) {
    if (busy.current) return
    busy.current = true
    setRunning(true)
    try {
      const key = await requestKey(dialog.slot, payload)
      dialog.remember(key)
      const response = await runAssistant(input.workspaceId, input.canvasId, {
        ...payload,
        idempotencyKey: key,
      })
      return { response, key }
    } finally {
      busy.current = false
      setRunning(false)
    }
  }
  return {
    running,
    submit,
    clear: () => {
      sessionStorage.removeItem(dialog.slot + ':draft')
      sessionStorage.removeItem(dialog.slot + ':draft:key')
    },
  }
}
function useTurnDraft(input: RunInput) {
  const summary = useSummary(input)
  const [error, setError] = useState<RunError>(null)

  const [message, setMessage] = useState('')
  const [approval, setApproval] = useState('')
  const scope = useTurnScope(input)
  function reset() {
    summary.setAccepted(false)
    scope.reset()
    setApproval('')
    setMessage('')
    setError(null)
  }
  function changeMessage(text: string) {
    if (error) summary.setAccepted(false)
    setMessage(text)
  }
  return { scope, summary, message, error, setError, changeMessage, reset, approval, setApproval }
}

type TurnDraft = ReturnType<typeof useTurnDraft>

function submissionFields(draft: TurnDraft, answers?: number[]) {
  if (answers) return { choiceAnswers: answers, turnScope: { mode: 'read' as const }, selectedNodeIds: [] }
  if (draft.approval)
    return { approveState: draft.approval, turnScope: { mode: 'read' as const }, selectedNodeIds: [] }
  return {
    turnScope: draft.scope.value,
    selectedNodeIds: draft.scope.selectedNodeIds,
    ...(draft.summary.compression ? { compression: draft.summary.compression } : {}),
  }
}

function useTurnSkill(input: RunInput, draft: TurnDraft, dialog: ReturnType<typeof useDialog>) {
  const { scope, approval, summary } = draft
  const [skill, setSkill] = useState('')
  const canSelectSkill =
    input.grant?.allowedTools.includes('get_canvas_summary') &&
    scope.value.mode === 'read' &&
    !dialog.interaction.questions &&
    !approval &&
    !summary.compression
  if (!canSelectSkill && skill) setSkill('')
  const systemSkill = canSelectSkill ? skill : ''
  return { canSelectSkill, systemSkill, setSkill }
}

function unavailable(input: RunInput, toolMode: ToolMode) {
  const modes = input.grant && input.profile?.chatModes
  if (!modes) return false
  if (toolMode === 'native') return !modes.nativeTools
  if (toolMode === 'structured-json') return !modes.jsonSchema
  return toolMode === 'prompt-json' && !modes.promptJson
}

function useTurnRequest(input: RunInput, draft: TurnDraft) {
  const { scope, message, setError, reset, approval } = draft
  const [result, setResult] = useState<AssistantRunResponse | null>(null)
  const [toolMode, setToolMode] = useState<ToolMode>(input.grant ? 'auto' : 'native')
  const dialog = useDialog({ ...input, toolMode })
  const { running, submit, clear } = useSubmission(input, dialog)
  const skill = useTurnSkill(input, draft, dialog)
  const { systemSkill, setSkill } = skill
  const busy = running || dialog.loading
  const disabled =
    unavailable(input, toolMode) ||
    !input.canWrite ||
    !input.canvasId ||
    dialog.failed ||
    (!approval && !scope.ready)
  const { questions } = dialog.interaction
  async function execute(answers?: number[]) {
    const question = submittedText(questions, answers, message)
    if (!question || !input.profile || busy || disabled) return
    const fields = submissionFields(draft, answers)
    const payload = {
      ...turnPayload(input.profile, input.selectedGrantId, question, fields.selectedNodeIds, dialog.key),
      ...fields,
      ...(input.grant ? { toolMode } : {}),
      ...(systemSkill && { systemSkill }),
    }
    setError(null)
    const sent = await submit(payload)
    if (!sent) return
    const { response, key } = sent
    if (!response.ok) {
      setResult(null)
      setError(response.error)
      input.onMutated()
      return
    }
    clear()
    reset()
    setSkill('')
    dialog.append(
      key,
      question,
      systemSkill ? { ...response.value, reply: '系统技能回复仅当次显示。' } : response.value,
    )
    setResult(response.value)
    input.onMutated()
  }
  return { result, setResult, toolMode, setToolMode, dialog, clear, skill, busy, disabled, execute }
}

export function useRunExecution(input: RunInput) {
  const draft = useTurnDraft(input)
  const { scope, summary, message, error, setError, changeMessage, reset, approval, setApproval } = draft
  const { result, setResult, toolMode, setToolMode, dialog, clear, skill, busy, disabled, execute } =
    useTurnRequest(input, draft)
  const { canSelectSkill, systemSkill, setSkill } = skill
  return {
    summary,
    scope,
    toolMode,
    changeMode(value: string) {
      if (
        busy ||
        (value !== 'native' &&
          value !== 'auto' &&
          value !== 'strict-json' &&
          value !== 'structured-json' &&
          value !== 'prompt-json')
      )
        return
      setToolMode(value)
      setSkill('')
      setApproval('')
      summary.setAccepted(false)
      setError(null)
      setResult(null)
    },
    running: busy,
    canSelectSkill,
    systemSkill,
    setSkill,
    disabled,
    result,
    error,
    approval,
    setApproval,
    answer: (answers: number[]) => void execute(answers),
    run: () => void execute(),
    message,
    setMessage: changeMessage,
    dialog,
    turns: dialog.turns,
    open: (key: string) => {
      clear()
      reset()
      setResult(null)
      setSkill('')
      void dialog.open(key)
    },
    selectedNodeIds: scope.selectedNodeIds,
    toggle: scope.toggle,
  }
}

type PanelInput = {
  workspaceId: string
  canvas: ScopeContext['canvas']
  grants: readonly AssistantGrant[]
}
function readableIds(canvas: PanelInput['canvas'], grant: AssistantGrant | undefined) {
  if (!grant) return []
  const { allowedNodeIds, allowedTools } = grant
  if (
    mediaGrant(allowedTools) ||
    allowedTools.some((name) =>
      [
        'get_node',
        'get_canvas_summary',
        'query_canvas_nodes',
        'get_selected_nodes',
        'get_connected_nodes',
        'get_upstream_nodes',
        'get_downstream_nodes',
      ].includes(name),
    )
  )
    return allowedNodeIds
  if (!allowedTools.some((name) => name === 'get_generation_task' || name === 'get_media_task_status'))
    return []
  const allowed = new Set(allowedNodeIds)
  return (
    canvas?.document.nodes
      .filter((node) => allowed.has(node.id) && ['image', 'panorama', 'video', 'audio'].includes(node.type))
      .map((node) => node.id) ?? []
  )
}
export function useRunPanelState(props: PanelInput) {
  const canvasId = props.canvas?.id ?? ''
  const text = useTextCapabilities(props.workspaceId)

  const [selectedGrantId, selectGrant] = useState('')
  const storageKey = 'ica-choice:' + props.workspaceId + ':' + canvasId
  const loaded = useRef('')
  const { capabilities, setProfileKey } = text
  function setSelectedGrantId(id: string) {
    const grant = props.grants.find((item) => item.id === id)
    selectGrant(id)
    if (grant) {
      sessionStorage.setItem(storageKey, id)
      sessionStorage.setItem(storageKey + ':' + id, text.profileKey)
    } else sessionStorage.removeItem(storageKey)
  }
  const activeGrants = props.grants.filter(
    (grant) => grant.canvasId === canvasId && grant.status === 'active',
  )

  useEffect(() => {
    if (!capabilities.length || !canvasId) return
    if (loaded.current !== storageKey) {
      const id = sessionStorage.getItem(storageKey) ?? ''
      if (id && !props.grants.some((g) => g.canvasId === canvasId)) return
      loaded.current = storageKey
      const model = sessionStorage.getItem(storageKey + ':' + id)
      if (model && capabilities.some((c) => c.profileKey === model)) setProfileKey(model)
      selectGrant(id)
    }
    selectGrant((previous) =>
      props.grants.some(
        (grant) => grant.canvasId === canvasId && grant.id === previous && grant.status === 'active',
      )
        ? previous
        : '',
    )
  }, [props.grants, canvasId, storageKey, capabilities, setProfileKey])

  const profile = text.capabilities.find((item) => item.profileKey === text.profileKey)
  const grant = activeGrants.find((item) => item.id === selectedGrantId)
  const media = grant && mediaGrant(grant.allowedTools) ? grant : undefined
  return {
    ...text,
    setProfileKey: (key: string) => {
      sessionStorage.setItem(storageKey + ':' + (grant?.id ?? ''), key)
      setProfileKey(key)
    },
    profile,
    media,
    grant,
    activeGrants,
    selectedGrantId: grant?.id ?? '',
    setSelectedGrantId,
    readable: readableIds(props.canvas, grant),
  }
}
