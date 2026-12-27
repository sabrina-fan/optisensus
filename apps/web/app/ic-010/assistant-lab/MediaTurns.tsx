import { HypitBuild } from './HypitBuild.tsx'
import { asRecord } from '../../../lib/identity-client.ts'
import { MediaResult } from './MediaResult.tsx'
import { MediaApproval } from './MediaApproval.tsx'
import { HypitApproval, type HypitScope } from './HypitApproval.tsx'
import { HypitResult } from './HypitResult.tsx'
import type { useMediaChat, MediaTurn } from './use-media-chat.ts'
import { hypitPermission } from './media-tools.ts'

type Props = { scope: HypitScope; chat: ReturnType<typeof useMediaChat> }
function inspection(turn: MediaTurn | undefined) {
  const tool = turn?.tool
  if (tool?.name !== 'hypit_media_inspect') return
  const result = asRecord(tool.result)
  const args = asRecord(result?.arguments) ?? result
  if (args?.action === 'cut' || args?.action === 'tiles') return args
  return undefined
}
function unsafeCheck(turn?: MediaTurn) {
  return (
    turn?.tool?.name === 'hypit_build_svml' &&
    asRecord(asRecord(turn.tool.result)?.arguments)?.checkOnly !== true
  )
}
function approval({ scope, chat }: Props) {
  const args = inspection(chat.last)
  if (unsafeCheck(chat.last)) return <p role="alert">只允许校验工程。</p>
  if (args) return <HypitApproval state={chat} args={args} scope={scope} />
  const name = chat.last?.tool?.name ?? ''
  if (hypitPermission(name) || !scope.grant.allowedTools.includes(name))
    return <p role="alert">工具不在当前授权范围内。</p>
  return (
    <MediaApproval
      workspaceId={scope.workspaceId}
      canvas={scope.canvas}
      state={chat}
      allowed={scope.grant.allowedNodeIds}
      canWrite={scope.canWrite}
    />
  )
}
export function MediaTurns(props: HypitScope & Pick<Props, 'chat'>) {
  const { chat, ...scope } = props
  const checked = chat.cursor?.checked
  const turns = chat.history?.turns ?? []
  return (
    <>
      {turns.map((turn, i) => {
        const result = inspection(turn)
        const current = i === turns.length - 1
        return (
          <div key={i}>
            <strong>
              第 {i + 1} 轮 · {turn.question}
            </strong>
            {result && typeof result.status === 'string' ? (
              <HypitResult result={result} scope={scope} />
            ) : (
              <MediaResult turn={turn} current={current} />
            )}
          </div>
        )
      })}
      {chat.pending ? <div key={chat.cursor?.key}>{approval({ chat, scope })}</div> : null}
      {scope.canWrite && scope.grant.allowedTools.includes('hypit_build_svml') && (
        <HypitBuild key={checked?.turnKey ?? 'history'} scope={scope} checked={checked} />
      )}
    </>
  )
}
