'use client'

import { mediaTool, mediaGrant, hypitPermission } from './media-tools.ts'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { ASSISTANT_TOOL_OPTIONS, formatTime, type AssistantGrant } from './assistant-types.ts'
import { useGrantPanelState } from './use-grant-panel.ts'
import styles from './AssistantLab.module.css'

type Props = {
  workspaceId: string
  canvas: CanvasProject | null
  canWrite: boolean
  canRevoke?: boolean
  refreshKey: number
  onGrantsChange: (grants: AssistantGrant[]) => void
  onMutated: () => void
  embedded?: boolean | undefined
}

function GrantForm(props: {
  nodes: CanvasProject['document']['nodes']
  selectedTools: readonly string[]
  selectedNodes: readonly string[]
  busy: boolean
  canWrite: boolean
  onToggleTool: (name: string) => void
  onToggleNode: (id: string) => void
  onCreate: () => void
}) {
  const { nodes, selectedTools, selectedNodes, busy, canWrite } = props
  const { inspect, video, ready } = videoSelection(nodes, selectedTools, selectedNodes)
  return (
    <div data-testid="grant-form">
      <ToolPicker selectedTools={selectedTools} onToggleTool={props.onToggleTool} />
      <h3 className={styles.muted}>允许访问的节点</h3>
      {inspect ? (
        <p>请主动勾选已就绪的视频。每次操作单独确认作业上限，临时结果仅在授权内取回，不写入画布。</p>
      ) : video ? (
        <p>请主动勾选已就绪的视频节点。问答时可指定起止时间和精细采样。</p>
      ) : null}
      <div className={styles.checkList} data-testid="grant-node-list">
        {nodes.length === 0 ? <span className={styles.muted}>当前画布无节点</span> : null}
        {nodes.map(({ id, title }) => (
          <label key={id} className={styles.checkItem}>
            <input
              type="checkbox"
              data-testid={`grant-node-${id}`}
              checked={selectedNodes.includes(id)}
              onChange={() => props.onToggleNode(id)}
            />
            {title} · {id}
          </label>
        ))}
      </div>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.primaryButton}
          data-testid="grant-create"
          disabled={busy || !canWrite || !ready || selectedTools.length === 0}
          onClick={props.onCreate}
        >
          {busy ? '创建中…' : mediaGrant(selectedTools) ? '创建媒体授权' : '创建 MCP 授权'}
        </button>
        <span className={styles.muted}>
          {mediaGrant(selectedTools)
            ? '仅允许使用项目已授权的素材。'
            : '创建后令牌仅显示一次，服务端仅保存哈希。'}
        </span>
      </div>
    </div>
  )
}

function GrantTokenBox({ token, grantId }: { token: string; grantId: string }) {
  return (
    <div className={styles.tokenBox} data-testid="grant-token" data-grant-id={grantId}>
      <div className={styles.muted}>一次性 MCP 令牌（刷新后不再显示）</div>
      <div className={styles.mono} data-testid="grant-token-value">
        {token}
      </div>
    </div>
  )
}

function GrantList(props: {
  grants: readonly AssistantGrant[]
  busy: boolean
  canWrite: boolean
  onRevoke: (grant: AssistantGrant) => void
}) {
  if (props.grants.length === 0) {
    return (
      <p className={styles.hint} data-testid="grant-empty">
        当前画布还没有授权记录。
      </p>
    )
  }
  return (
    <ul className={styles.cardList} data-testid="grant-list">
      {props.grants.map((grant) => (
        <li
          key={grant.id}
          className={`${styles.card} ${styles.grantRecord}`}
          data-testid={`grant-row-${grant.id}`}
          data-status={grant.status}
          data-revision={grant.revision}
        >
          <div className={styles.row}>
            <span className={styles.mono}>{grant.id}</span>
            <span className={styles.badge} data-status={grant.status}>
              {grant.status === 'active' ? '有效' : '已撤销'} · rev {grant.revision}
            </span>
            {grant.status === 'active' ? (
              <button
                type="button"
                className={styles.dangerButton}
                data-testid={`grant-revoke-${grant.id}`}
                disabled={props.busy || !props.canWrite}
                onClick={() => props.onRevoke(grant)}
              >
                立即撤权
              </button>
            ) : null}
          </div>
          <div className={styles.muted}>工具：{grant.allowedTools.join('、') || '无'}</div>
          <div className={styles.muted}>节点：{grant.allowedNodeIds.join('、') || '无'}</div>
          <div className={styles.muted}>
            创建 {formatTime(grant.createdAt)} · 撤销 {formatTime(grant.revokedAt)}
          </div>
        </li>
      ))}
    </ul>
  )
}

