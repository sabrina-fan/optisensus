function historyArchive(pathname: string, method: string) {
  return (
    method === 'POST' &&
    /^\/api\/workbench\/workspaces\/[\w-]+\/workbenches\/(?:ic|cy|jm)\/imports\/(?:preflight|confirm)$/u.test(
      pathname,
    )
  )
}
// 与 PL-006 的 64 MiB ZIP、Base64 编码及 JSON 信封一致。
const archiveJsonBytes = Math.ceil((64 * 1024 * 1024) / 3) * 4 + 64 * 1024

export function historyTimeout(pathname: string, method: string, fallback: number) {
  return historyArchive(pathname, method) ? 120_000 : fallback
}
export function historyBody(pathname: string, method: string, limit: number, stream: boolean) {
  return historyArchive(pathname, method) ? { limit: archiveJsonBytes, stream: true } : { limit, stream }
}
