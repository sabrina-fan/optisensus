import { turnPayload, type Reasoning } from './reasoning.ts'
import { submittedText } from './dialog-interaction.ts'
import { useTurnScope, type ScopeContext } from './use-turn-scope.ts'
import { useDialog } from './use-dialog.ts'
import { mediaGrant } from './media-tools.ts'
import { useEffect, useState, useRef } from 'react'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import { loadTextCapabilities, runAssistant, type RunAssistantInput, type ToolMode } from './assistant-api.ts'
import { type AssistantGrant, type AssistantResult, type AssistantRunResponse } from './assistant-types.ts'
import { useClientActionLifecycle } from '../../../lib/client-action-lifecycle.ts'
import { runRequestScope } from './request-scope.ts'
import type { AssistantRunProps } from './run-panel-types.ts'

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
function useSubmission(input: RunInput, dialog: ReturnType<typeof useDialog>, scope: string) {
  const action = useClientActionLifecycle<string, 'run', string>(scope)
  async function submit(payload: RunAssistantInput) {
    let sent: { response: AssistantResult<AssistantRunResponse>; key: string } | undefined
    const outcome = await action.run({
      activity: 'run',
      execute: async (signal) => {
        const key = await requestKey(dialog.slot, payload)
        dialog.remember(key)
        const response = await runAssistant(
          input.workspaceId,
          input.canvasId,
          {
            ...payload,
            idempotencyKey: key,
          },
          signal,
        )
        sent = { response, key }
        return sent
      },
      failureOf: () => 'ASSISTANT_REQUEST_FAILED',
    })
    return outcome.status === 'success' ? sent : undefined
  }
  return {
    running: action.busy,
    submit,
    cancel: action.cancel,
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

function dialogResponse(value: AssistantRunResponse, systemSkill: unknown) {
  return systemSkill ? { ...value, reply: '系统技能回复仅当次显示。' } : value
}
function useTurnRequest(input: RunInput, draft: TurnDraft, reasoning: Reasoning) {
  const { scope, summary, message, setError, reset, approval } = draft
  const [result, setResult] = useState<AssistantRunResponse | null>(null)
  const [toolMode, setToolMode] = useState<ToolMode>(input.grant ? 'auto' : 'native')
  const hadGrant = useRef(Boolean(input.grant))
  useEffect(() => {
    if (input.grant && !hadGrant.current) setToolMode('auto')
    hadGrant.current = Boolean(input.grant)
  }, [input.grant])
  const dialog = useDialog({ ...input, toolMode })
  const requestScope = runRequestScope({
    workspaceId: input.workspaceId,
    canvasId: input.canvasId,
    canvasVersion: input.canvasVersion,
    profile: input.profile,
    selectedGrantId: input.selectedGrantId,
    grant: input.grant,
    toolMode,
    dialogSlot: dialog.slot,
    dialogKey: dialog.key,
    turnScope: scope.value,
    selectedNodeIds: scope.selectedNodeIds,
    approval,
    summaryAccepted: summary.accepted,
  })
  const { running, submit, clear, cancel } = useSubmission(input, dialog, requestScope)
  const skill = useTurnSkill(input, draft, dialog)
  const { systemSkill, setSkill } = skill
  const busy = running || dialog.loading
  const disabled =
    unavailable(input, toolMode) ||
    !input.canWrite ||
    !input.canvasId ||
    dialog.failed ||
    (!approval && !scope.ready)
  async function execute(answers?: number[]) {
    const question = submittedText(dialog.interaction.questions, answers, message)
    if (!question || !input.profile || busy || disabled) return
    const sourceKey = dialog.key
    const fields = submissionFields(draft, answers)
    const turn = turnPayload(input.profile, input.selectedGrantId, question, fields.selectedNodeIds, {
      previousTurnKey: dialog.key,
      reasoning,
    })
    if (turn instanceof Error) return setError({ code: 'INVALID_MODEL_PARAMETERS', message: turn.message })
    const payload = {
      ...turn,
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
    dialog.append(key, question, dialogResponse(response.value, systemSkill), sourceKey)
    setResult(response.value)
    input.onMutated()
  }
  return {
    result,
    setResult,
    toolMode,
    setToolMode,
    dialog,
    clear,
    cancel,
    skill,
    busy,
    disabled,
    execute,
  }
}

export function useRunExecution(input: RunInput) {
  const [reasoning, setReasoning] = useState<Reasoning>('profile')
  const draft = useTurnDraft(input)
  const { scope, summary, message, error, setError, changeMessage, reset, approval, setApproval } = draft
  const { result, setResult, toolMode, setToolMode, dialog, clear, cancel, skill, busy, disabled, execute } =
    useTurnRequest(input, draft, reasoning)
  const { canSelectSkill, systemSkill, setSkill } = skill
  return {
    summary,
    scope,
    reasoning,
    setReasoning,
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
      cancel()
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
  const { capabilities, setProfileKey: selectCapabilityProfile } = text

  const [selectedGrantId, selectGrant] = useState('')
  const [profileSwitch, setProfileSwitch] = useState(0)
  const [grantSwitch, setGrantSwitch] = useState(0)
  const selectedGrantRef = useRef('')
  const grantIdentityRef = useRef('')
  const storageKey = 'ica-choice:' + props.workspaceId + ':' + canvasId
  const loaded = useRef('')
  function activeGrant(id: string) {
    return props.grants.find(
      (grant) => grant.canvasId === canvasId && grant.id === id && grant.status === 'active',
    )
  }
  function grantIdentity(grant: AssistantGrant | undefined) {
    return grant ? grant.id + ':' + grant.revision : ''
  }
  function restoreGrant(id: string) {
    selectedGrantRef.current = id
    selectGrant(id)
    grantIdentityRef.current = grantIdentity(activeGrant(id))
  }
  function setSelectedGrantId(id: string) {
    const grant = props.grants.find((item) => item.id === id)
    if (selectedGrantRef.current !== id) setGrantSwitch((value) => value + 1)
    selectedGrantRef.current = id
    grantIdentityRef.current = grantIdentity(activeGrant(id))
    selectGrant(id)
    if (grant && grant.status === 'active') {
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
      if (model && capabilities.some((c) => c.profileKey === model)) selectCapabilityProfile(model)
      restoreGrant(activeGrant(id)?.id ?? '')
    }
    const current = activeGrant(selectedGrantRef.current)
    const nextIdentity = grantIdentity(current)
    if (grantIdentityRef.current && grantIdentityRef.current !== nextIdentity)
      setGrantSwitch((value) => value + 1)
    if (!current && selectedGrantRef.current) {
      selectedGrantRef.current = ''
      selectGrant('')
    }
    grantIdentityRef.current = nextIdentity
  }, [props.grants, canvasId, storageKey, capabilities, selectCapabilityProfile])

  const profile = capabilities.find((item) => item.profileKey === text.profileKey)
  const grant = activeGrants.find((item) => item.id === selectedGrantId)
  const media = grant && mediaGrant(grant.allowedTools) ? grant : undefined
  return {
    ...text,
    setProfileKey: (key: string) => {
      if (key !== text.profileKey) setProfileSwitch((value) => value + 1)
      sessionStorage.setItem(storageKey + ':' + (grant?.id ?? ''), key)
      selectCapabilityProfile(key)
    },
    profileSwitch,
    grantSwitch,
    profile,
    media,
    grant,
    activeGrants,
    selectedGrantId: grant?.id ?? '',
    setSelectedGrantId,
    readable: readableIds(props.canvas, grant),
  }
}

export function useAssistantConversationRun(
  props: AssistantRunProps,
  settings: ReturnType<typeof useRunPanelState>,
) {
  const { canvas } = props
  return useRunExecution({
    workspaceId: props.workspaceId,
    canvasId: canvas?.id ?? '',
    canvasVersion: canvas?.version ?? 0,
    profile: settings.profile,
    selectedGrantId: settings.selectedGrantId,
    grant: settings.media ? undefined : settings.grant,
    canWrite: props.canWrite,
    canvas,
    readable: settings.readable,
    onMutated: props.onMutated,
  })
}
