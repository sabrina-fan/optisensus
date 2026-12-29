export type AuthoringTarget = {
  actor?: string
  workspaceId: string
  projectId: string
  taskId?: string | null
  taskVersion?: number
  roundKey?: string | null
}

type ResolvedTarget = {
  actor: string
  workspaceId: string
  projectId: string
  taskId: string | null
  taskVersion: number
  roundKey: string | null
}

export type AuthoringTicket = Readonly<ResolvedTarget & { epoch: number }>

export type AuthoringLease = Readonly<{
  key: string
  token: number
  ticket: AuthoringTicket
}>

export type AuthoringTaskIdentity = {
  id: string
  version: number
  round_key?: string | null
}

function resolveTarget(target: AuthoringTarget): ResolvedTarget {
  return {
    actor: target.actor ?? '',
    workspaceId: target.workspaceId,
    projectId: target.projectId,
    taskId: target.taskId ?? null,
    taskVersion: target.taskVersion ?? 0,
    roundKey: target.roundKey ?? null,
  }
}

function identityOf(target: ResolvedTarget): string {
  return [
    target.actor,
    target.workspaceId,
    target.projectId,
    target.taskId ?? '',
    target.roundKey ?? '',
  ].join('\0')
}

// 作者作用域：任务/项目身份变化立即作废旧租约，防止迟到回执和重复提交。
export class AuthoringScope {
  private target: ResolvedTarget
  private epoch = 0
  private leaseSequence = 0
  private leases = new Map<string, { token: number; ticket: AuthoringTicket }>()

  constructor(target: AuthoringTarget) {
    this.target = resolveTarget(target)
  }

  sync(target: AuthoringTarget): void {
    const next = resolveTarget(target)
    if (identityOf(next) !== identityOf(this.target)) {
      this.epoch += 1
      this.leases.clear()
    }
    this.target = next
  }

  invalidate(): void {
    this.epoch += 1
    this.leases.clear()
  }

  // 当前动作自身产生了新的任务/轮次身份时，只保留该租约并作废其余旧请求。
  transition(lease: AuthoringLease, target: AuthoringTarget): boolean {
    if (!this.isActive(lease)) return false
    const next = resolveTarget(target)
    if (identityOf(next) === identityOf(this.target)) {
      this.target = next
      const active = this.leases.get(lease.key)
      if (active) this.leases.set(lease.key, { ...active, ticket: { ...active.ticket, ...next } })
      return true
    }
    this.epoch += 1
    this.leases.clear()
    this.target = next
    this.leases.set(lease.key, {
      token: lease.token,
      ticket: { epoch: this.epoch, ...next },
    })
    return true
  }

  transitionTask(lease: AuthoringLease, task: AuthoringTaskIdentity): boolean {
    return this.transition(lease, {
      actor: this.target.actor,
      workspaceId: this.target.workspaceId,
      projectId: this.target.projectId,
      taskId: task.id,
      taskVersion: task.version,
      roundKey: task.round_key ?? null,
    })
  }

  get currentTaskId(): string | null {
    return this.target.taskId
  }

  get busy(): boolean {
    return this.leases.size > 0
  }

  capture(): AuthoringTicket {
    return { epoch: this.epoch, ...this.target }
  }

  isCurrent(ticket: AuthoringTicket): boolean {
    return ticket.epoch === this.epoch
  }

  isTask(taskId: string): boolean {
    return this.target.taskId === taskId
  }

  begin(key: string, exclusive = false): AuthoringLease | null {
    if (this.leases.has(key) || (exclusive && this.leases.size > 0)) return null
    const ticket = this.capture()
    const token = ++this.leaseSequence
    this.leases.set(key, { token, ticket })
    return { key, token, ticket }
  }

  isActive(lease: AuthoringLease): boolean {
    const active = this.leases.get(lease.key)
    return active?.token === lease.token && active.ticket.epoch === this.epoch
  }

  finish(lease: AuthoringLease): boolean {
    if (!this.isActive(lease)) return false
    this.leases.delete(lease.key)
    return true
  }
}

export type AuthoringTask<T> = {
  scope: AuthoringScope
  key: string
  exclusive?: boolean
  start?: () => void
  work: (lease: AuthoringLease) => Promise<T>
  success?: (result: T, lease: AuthoringLease) => void | Promise<void>
  failure?: (error: unknown, lease: AuthoringLease) => void | Promise<void>
  finish?: () => void | Promise<void>
}

export async function runAuthoringTask<T>(task: AuthoringTask<T>): Promise<T | undefined> {
  const lease = task.scope.begin(task.key, task.exclusive)
  if (!lease) return undefined
  task.start?.()
  try {
    const result = await task.work(lease)
    if (task.scope.isActive(lease)) await task.success?.(result, lease)
    return result
  } catch (error) {
    if (task.scope.isActive(lease)) await task.failure?.(error, lease)
    return undefined
  } finally {
    if (task.scope.finish(lease)) await task.finish?.()
  }
}
