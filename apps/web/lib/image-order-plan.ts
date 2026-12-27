// 这里的上限只约束单次 MP-005 请求。总数由各入口校验。
export function imageOrderPlan(total: number, limit: number | undefined) {
  if (!Number.isSafeInteger(total) || total < 1 || total > 15) return
  if (!limit || !Number.isSafeInteger(limit) || limit < 1 || limit > 10) return
  const split = total > limit
  const orders = split ? total : 1
  return {
    total,
    limit,
    orders,
    split,
    perOrder: split ? 1 : total,
    summary: `共 ${total} 张 · 单笔上限 ${limit} 张 · ${orders} 笔`,
  }
}
