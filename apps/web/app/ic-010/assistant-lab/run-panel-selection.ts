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

function restoreStoredSelection(state: SelectionSync) {
  if (state.loaded.current === state.storageKey) return
  const id = sessionStorage.getItem(state.storageKey) ?? ''
  if (id && !state.grants.some((g) => g.canvasId === state.canvasId)) return
  state.loaded.current = state.storageKey
  const model = sessionStorage.getItem(state.storageKey + ':' + id)
  if (model && state.capabilities.some((c) => c.profileKey === model)) state.selectCapabilityProfile(model)
  const restored = activeGrantOf(state.grants, state.canvasId, id)?.id ?? ''
  state.selectedGrantRef.current = restored
  state.selectGrant(restored)
  state.grantIdentityRef.current = grantIdentity(activeGrantOf(state.grants, state.canvasId, restored))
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
    const grant = props.grants.find((item) => item.id === id)
    if (selectedGrantRef.current !== id) setGrantSwitch((value) => value + 1)
    selectedGrantRef.current = id
    grantIdentityRef.current = grantIdentity(activeGrantOf(props.grants, props.canvasId, id))
    selectGrant(id)
    if (grant && grant.status === 'active') {
      sessionStorage.setItem(props.storageKey, id)
      sessionStorage.setItem(props.storageKey + ':' + id, props.profileKey)
    } else sessionStorage.removeItem(props.storageKey)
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
