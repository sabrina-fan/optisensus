import { mediaGrant, mediaTool, hypitPermission } from './media-tools.ts'
import { useEffect, useState, useEffectEvent } from 'react'
import { createGrant, listGrants, revokeGrant } from './assistant-api.ts'
import { ASSISTANT_TOOL_OPTIONS, type AssistantGrant } from './assistant-types.ts'

type GrantNotice = { state: 'ok' | 'error'; message: string } | null
type GrantToken = { value: string; grantId: string }

type GrantFormInput = {
  workspaceId: string
  canvasId: string
  version: number | undefined
  nodeIds: readonly string[]
  selectedTools: readonly string[]
  selectedNodes: readonly string[]
  setToken: (value: GrantToken | null) => void
  setNotice: (value: GrantNotice) => void
  setBusy: (value: boolean) => void
  refreshGrants: () => Promise<void>
  onMutated: () => void
}

type GrantRevokeInput = {
  workspaceId: string
  canvasId: string
  token: GrantToken | null
  setToken: (value: GrantToken | null) => void
  setNotice: (value: GrantNotice) => void
  setBusy: (value: boolean) => void
  refreshGrants: () => Promise<void>
  onMutated: () => void
}

function toggle(list: readonly string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value]
}

function errorNotice(prefix: string, message: string, code: string): GrantNotice {
  return { state: 'error', message: `${message}（${code}）` }
}

function useGrantForm(canvasId: string, nodeIds: readonly string[]) {
  const [selectedTools, setSelectedTools] = useState<string[]>(['get_canvas_summary'])
  const [selectedNodes, setSelectedNodes] = useState<string[]>([])
  const [token, setToken] = useState<GrantToken | null>(null)
  const [notice, setNotice] = useState<GrantNotice>(null)

  const initialNodes = useEffectEvent(() => setSelectedNodes([...nodeIds]))
  useEffect(() => {
    setSelectedTools(['get_canvas_summary'])
    initialNodes()
    setToken(null)
    setNotice(null)
    // 仅在切换画布时重置授权范围表单。
  }, [canvasId])

  return {
    selectedTools,
    selectedNodes,
    token,
    notice,
    setToken,
    setNotice,
    toggleTool: (name: string) => {
      if ((name === 'analyze_video' || hypitPermission(name)) && !selectedTools.includes(name))
        setSelectedNodes([])
      setSelectedTools((previous) =>
        toggle(
          previous.filter((item) => !!mediaTool(item) === !!mediaTool(name)),
          name,
        ),
      )
    },
    toggleNode: (id: string) => setSelectedNodes((previous) => toggle(previous, id)),
  }
}

function useGrantRecords(
  workspaceId: string,
  canvasId: string,
  refreshKey: number,
  onGrantsChange: (grants: AssistantGrant[]) => void,
  reportNotice: (notice: GrantNotice) => void,
) {
  const [grants, setGrants] = useState<AssistantGrant[]>([])

  useEffect(() => {
    let active = true
    if (!canvasId) {
      setGrants([])
      onGrantsChange([])
      return
    }
    void listGrants(workspaceId, canvasId).then((result) => {
      if (!active) return
      if (!result.ok) {
        setGrants([])
        onGrantsChange([])
        reportNotice(errorNotice('授权', result.error.message, result.error.code))
        return
      }
      setGrants(result.value)
      onGrantsChange(result.value)
    })
    return () => {
      active = false
    }
  }, [workspaceId, canvasId, refreshKey, onGrantsChange, reportNotice])

  async function refreshGrants(): Promise<void> {
    if (!canvasId) return
    const result = await listGrants(workspaceId, canvasId)
    const updated = result.ok ? result.value : []
    setGrants(updated)
    onGrantsChange(updated)
  }

  return { grants, refreshGrants }
}

function useGrantCreate(input: GrantFormInput): () => void {
  async function create(): Promise<void> {
    if (!input.canvasId) return
    input.setBusy(true)
    input.setNotice(null)
    const allowedTools = ASSISTANT_TOOL_OPTIONS.filter((item) => input.selectedTools.includes(item.name)).map(
      (item) => item.name,
    )
    const allowedNodeIds = input.nodeIds.filter((id) => input.selectedNodes.includes(id))
    const result = await createGrant(input.workspaceId, input.canvasId, {
      allowedTools,
      allowedNodeIds,
      ...(allowedTools.includes('analyze_video') && input.version !== undefined
        ? { videoAnalysisVersion: input.version }
        : {}),
    })
    input.setBusy(false)
    if (!result.ok) {
      input.setNotice(errorNotice('授权', result.error.message, result.error.code))
      return
    }
    const media = mediaGrant(allowedTools)
    input.setToken(result.value.token ? { value: result.value.token, grantId: result.value.grant.id } : null)
    input.setNotice({
      state: 'ok',
      message: media ? '媒体授权已创建，请在下方选择授权后提问。' : '授权已创建，令牌仅显示一次。',
    })
    await input.refreshGrants()
    input.onMutated()
  }
  return () => void create()
}

function useGrantRevoke(input: GrantRevokeInput): (grant: AssistantGrant) => void {
  async function revoke(grant: AssistantGrant): Promise<void> {
    input.setBusy(true)
    input.setNotice(null)
    const result = await revokeGrant(input.workspaceId, input.canvasId, grant.id, grant.revision)
    input.setBusy(false)
    if (!result.ok) {
      input.setNotice(errorNotice('授权', result.error.message, result.error.code))
      return
    }
    if (input.token?.grantId === grant.id) input.setToken(null)
    input.setNotice({ state: 'ok', message: '授权已撤销，后续助手与 MCP 请求立即停止。' })
    await input.refreshGrants()
    input.onMutated()
  }
  return (grant) => void revoke(grant)
}

export function useGrantPanelState(input: {
  workspaceId: string
  canvasId: string
  version: number | undefined
  nodeIds: readonly string[]
  refreshKey: number
  onGrantsChange: (grants: AssistantGrant[]) => void
  onMutated: () => void
}) {
  const [busy, setBusy] = useState(false)
  const form = useGrantForm(input.canvasId, input.nodeIds)
  const records = useGrantRecords(
    input.workspaceId,
    input.canvasId,
    input.refreshKey,
    input.onGrantsChange,
    form.setNotice,
  )
  const onCreate = useGrantCreate({
    workspaceId: input.workspaceId,
    canvasId: input.canvasId,
    version: input.version,
    nodeIds: input.nodeIds,
    selectedTools: form.selectedTools,
    selectedNodes: form.selectedNodes,
    setToken: form.setToken,
    setNotice: form.setNotice,
    setBusy,
    refreshGrants: records.refreshGrants,
    onMutated: input.onMutated,
  })
  const onRevoke = useGrantRevoke({
    workspaceId: input.workspaceId,
    canvasId: input.canvasId,
    token: form.token,
    setToken: form.setToken,
    setNotice: form.setNotice,
    setBusy,
    refreshGrants: records.refreshGrants,
    onMutated: input.onMutated,
  })
  return { form, grants: records.grants, busy, onCreate, onRevoke }
}
