function isModelMoneyPath(path: string) {
  return /^\/api\/workbench\/workspaces\/[^/]+\/workbenches\/[^/]+\/(?:projects\/[^/]+\/models\/generate|models\/invocations)(?:[/?]|$)/u.test(
    path,
  )
}

export function requestsModelCny(request: Request) {
  return (
    request.headers.get('X-Optisensus-Money') === 'CNY' && isModelMoneyPath(new URL(request.url).pathname)
  )
}

export function modelRequest(path: string, init: RequestInit) {
  if (!isModelMoneyPath(path)) return init
  const headers = new Headers(init.headers)
  headers.set('X-Optisensus-Money', 'CNY')
  return { ...init, headers }
}
