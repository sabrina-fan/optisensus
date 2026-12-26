export type CleanupStep = () => Promise<void> | void

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function cleanupAll(steps: readonly CleanupStep[]): Promise<unknown[]> {
  const failures: unknown[] = []
  for (const step of steps) {
    try {
      await step()
    } catch (error) {
      failures.push(error)
    }
  }
  return failures
}

export async function closeResources(steps: readonly CleanupStep[]): Promise<void> {
  const failures = await cleanupAll(steps)
  if (failures.length === 0) return
  if (failures.length === 1) throw failures[0]
  throw new AggregateError(failures, `资源清理失败：${failures.map(messageOf).join('；')}`)
}

export async function failWithCleanup(primary: unknown, steps: readonly CleanupStep[]): Promise<never> {
  const failures = await cleanupAll(steps)
  if (failures.length === 0) throw primary
  throw new AggregateError(
    [primary, ...failures],
    `启动失败且清理失败：${messageOf(primary)}；${failures.map(messageOf).join('；')}`,
    { cause: primary },
  )
}

export function onceCleanup(action: () => Promise<void>): () => Promise<void> {
  let promise: Promise<void> | undefined
  return () => (promise ??= action())
}
