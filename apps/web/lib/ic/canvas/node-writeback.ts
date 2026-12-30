import { asRecord, canvasArchiveBase, requestJson } from '../../canvas-archive-wire.ts'

type Order =
  | { action: 'resume' }
  | {
      action: 'reserve'
      nodeId: string
      projectId: string
      sourceVersion: number
      prompt: string
      kind: string
      parameters: Record<string, unknown>
    }

function receipt(value: unknown) {
  const row = asRecord(value)
  if (
    !row ||
    typeof row.id !== 'string' ||
    !row.id ||
    typeof row.status !== 'string' ||
    !(row.version === null || typeof row.version === 'number') ||
    !Array.isArray(row.outputs)
  )
    throw Error('任务回执不完整')
  const outputs = row.outputs.map((item) => {
    const ref = asRecord(item)
    if (
      !ref ||
      typeof ref.assetId !== 'string' ||
      typeof ref.versionId !== 'string' ||
      !ref.assetId ||
      !ref.versionId
    )
      throw Error('任务产物缺少版本')
    return { assetId: ref.assetId, versionId: ref.versionId }
  })
  if (row.status === 'succeeded' && !outputs.length) throw Error('任务产物尚未写回')
  return {
    id: row.id,
    status: row.status,
    version: row.version,
    outputs,
    output: outputs.map((o) => o.versionId).join('、'),
  }
}

export async function nodeOrder(workspaceId: string, canvasId: string, body: Order) {
  const url = canvasArchiveBase(workspaceId) + '/canvases/' + encodeURIComponent(canvasId) + '/node-orders'
  const result = await requestJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!result.ok) throw Error(result.error.code + ' · ' + result.error.message)
  const { status, results, errors } = result.payload
  if (
    status !== 'ok' ||
    !Array.isArray(results) ||
    !Array.isArray(errors) ||
    errors.some((e) => typeof e !== 'string')
  )
    throw Error('任务恢复回执无效')
  return { results: results.map(receipt), errors: errors.map(String) }
}
