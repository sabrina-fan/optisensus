import {
  Inject,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common'
import { Observable } from 'rxjs'
import { ensureRequestTrace, runWithTrace, type TraceContext } from './observability-context.js'
import { ObservabilityRecorder } from './observability-recorder.js'

type ObservedRequest = {
  headers?: Record<string, unknown>
  method?: string
  routeOptions?: { url?: string }
}

function requestScope(store: TraceContext): {
  workspaceId: string
  ownerNamespace: string
  workbench: string
  projectId?: string
} | null {
  if (!store.workspaceId || !store.ownerNamespace || !store.workbench) return null
  return {
    workspaceId: store.workspaceId,
    ownerNamespace: store.ownerNamespace,
    workbench: store.workbench,
    ...(store.projectId === undefined ? {} : { projectId: store.projectId }),
  }
}

@Injectable()
export class ObservabilityInterceptor implements NestInterceptor {
  constructor(@Inject(ObservabilityRecorder) private readonly recorder: ObservabilityRecorder) {}

  private async recordRequest(
    request: ObservedRequest,
    store: TraceContext,
    traceId: string,
    startedAt: number,
  ): Promise<void> {
    const scope = requestScope(store)
    if (scope === null) return
    const status = store.httpStatus ?? 200
    await this.recorder.record({
      scope,
      traceId,
      category: 'event',
      action: 'http.request',
      outcome: status >= 400 ? 'error' : 'ok',
      actorId: store.userId ?? null,
      resourceType: 'http',
      resultSummary: {
        method: request.method ?? 'UNKNOWN',
        route: request.routeOptions?.url ?? '/unmatched',
        status,
      },
      ...(store.errorCode === undefined ? {} : { errorCode: store.errorCode }),
      durationMs: Math.max(0, Date.now() - startedAt),
    })
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<ObservedRequest>()
    const state = ensureRequestTrace(request, request.headers?.['x-trace-id'])
    const store: TraceContext = { traceId: state.traceId }
    return new Observable((subscriber) => {
      const finish = (action: () => void) => {
        void this.recordRequest(request, store, state.traceId, state.startedAt)
          .catch(() => undefined)
          .finally(action)
      }
      runWithTrace(store, () => {
        const subscription = next.handle().subscribe({
          next: (value) => subscriber.next(value),
          error: (error: unknown) => finish(() => subscriber.error(error)),
          complete: () => finish(() => subscriber.complete()),
        })
        return () => subscription.unsubscribe()
      })
    })
  }
}
