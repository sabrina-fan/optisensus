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
import { readableIds, useGrantSelection } from './run-panel-selection.ts'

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
  const [skill, setSkill] = useState<string | string[]>('')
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

function useToolMode(granted: boolean) {
  const [toolMode, setToolMode] = useState<ToolMode>(granted ? 'auto' : 'native')
  const hadGrant = useRef(granted)
  useEffect(() => {
    if (granted && !hadGrant.current) setToolMode('auto')
    hadGrant.current = granted
  }, [granted])
  return { toolMode, setToolMode }
}

type TurnExecutionContext = {
  input: RunInput
  draft: TurnDraft
  dialog: ReturnType<typeof useDialog>
  reasoning: Reasoning
  toolMode: ToolMode
  systemSkill: string | string[]
  setResult: (result: AssistantRunResponse | null) => void
  setSkill: (skill: string) => void
  submit: ReturnType<typeof useSubmission>['submit']
  clear: () => void
  busy: boolean
  disabled: boolean
}

async function executeTurn(context: TurnExecutionContext, answers?: number[]) {
  const { input, draft, dialog, reasoning, toolMode, systemSkill } = context
  const question = submittedText(dialog.interaction.questions, answers, draft.message)
  if (!question || !input.profile || context.busy || context.disabled) return
  const sourceKey = dialog.key
  const fields = submissionFields(draft, answers)
  const turn = turnPayload(input.profile, input.selectedGrantId, question, fields.selectedNodeIds, {
    previousTurnKey: dialog.key,
    reasoning,
  })
  if (turn instanceof Error)
    return draft.setError({ code: 'INVALID_MODEL_PARAMETERS', message: turn.message })
  const payload = {
    ...turn,
    ...fields,
    ...(input.grant ? { toolMode } : {}),
    ...(systemSkill && { systemSkill }),
  }
  draft.setError(null)
  const sent = await context.submit(payload)
  if (!sent) return
  const { response, key } = sent
  if (!response.ok) {
    context.setResult(null)
    draft.setError(response.error)
    input.onMutated()
    return
  }
  context.clear()
  draft.reset()
  context.setSkill('')
  dialog.append(key, question, dialogResponse(response.value, systemSkill), sourceKey)
  context.setResult(response.value)
  input.onMutated()
}

function useTurnRequest(input: RunInput, draft: TurnDraft, reasoning: Reasoning) {
  const { scope, summary, approval } = draft
  const [result, setResult] = useState<AssistantRunResponse | null>(null)
  const { toolMode, setToolMode } = useToolMode(Boolean(input.grant))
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
  const context: TurnExecutionContext = {
    input,
    draft,
    dialog,
    reasoning,
    toolMode,
    systemSkill,
    setResult,
    setSkill,
    submit,
    clear,
    busy,
    disabled,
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
    submitting: running,
    busy,
    disabled,
    execute: (answers?: number[]) => executeTurn(context, answers),
  }
}

export function useRunExecution(input: RunInput) {
  const [reasoning, setReasoning] = useState<Reasoning>('profile')
  const draft = useTurnDraft(input)
  const { scope, summary, message, error, setError, changeMessage, reset, approval, setApproval } = draft
  const request = useTurnRequest(input, draft, reasoning)
  const { dialog, submitting, busy, disabled, execute, cancel, clear } = request
  const { result, setResult, toolMode, setToolMode } = request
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
      request.skill.setSkill('')
      setApproval('')
      summary.setAccepted(false)
      setError(null)
      setResult(null)
    },
    submitting,
    running: busy,
    ...request.skill,
    systemSkill: typeof request.skill.systemSkill === 'string' ? request.skill.systemSkill : '',
    selectedSkills: Array.isArray(request.skill.systemSkill) ? request.skill.systemSkill : [],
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
      if (submitting) return
      cancel()
      clear()
      reset()
      setResult(null)
      request.skill.setSkill('')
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
export function useRunPanelState(props: PanelInput) {
  const canvasId = props.canvas?.id ?? ''
  const text = useTextCapabilities(props.workspaceId)
  const storageKey = 'ica-choice:' + props.workspaceId + ':' + canvasId
  const selection = useGrantSelection({
    grants: props.grants,
    canvasId,
    storageKey,
    capabilities: text.capabilities,
    profileKey: text.profileKey,
    selectCapabilityProfile: text.setProfileKey,
  })

  const profile = text.capabilities.find((item) => item.profileKey === text.profileKey)
  const grant = selection.activeGrants.find((item) => item.id === selection.selectedGrantId)
  const media = grant && mediaGrant(grant.allowedTools) ? grant : undefined
  return {
    ...text,
    setProfileKey: (key: string) => {
      if (key !== text.profileKey) selection.bumpProfile()
      sessionStorage.setItem(storageKey + ':' + (grant?.id ?? ''), key)
      text.setProfileKey(key)
    },
    profileSwitch: selection.profileSwitch,
    grantSwitch: selection.grantSwitch,
    profile,
    media,
    grant,
    activeGrants: selection.activeGrants,
    selectedGrantId: grant?.id ?? '',
    setSelectedGrantId: selection.setSelectedGrantId,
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