function McpInstructions() {
  return (
    <details className={styles.techDetails} data-testid="mcp-instructions">
      <summary>独立连接说明</summary>
      <p className={styles.hint}>
        独立 MCP 客户端向业务 API 的 <span className={styles.mono}>/v1/mcp/canvas</span> 发送 JSON-RPC 2.0
        请求，携带 <span className={styles.mono}>Authorization: Bearer &lt;令牌&gt;</span>。
        客户端只能使用授权范围内的工具与节点。写操作需确认后才生效，撤销授权后将拒绝后续请求。请勿向他人分享令牌。
      </p>
    </details>
  )
}

function GrantIntro({ embedded }: { embedded?: boolean | undefined }) {
  if (embedded) {
    return (
      <>
        <h2 className={styles.panelTitle}>工具授权</h2>
        <p className={styles.hint}>为助手开放指定工具与节点。仅勾选范围内的操作可用，撤销后立即生效。</p>
      </>
    )
  }
  return (
    <>
      <div className={styles.panelHeader}>
        <h2 className={styles.panelTitle}>2. 独立 MCP 工具授权</h2>
        <span className={styles.muted}>写操作限定在工具与节点交集内</span>
      </div>
      <p className={styles.hint}>
        为当前画布创建独立授权：仅勾选的工具可被服务端助手或 MCP
        调用，目标节点必须在允许清单内；撤销后立即生效。
      </p>
    </>
  )
}

function GrantRecords(props: {
  grants: readonly AssistantGrant[]
  busy: boolean
  canWrite: boolean
  onRevoke: (grant: AssistantGrant) => void
}) {
  return (
    <>
      <h3 className={styles.muted}>授权记录</h3>
      <GrantList
        grants={props.grants}
        busy={props.busy}
        canWrite={props.canWrite}
        onRevoke={props.onRevoke}
      />
      <McpInstructions />
    </>
  )
}

export function GrantPanel(props: Props) {
  return <CanvasGrants key={props.canvas?.id} {...props} />
}

function CanvasGrants(props: Props) {
  const { workspaceId, canvas, canWrite, refreshKey, onGrantsChange, onMutated } = props
  const canvasId = canvas?.id ?? ''
  const nodeIds = canvas?.document.nodes.map((node) => node.id) ?? []
  const state = useGrantPanelState({
    workspaceId,
    canvasId,
    version: canvas?.version,
    nodeIds,
    refreshKey,
    onGrantsChange,
    onMutated,
  })

  return (
    <section className={styles.panel} data-testid="assistant-grant-panel">
      <GrantIntro embedded={props.embedded} />
      {!canvas ? (
        <p className={styles.hint} data-testid="grant-no-canvas">
          请先选择或创建画布。
        </p>
      ) : (
        <GrantForm
          nodes={canvas.document.nodes}
          selectedTools={state.form.selectedTools}
          selectedNodes={state.form.selectedNodes}
          busy={state.busy}
          canWrite={canWrite}
          onToggleTool={state.form.toggleTool}
          onToggleNode={state.form.toggleNode}
          onCreate={state.onCreate}
        />
      )}
      {state.form.token ? (
        <GrantTokenBox token={state.form.token.value} grantId={state.form.token.grantId} />
      ) : null}
      {state.form.notice ? (
        <p className={styles.status} data-state={state.form.notice.state} data-testid="grant-message">
          {state.form.notice.message}
        </p>
      ) : null}
      <GrantRecords
        grants={state.grants}
        busy={state.busy}
        canWrite={props.canRevoke ?? canWrite}
        onRevoke={state.onRevoke}
      />
    </section>
  )
}
function ToolPicker(props: { selectedTools: readonly string[]; onToggleTool: (name: string) => void }) {
  const { selectedTools } = props
  return (
    <>
      {' '}
      <h3 className={styles.muted}>工具授权范围</h3>
      <p className={styles.hint}>
        媒体工具仅供画布助手使用，与普通画布工具分开授权。切换类别会清除另一类选择。每次媒体操作都需单独确认。
      </p>
      <div className={styles.checkList} data-testid="grant-tool-list">
        {ASSISTANT_TOOL_OPTIONS.map((tool) => (
          <label key={tool.name} className={styles.checkItem}>
            <input
              type="checkbox"
              data-testid={`grant-tool-${tool.name}`}
              checked={selectedTools.includes(tool.name)}
              onChange={() => props.onToggleTool(tool.name)}
            />
            {tool.label}（
            {mediaTool(tool.name) ? '媒体' : tool.name + ' · ' + (tool.kind === 'read' ? '读' : '写')}）
          </label>
        ))}
      </div>
    </>
  )
}
function videoSelection(
  nodes: CanvasProject['document']['nodes'],
  selectedTools: readonly string[],
  selectedNodes: readonly string[],
) {
  const inspect = selectedTools.some(hypitPermission)
  const video = inspect || selectedTools.includes('analyze_video')
  const ready =
    !video ||
    nodes.some((n) => n.type === 'video' && n.metadata.status === 'success' && selectedNodes.includes(n.id))
  return { inspect, video, ready }
}
