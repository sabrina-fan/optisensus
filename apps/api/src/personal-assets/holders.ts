import { randomUUID } from 'node:crypto'

export const entryPrefix = 'personal-entry:'
const referencePrefix = 'personal-ref:'

export const personalOutboxPrefixes = [
  { holderId: { startsWith: referencePrefix } },
  { holderId: { startsWith: entryPrefix } },
]

export function entryHolder(entryId: string): string {
  return `${entryPrefix}${entryId}`
}

export function referenceHolder(referenceId: string, generation = 1): string {
  if (generation <= 1) return `${referencePrefix}${referenceId}`
  return `${referencePrefix}${referenceId}:g${generation}:${randomUUID().slice(0, 8)}`
}
