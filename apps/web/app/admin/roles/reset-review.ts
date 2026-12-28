'use server'

import { asRecord } from '../../../lib/identity-client.ts'
import { identifier, request } from './access.ts'

export async function reviewReset(requestId: string, decision: 'approve' | 'reject') {
  if (!identifier(requestId) || (decision !== 'approve' && decision !== 'reject')) {
    return { error: '申请信息无效，请刷新列表。' }
  }
  const result = await request(
    '/v1/admin/password-reset-requests/' + encodeURIComponent(requestId) + '/' + decision,
    undefined,
    'POST',
  )
  if (result?.status === 401 || result?.status === 403) {
    return { error: '审核权限已失效，请重新登录。' }
  }
  if (result?.status === 409 || result?.status === 404) {
    return { error: '申请已处理或不存在，请刷新列表。' }
  }
  const record = asRecord(result?.data?.request)
  const expected = decision === 'approve' ? 'approved' : 'rejected'
  if (!result?.ok || record?.id !== requestId || record.status !== expected) {
    return { error: '未能确认审核结果，请刷新列表核对。' }
  }
  if (decision === 'reject') return { rejected: true }
  const link = result.data?.resetLink
  if (typeof link !== 'string' || typeof record.expiresAt !== 'string') {
    return { error: '申请已批准，但未取得有效链接。请联系申请人重新申请。' }
  }
  return { link, expiresAt: record.expiresAt }
}
