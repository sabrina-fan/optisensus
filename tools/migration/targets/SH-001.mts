import { sample } from '../sample.mts'
import { historyRetentionExpiry, historyIsRestorable } from '../../../apps/api/src/project-history/rules.ts'
sample(([deletedAt, now]: [string, string]) =>
  historyIsRestorable(
    { deletedAt, expiresAt: historyRetentionExpiry(deletedAt), purgedAt: null },
    new Date(now),
  ),
)
