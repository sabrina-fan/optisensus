import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'

export type WorkbenchSessionUser = { id: string; name: string; email: string }
export type SessionIdentity = { accountKey: string; name: string; email: string }

// 仅用于区分展示资料相同的账号。权限复核和历史归属仍使用原始账号 ID。
export function sessionAccountKey(id: string): string {
  return bytesToHex(sha256(utf8ToBytes('optisensus.workbench.session.v1:' + id)))
}

export function sessionIdentity({ id, name, email }: WorkbenchSessionUser): SessionIdentity {
  return { accountKey: sessionAccountKey(id), name, email }
}
