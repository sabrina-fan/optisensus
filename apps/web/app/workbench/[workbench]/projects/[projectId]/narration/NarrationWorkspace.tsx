import { createHash } from 'node:crypto'
import { cookies } from 'next/headers.js'
import { readSessionCookie } from '../../../../../../lib/api-base.ts'
import { StudioWorkspace } from './StudioWorkspace.tsx'

type WorkspaceProps = Omit<React.ComponentProps<typeof StudioWorkspace>, 'returnScope'>

export async function NarrationWorkspace(props: WorkspaceProps) {
  const cookie = props.canWrite ? readSessionCookie(await cookies()) : undefined
  const returnScope = cookie
    ? createHash('sha256')
        .update(JSON.stringify(['jm-return', cookie, props.workspaceId, props.projectId]))
        .digest('hex')
    : null
  return <StudioWorkspace key={returnScope} {...props} returnScope={returnScope} />
}
