import { createHash } from 'node:crypto'
export function digest(...parts: string[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('base64url')
}

export function archivePrefix(actor: string, namespace: string) {
  return 'ref_ic_' + digest(actor, namespace).slice(0, 24) + '_'
}
