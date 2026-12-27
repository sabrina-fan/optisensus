import type { BusinessTransaction } from './prisma.mts'

// 同一事务中沿用提示词 upsert 的更新时间，只在 JSONB 内容变化时递增版本。
export async function replaceIcSkills(
  tx: BusinessTransaction,
  key: { workspaceId: string; ownerNamespace: string },
  skills: readonly unknown[],
  updatedAt: unknown,
): Promise<void> {
  if (!(updatedAt instanceof Date)) throw new Error('系统提示词更新时间无效')
  await tx.icSystemPrompts.updateMany({
    where: { workspaceId: key.workspaceId, ownerNamespace: key.ownerNamespace, skills: { not: skills } },
    data: { skills, skillsVersion: { increment: 1n }, updatedAt },
  })
}
