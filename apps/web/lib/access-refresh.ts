import { asRecord } from './identity-client.ts'

export function refreshDeniedAccess(response: Response, payload: unknown) {
  if (response.status !== 403) return
  const code = asRecord(payload)?.code
  if (code === 'ROLE_FORBIDDEN' || code === 'WORKBENCH_FORBIDDEN' || code === 'PROJECT_FORBIDDEN') {
    window.location.reload()
  }
}
