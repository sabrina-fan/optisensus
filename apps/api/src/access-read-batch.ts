type Row = Record<string, unknown>
type Request<Filter> = {
  filter: Filter
  resolve: (rows: Row[]) => void
  reject: (error: unknown) => void
}

// 一个读取器只服务一个客户端和一种查询。每轮结束即丢弃，不跨请求缓存权限。
export function batchReads<K extends string>(
  keys: readonly K[],
  query: (filters: Record<K, string>[]) => Promise<Row[]>,
) {
  type Filter = Record<K, string>
  let pending: Request<Filter>[] | undefined
  const keyOf = (row: Row) => JSON.stringify(keys.map((key) => row[key]))

  async function flush(group: Request<Filter>[]) {
    if (pending === group) pending = undefined
    try {
      // 查询与分发使用完全相同的字段，避免同项目、不同空间或工作台串读。
      const filters = group.map(({ filter }) => filter)
      const results = new Map<string, Row[]>()
      for (const row of await query(filters)) {
        const key = keyOf(row)
        const rows = results.get(key)
        if (rows) rows.push(row)
        else results.set(key, [row])
      }
      for (const request of group) request.resolve(results.get(keyOf(request.filter)) ?? [])
    } catch (error) {
      for (const request of group) request.reject(error)
    }
  }

  return (filter: Filter) =>
    new Promise<Row[]>((resolve, reject) => {
      if (!pending) {
        const group: Request<Filter>[] = []
        pending = group
        setImmediate(() => void flush(group))
      }
      pending.push({ filter, resolve, reject })
      if (pending.length >= 64) pending = undefined
    })
}
