import type { WorkbenchKind } from './workbench-model.ts'

type Scope = {
  actor: string
  workbench: WorkbenchKind
  workspaceId: string
  projectId: string
}

type Reviewed = {
  actor: string
  detail: { workbench: WorkbenchKind; workspace: { id: string }; projects: readonly { id: string }[] }
  current: () => boolean
}

// 只传递当前 fetch 返回链上的成功复核。响应副本、其他请求或下一轮事件均不能复用。
const reviews = new WeakMap<Response, Reviewed>()

export function recordWorkbenchReview(response: Response, review: Reviewed) {
  if (response.status !== 403) return
  reviews.set(response, review)
  setTimeout(() => reviews.delete(response), 0)
}

export function consumeWorkbenchReview(response: Response | undefined, scope: Scope) {
  if (!response) return false
  const review = reviews.get(response)
  reviews.delete(response)
  if (!review || !review.current()) return false
  const { actor, detail } = review
  return (
    scope.actor === actor &&
    scope.workbench === detail.workbench &&
    scope.workspaceId === detail.workspace.id &&
    detail.projects.some((project) => project.id === scope.projectId)
  )
}
