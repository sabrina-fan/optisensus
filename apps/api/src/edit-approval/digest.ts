import { canonicalJson, sha256Hex } from '../mp-003-contract-common.ts'

export function digestOf(value: unknown): string {
  return sha256Hex(canonicalJson(value))
}
