import { createHash } from 'node:crypto'

export function hypitSessionKey(cookie: string, workspaceId: string, projectId: string) {
  return (
    'hypit:' +
    createHash('sha256')
      .update(JSON.stringify([cookie, workspaceId, projectId]))
      .digest('hex')
  )
}
