import { asRecord } from './identity-client.ts'
import { parseUploadTicketEnvelope } from './jm-transcription-parse.ts'
import { uploadJmParts } from './jm-upload-part.ts'
import { fetchNarrationTask, narrationTasksPath, requestNarration, type Parser } from './narration-client.ts'
import { parseReadGrantEnvelope } from './narration-prompt-parse.ts'
import type { JmRole, JmTask } from './narration-types.ts'
import { UploadPartError, uploadFailure } from './upload-grant.ts'
import { sha256OfBlob } from './upload-stream.ts'

function entry(value: unknown) {
  const item = asRecord(value)
  if (typeof item?.id === 'string' && item.id && typeof item.name === 'string')
    return { id: item.id, name: item.name }
  return undefined
}
function parseTrash(payload: unknown) {
  const data = asRecord(payload)
  if (data?.status !== 'ok' || !Array.isArray(data.libraries)) return undefined
  const items = []
  for (const value of data.libraries) {
    const item = entry(value)
    if (!item) return undefined
    items.push(item)
  }
  return items
}

export function taskMediaSnapshot(task: JmTask | null, role: JmRole) {
  const media = task?.media[role]
  if (
    !task ||
    !media ||
    media.role !== role ||
    !media.sourceLibraryId ||
    !Number.isSafeInteger(media.sourceLibraryRevision) ||
    media.sourceLibraryRevision < 1 ||
    !/^[a-f0-9]{64}$/iu.test(media.sha256)
  )
    return undefined
  return JSON.stringify([
    task.projectId,
    task.id,
    task.version,
    role,
    media.sourceLibraryId,
    media.sourceLibraryRevision,
    media.sha256,
  ])
}

export async function previewTaskMedia(
  workspaceId: string,
  projectId: string,
  taskId: string,
  role: JmRole,
  snapshot: string,
) {
  const path = narrationTasksPath(workspaceId, projectId) + '/' + encodeURIComponent(taskId)
  const grant = await requestNarration(
    path + '/media/' + role + '/read-grants',
    'POST',
    { purpose: 'preview' },
    (payload) => parseReadGrantEnvelope(payload),
    '任务预览授权不可用，请重新申请',
  )
  // 授权签发期间任务可能被重新套用，挂载播放器前按旧稿的来源、版本与摘要复核。
  const current = await fetchNarrationTask(workspaceId, projectId, taskId)
  if (!snapshot || taskMediaSnapshot(current, role) !== snapshot || Date.parse(grant.expiresAt) <= Date.now())
    throw new Error('任务素材已变化，请重新打开任务')
  return grant.url
}

export function libraryApi(workspaceId: string) {
  const base = '/api/workbench/workspaces/' + encodeURIComponent(workspaceId) + '/workbenches/jm/jm/library'
  const path = (id: string) => base + '/' + encodeURIComponent(id)
  function change(url: string, body: unknown, id?: string) {
    return requestNarration(
      url,
      'POST',
      body,
      (payload) => {
        const data = asRecord(payload)
        const item = entry(data?.library)
        if (data?.status === 'ok' && (!id || id === item?.id)) return item?.id
        return undefined
      },
      '素材操作回执异常，请重新核对素材库',
    )
  }
  return {
    trash: () => requestNarration(base + '/trash', 'GET', undefined, parseTrash, '回收站响应异常'),
    create: (name: string, purpose: string, projectId: string, externalTransmission: boolean) =>
      change(base, {
        name,
        purpose,
        authorization: { allowedProjects: [projectId], externalTransmission, validUntil: null },
      }),
    rename: (id: string, name: string) => change(path(id) + '/rename', { name }, id),
    restore: (id: string) => change(path(id) + '/restore', {}, id),
    remove: (id: string) => change(path(id) + '/delete', { confirmed: true }, id),
    setDefault: (libraryId: string | null) =>
      requestNarration(
        base + '/default',
        'POST',
        { libraryId },
        (payload) => {
          const data = asRecord(payload)
          return data?.status === 'ok' && data.defaultLibraryId === libraryId ? true : undefined
        },
        '默认素材回执异常',
      ),
    preview: (id: string, role: JmRole) =>
      requestNarration(
        path(id) + '/media/' + role + '/read-grants',
        'POST',
        { purpose: 'preview' },
        (payload) => parseReadGrantEnvelope(payload)?.url,
        '预览授权不可用，请重新申请',
      ),
    upload: (id: string, role: JmRole, file: File) => upload(path(id) + '/uploads', id, role, file),
  }
}

// 上传接口的错误正文可能含临时地址。只展示本地提示，保留分片客户端自己的错误分类。
async function postUpload<T>(url: string, body: unknown, parse: Parser<T>, invalid: string) {
  try {
    return await requestNarration(url, 'POST', body, parse, invalid)
  } catch (error) {
    const failure = asRecord(error)
    if (failure?.status === 401 || failure?.status === 403) throw uploadFailure(failure.status)
    if (failure?.code === 'ASSET_UPLOAD_EXPIRED') throw uploadFailure(409, { code: 'UPLOAD_EXPIRED' })
    if (failure?.code === 'NARRATION_RESPONSE_INVALID')
      throw new UploadPartError('UPLOAD_RESPONSE_INVALID', invalid)
    throw new UploadPartError('UPLOAD_UNCONFIRMED', '无法确认上传状态，请先核对素材库')
  }
}

type ExpectedMedia = { id: string; role: JmRole; file: File }

function matchesFile(record: unknown, { role, file }: ExpectedMedia) {
  const value = asRecord(record)
  return value?.role === role && value.contentType === file.type && value.byteSize === file.size
}

function matchesReceipt(value: unknown, expected: ExpectedMedia, uploadId: string) {
  const receipt = asRecord(value)
  return (
    receipt?.status === 'registered' &&
    receipt.uploadId === uploadId &&
    receipt.libraryId === expected.id &&
    matchesFile(receipt, expected)
  )
}

function registered(payload: unknown, expected: ExpectedMedia, uploadId: string, sha256: string) {
  const data = asRecord(payload)
  if (data?.status !== 'ok' || !matchesReceipt(data.upload, expected, uploadId)) return undefined
  const library = asRecord(data.library)
  if (library?.id !== expected.id) return undefined
  const media = asRecord(asRecord(library.media)?.[expected.role])
  return media?.sha256 === sha256 && matchesFile(media, expected) ? expected.id : undefined
}

async function upload(url: string, id: string, role: JmRole, file: File) {
  const expected = { id, role, file }
  function parseTicket(payload: unknown) {
    const record = asRecord(asRecord(payload)?.upload)
    if (record?.libraryId !== id || !matchesFile(record, expected)) return undefined
    return parseUploadTicketEnvelope(payload)
  }
  const body = { role, fileName: file.name, contentType: file.type, byteSize: file.size }
  const ticket = await postUpload(url, body, parseTicket, '上传授权不匹配')
  const session = url + '/' + encodeURIComponent(ticket.uploadId)
  await uploadJmParts(file, ticket, () => postUpload(session + '/grant', {}, parseTicket, '续签授权不匹配'))
  const sha256 = await sha256OfBlob(file)
  return postUpload(
    session + '/complete',
    { sha256 },
    (payload) => registered(payload, expected, ticket.uploadId, sha256),
    '上传回执不匹配，请重新核对素材',
  )
}
