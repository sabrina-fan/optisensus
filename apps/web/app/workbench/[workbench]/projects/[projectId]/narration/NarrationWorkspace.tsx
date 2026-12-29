import { loadWorkbench } from '../../../../workbench-session.ts'
import { createHash } from 'node:crypto'
import { cookies } from 'next/headers.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../../../lib/api-base.ts'
import { StudioWorkspace } from './StudioWorkspace.tsx'

type WorkspaceProps = Omit<React.ComponentProps<typeof StudioWorkspace>, 'returnScope' | 'actor'>

export async function NarrationWorkspace(props: WorkspaceProps) {
  const cookie = readSessionCookie(await cookies())
  const base = resolveBusinessApiBase()
  const session = cookie && base ? await loadWorkbench(base, cookie) : null
  if (session?.kind !== 'data')
    return (
      <p>
        暂时无法核对账号。
        <a
          href={
            '/workbench/jm?projectId=' +
            encodeURIComponent(props.projectId) +
            '&workspaceId=' +
            encodeURIComponent(props.workspaceId)
          }
        >
          重新加载
        </a>{' '}
        <span aria-hidden="true">·</span> <a href="/workbench">返回工作台</a>
      </p>
    )
  const actorFingerprint = createHash('sha256').update(session.data.user.id).digest('hex')
  const returnScope =
    props.canWrite && cookie
      ? createHash('sha256')
          .update(JSON.stringify(['jm-return', cookie, props.workspaceId, props.projectId]))
          .digest('hex')
      : null
  return (
    <StudioWorkspace
      key={JSON.stringify([actorFingerprint, props.workspaceId, props.projectId, returnScope])}
      actor={actorFingerprint}
      {...props}
      returnScope={returnScope}
    />
  )
}
