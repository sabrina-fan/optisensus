// 已有的 pending 和 done 样例都没有租约或重试计划。
export const holdOutboxDefaults = {
  leaseOwner: null,
  leaseExpiresAt: null,
  leaseToken: null,
  maxAttempts: 3,
  nextAttemptAt: null,
  lastErrorCode: null,
  deadLetteredAt: null,
} as const
