import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'

export type ClientActionSnapshot<Activity, Failure> = {
  readonly busy: boolean
  readonly activity: Activity | null
  readonly error: Failure | null
}

export type ClientActionOutcome<Failure> =
  | { readonly status: 'success' }
  | { readonly status: 'ignored' }
  | { readonly status: 'stale' }
  | { readonly status: 'failure'; readonly error: Failure }

export type ClientActionRunOptions<Activity, Failure, Value> = {
  readonly activity?: Activity | undefined
  readonly execute: (signal: AbortSignal) => Promise<Value>
  readonly onStart?: ((signal: AbortSignal) => void) | undefined
  readonly onSuccess?: ((value: Value, signal: AbortSignal) => void | Promise<void>) | undefined
  readonly onFailure?: ((failure: Failure, signal: AbortSignal) => void | Promise<void>) | undefined
  readonly failureOf: (error: unknown) => Failure
}

export type ClientActionRunner<Activity, Failure> = <Value>(
  options: ClientActionRunOptions<Activity, Failure, Value>,
) => Promise<ClientActionOutcome<Failure>>

export type ClientActionController<Activity, Failure> = ClientActionSnapshot<Activity, Failure> & {
  readonly run: ClientActionRunner<Activity, Failure>
  readonly restart: ClientActionRunner<Activity, Failure>
  readonly cancel: () => void
}

export class ClientActionFailure<Failure> extends Error {
  readonly failure: Failure

  constructor(failure: Failure) {
    super('Client action failed')
    this.failure = failure
  }
}

type ActiveAction<Activity> = {
  readonly epoch: number
  readonly controller: AbortController
  readonly activity: Activity | null
}

function abortable<Value>(pending: Promise<Value>, signal: AbortSignal): Promise<Value> {
  if (signal.aborted) {
    void pending.catch(() => undefined)
    return Promise.reject(signal.reason)
  }
  return new Promise<Value>((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    pending.then(
      (value) => {
        signal.removeEventListener('abort', abort)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', abort)
        reject(error)
      },
    )
  })
}

export class ClientActionLifecycle<Scope, Activity, Failure> {
  private scope: Scope
  private epoch = 0
  private active: ActiveAction<Activity> | null = null
  private snapshot: ClientActionSnapshot<Activity, Failure> = {
    busy: false,
    activity: null,
    error: null,
  }
  private readonly listeners = new Set<() => void>()

  constructor(scope: Scope) {
    this.scope = scope
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  readonly getSnapshot = (): ClientActionSnapshot<Activity, Failure> => this.snapshot

  readonly setScope = (scope: Scope): void => {
    if (Object.is(scope, this.scope)) return
    this.scope = scope
    this.invalidate()
    this.publish({ busy: false, activity: null, error: null })
  }

  readonly run: ClientActionRunner<Activity, Failure> = async (options) => {
    if (this.active !== null) return { status: 'ignored' }

    return this.execute(this.start(options.activity), options)
  }

  private start(activity: Activity | undefined): ActiveAction<Activity> {
    const epoch = ++this.epoch
    const controller = new AbortController()
    const selected = activity ?? null
    const active = { epoch, controller, activity: selected }
    this.active = active
    this.publish({ busy: true, activity: selected, error: null })
    return active
  }

  private async execute<Value>(
    active: ActiveAction<Activity>,
    options: ClientActionRunOptions<Activity, Failure, Value>,
  ): Promise<ClientActionOutcome<Failure>> {
    const { epoch, controller } = active

    try {
      options.onStart?.(controller.signal)
      const value = await abortable(options.execute(controller.signal), controller.signal)
      return await this.succeed(active, value, options)
    } catch (error) {
      return await this.fail(active, error, options)
    } finally {
      if (this.isCurrent(epoch, controller)) this.complete(epoch, controller, this.snapshot.error)
    }
  }

  private async succeed<Value>(
    active: ActiveAction<Activity>,
    value: Value,
    options: ClientActionRunOptions<Activity, Failure, Value>,
  ): Promise<ClientActionOutcome<Failure>> {
    const { epoch, controller } = active
    if (!this.isCurrent(epoch, controller)) return { status: 'stale' }
    await options.onSuccess?.(value, controller.signal)
    if (!this.isCurrent(epoch, controller)) return { status: 'stale' }
    this.complete(epoch, controller, null)
    return { status: 'success' }
  }

  private async fail<Value>(
    active: ActiveAction<Activity>,
    error: unknown,
    options: ClientActionRunOptions<Activity, Failure, Value>,
  ): Promise<ClientActionOutcome<Failure>> {
    const { epoch, controller } = active
    if (!this.isCurrent(epoch, controller)) return { status: 'stale' }
    const failure = options.failureOf(error)
    await this.presentFailure(options, failure, controller.signal)
    if (!this.isCurrent(epoch, controller)) return { status: 'stale' }
    this.complete(epoch, controller, failure)
    return { status: 'failure', error: failure }
  }

  private async presentFailure<Value>(
    options: ClientActionRunOptions<Activity, Failure, Value>,
    failure: Failure,
    signal: AbortSignal,
  ): Promise<void> {
    try {
      await options.onFailure?.(failure, signal)
    } catch {
      // Failure presentation must not prevent the lifecycle from releasing the action.
    }
  }

  readonly restart: ClientActionRunner<Activity, Failure> = async (options) => {
    if (this.active !== null) {
      this.invalidate()
      this.publish({ busy: false, activity: null, error: null })
    }
    return this.run(options)
  }

  readonly cancel = (): void => {
    this.invalidate()
    this.publish({ busy: false, activity: null, error: null })
  }

  readonly dispose = (): void => {
    this.invalidate()
    this.snapshot = { busy: false, activity: null, error: null }
  }

  private invalidate(): void {
    const active = this.active
    this.active = null
    this.epoch += 1
    active?.controller.abort()
  }

  private isCurrent(epoch: number, controller: AbortController): boolean {
    return this.active?.epoch === epoch && this.active.controller === controller
  }

  private complete(epoch: number, controller: AbortController, error: Failure | null): void {
    if (!this.isCurrent(epoch, controller)) return
    this.active = null
    this.publish({ busy: false, activity: null, error })
  }

  private publish(snapshot: ClientActionSnapshot<Activity, Failure>): void {
    const current = this.snapshot
    if (
      current.busy === snapshot.busy &&
      current.activity === snapshot.activity &&
      current.error === snapshot.error
    ) {
      return
    }
    this.snapshot = snapshot
    for (const listener of this.listeners) listener()
  }
}

const useScopeLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

export function useClientActionLifecycle<Scope, Activity, Failure>(
  scope: Scope,
): ClientActionController<Activity, Failure> {
  const lifecycle = useRef<ClientActionLifecycle<Scope, Activity, Failure> | null>(null)
  if (lifecycle.current === null) lifecycle.current = new ClientActionLifecycle(scope)
  const store = lifecycle.current

  useScopeLayoutEffect(() => {
    store.setScope(scope)
  }, [scope, store])
  useEffect(() => () => store.dispose(), [store])

  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  return {
    ...snapshot,
    run: store.run,
    restart: store.restart,
    cancel: store.cancel,
  }
}
