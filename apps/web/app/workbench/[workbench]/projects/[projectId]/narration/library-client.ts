import { asRecord } from '../../../../../../lib/identity-client.ts'
import { parseUploadTicketEnvelope } from '../../../../../../lib/jm-transcription-parse.ts'
import { uploadJmParts } from '../../../../../../lib/jm-upload-part.ts'
import { requestNarration } from '../../../../../../lib/narration-client.ts'
import { parseReadGrantEnvelope } from '../../../../../../lib/narration-prompt-parse.ts'
import type { JmRole } from '../../../../../../lib/narration-types.ts'
import { sha256OfBlob } from '../../../../../../lib/upload-stream.ts'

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
        (payload) => {
          const grant = parseReadGrantEnvelope(payload)
          if (
            grant?.purpose === 'preview' &&
            grant.method === 'GET' &&
            Date.parse(grant.expiresAt) > Date.now()
          )
            return grant.url
          return undefined
        },
        '预览授权不可用，请重新申请',
      ),
    upload: (id: string, role: JmRole, file: File) => upload(path(id) + '/uploads', id, role, file),
  }
}

async function upload(url: string, id: string, role: JmRole, file: File) {
  function parseTicket(payload: unknown) {
    const record = asRecord(asRecord(payload)?.upload)
    if (record?.libraryId !== id || record.role !== role || record.contentType !== file.type) return undefined
    return parseUploadTicketEnvelope(payload)
  }
  const body = { role, fileName: file.name, contentType: file.type, byteSize: file.size }
  const ticket = await requestNarration(url, 'POST', body, parseTicket, '上传授权不匹配')
  const session = url + '/' + encodeURIComponent(ticket.uploadId)
  await uploadJmParts(file, ticket, () =>
    requestNarration(session + '/grant', 'POST', {}, parseTicket, '续签授权不匹配'),
  )
  const sha256 = await sha256OfBlob(file)
  return requestNarration(
    session + '/complete',
    'POST',
    { sha256 },
    (payload) => {
      const data = asRecord(payload)
      const receipt = asRecord(data?.upload)
      if (data?.status !== 'ok' || !matchesMedia(data.library, id, role, sha256)) return undefined
      if (receipt?.uploadId === ticket.uploadId && receipt.role === role && receipt.status === 'registered')
        return id
      return undefined
    },
    '上传回执不匹配，请重新核对素材',
  )
}

function matchesMedia(value: unknown, id: string, role: JmRole, sha256: string) {
  const library = asRecord(value)
  const media = asRecord(asRecord(library?.media)?.[role])
  return library?.id === id && media?.sha256 === sha256
}
