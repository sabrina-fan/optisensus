import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import type { AssistantGrant } from './assistant-types.ts'
import { mediaGrant } from './media-tools.ts'
import type { ScopeContext } from './use-turn-scope.ts'

const READ_NODE_TOOLS = [
  'get_node',
  'get_canvas_summary',
  'query_canvas_nodes',
  'get_selected_nodes',
  'get_connected_nodes',
  'get_upstream_nodes',
  'get_downstream_nodes',
]

export function readableIds(canvas: ScopeContext['canvas'], grant: AssistantGrant | undefined) {
  if (!grant) return []
  const { allowedNodeIds, allowedTools } = grant
  if (mediaGrant(allowedTools) || allowedTools.some((name) => READ_NODE_TOOLS.includes(name)))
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

function activeGrantOf(grants: readonly AssistantGrant[], canvasId: string, id: string) {
  return grants.find((grant) => grant.canvasId === canvasId && grant.id === id && grant.status === 'active')
}

function grantIdentity(grant: AssistantGrant | undefined) {
  return grant ? grant.id + ':' + grant.revision : ''
}

type SelectionSync = {
  grants: readonly AssistantGrant[]
  canvasId: string
  storageKey: string
  capabilities: readonly ModelCapability[]
  selectCapabilityProfile: (key: string) => void
  loaded: MutableRefObject<string>
  selectedGrantRef: MutableRefObject<string>
  grantIdentityRef: MutableRefObject<string>
  selectGrant: (id: string) => void
  setGrantSwitch: Dispatch<SetStateAction<number>>
}

function restoreProfile(
  state: Pick<SelectionSync, 'storageKey' | 'capabilities' | 'selectCapabilityProfile'>,
  id: string,
) {
  const model = sessionStorage.getItem(state.storageKey + ':' + id)
  if (!model) return false
  // 已保存的档案失效时要求重新选择，不把当前模型套到另一份授权上。
  state.selectCapabilityProfile(state.capabilities.some((c) => c.profileKey === model) ? model : '')
  return true
}

function restoreStoredSelection(state: SelectionSync) {
  if (state.loaded.current === state.storageKey) return
  const id = sessionStorage.getItem(state.storageKey) ?? ''
  if (id && !state.grants.some((g) => g.canvasId === state.canvasId)) return
  state.loaded.current = state.storageKey
  const grant = activeGrantOf(state.grants, state.canvasId, id)
  const restored = grant?.id ?? ''
  restoreProfile(state, restored)
  state.selectedGrantRef.current = restored
  state.selectGrant(restored)
  state.grantIdentityRef.current = grantIdentity(grant)
}

function refreshActiveGrant(state: SelectionSync) {
  const current = activeGrantOf(state.grants, state.canvasId, state.selectedGrantRef.current)
  const nextIdentity = grantIdentity(current)
  if (state.grantIdentityRef.current && state.grantIdentityRef.current !== nextIdentity)
    state.setGrantSwitch((value) => value + 1)
  if (!current && state.selectedGrantRef.current) {
    state.selectedGrantRef.current = ''
    state.selectGrant('')
  }
  state.grantIdentityRef.current = nextIdentity
}

type GrantSelectionInput = {
  grants: readonly AssistantGrant[]
  canvasId: string
  storageKey: string
  capabilities: readonly ModelCapability[]
  profileKey: string
  selectCapabilityProfile: (key: string) => void
}

export function useGrantSelection(props: GrantSelectionInput) {
  const [selectedGrantId, selectGrant] = useState('')
  const [profileSwitch, setProfileSwitch] = useState(0)
  const [grantSwitch, setGrantSwitch] = useState(0)
  const selectedGrantRef = useRef('')
  const grantIdentityRef = useRef('')
  const loaded = useRef('')

  function setSelectedGrantId(id: string) {
    const grant = activeGrantOf(props.grants, props.canvasId, id)
    if (id && !grant) return
    if (selectedGrantRef.current !== id) setGrantSwitch((value) => value + 1)
    selectedGrantRef.current = id
    grantIdentityRef.current = grantIdentity(grant)
    selectGrant(id)
    if (grant) sessionStorage.setItem(props.storageKey, id)
    else sessionStorage.removeItem(props.storageKey)
    if (!restoreProfile(props, id) && grant && props.profileKey)
      sessionStorage.setItem(props.storageKey + ':' + id, props.profileKey)
  }

  useEffect(() => {
    const state: SelectionSync = {
      grants: props.grants,
      canvasId: props.canvasId,
      storageKey: props.storageKey,
      capabilities: props.capabilities,
      selectCapabilityProfile: props.selectCapabilityProfile,
      loaded,
      selectedGrantRef,
      grantIdentityRef,
      selectGrant,
      setGrantSwitch,
    }
    if (!state.capabilities.length || !state.canvasId) return
    restoreStoredSelection(state)
    refreshActiveGrant(state)
  }, [props.grants, props.canvasId, props.storageKey, props.capabilities, props.selectCapabilityProfile])

  const activeGrants = props.grants.filter(
    (grant) => grant.canvasId === props.canvasId && grant.status === 'active',
  )
  return {
    selectedGrantId,
    setSelectedGrantId,
    profileSwitch,
    grantSwitch,
    bumpProfile: () => setProfileSwitch((value) => value + 1),
    activeGrants,
  }
}
