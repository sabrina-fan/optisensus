import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  EditApprovalApiError,
  approveEditScreenshots,
  editApprovalBasePath,
  editApprovalErrorText,
  fetchEditApprovalDetail,
  fetchEditApprovalOptions,
  reviseEditFlow,
} from '../lib/edit-approval-client.ts'
import {
  activeApprovalOf,
  approvalDecisionLabel,
  approvalStatusLabel,
  artifactSummary,
  candidateFrameSelection,
  candidateLabel,
  canRevoke,
  canSubmitSample,
  defaultCreateSelection,
  defaultReviseSelection,
  editApprovalSummaryOf,
  editByteSize,
  editModeLabel,
  editRationalSeconds,
  editSecondsLabel,
  editStageLabel,
  editTimestamp,
  eventActionLabel,
  eventDetailText,
  frameCandidateIndices,
  parseEditApprovalDetailPayload,
  parseEditApprovalFlowListPayload,
  parseEditApprovalOptionsPayload,
  shortEditDigest,
  verificationLabel,
} from '../lib/edit-approval-model.ts'
import {
  artifactOf,
  detailOf,
  frameCandidateOf,
  optionsOf,
  summaryOf,
} from './support/edit-approval-model-fixtures.mts'

function fakeFetch(handler: (url: string, init?: RequestInit) => Response): () => void {
  const original = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    return handler(url, init)
  }) as typeof fetch
  return () => {
    globalThis.fetch = original
  }
}

function requestBody(init: RequestInit | undefined): unknown {
  const body = init?.body
  if (typeof body !== 'string') throw new Error('期望 JSON 字符串请求体')
  return JSON.parse(body)
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

test('审批路径、错误类型与标签格式', () => {
  assert.equal(
    editApprovalBasePath('ws 1', 'proj/2'),
    '/api/workbench/workspaces/ws%201/workbenches/cy/projects/proj%2F2/edits',
  )
  const error = new EditApprovalApiError('EDIT_APPROVAL_VERSION_MISMATCH', '版本已更新', 409)
  assert.equal(error.name, 'EditApprovalApiError')
  assert.equal(error.code, 'EDIT_APPROVAL_VERSION_MISMATCH')
  assert.equal(error.status, 409)
  assert.equal(editApprovalErrorText(error, '失败'), '版本已更新（EDIT_APPROVAL_VERSION_MISMATCH）')
  assert.equal(editApprovalErrorText(new Error('本地错误'), '失败'), '本地错误')
  assert.equal(editApprovalErrorText('未知', '兜底失败'), '兜底失败')
  assert.equal(editStageLabel('screenshots'), '截图确认')
  assert.equal(editStageLabel('sample'), '样片确认')
  assert.equal(editStageLabel('final'), '成片已生成')
  assert.equal(editModeLabel('layouts'), '排版布局')
  assert.equal(editModeLabel('reference'), '参考片关键帧')
  assert.equal(approvalStatusLabel('active'), '有效')
  assert.equal(approvalStatusLabel('invalidated'), '已失效')
  assert.equal(approvalStatusLabel('revoked'), '已撤销')
  assert.equal(approvalStatusLabel('rejected'), '已退回')
  assert.equal(approvalDecisionLabel('approved'), '确认通过')
  assert.equal(approvalDecisionLabel('rejected'), '退回')
  assert.equal(eventActionLabel('create'), '创建流程')
  assert.equal(eventActionLabel('revise'), '更换版本')
  assert.equal(eventActionLabel('revoke'), '撤销确认')
  assert.equal(shortEditDigest('abcdef0123456789'), 'abcdef012345…')
  assert.equal(shortEditDigest(null), '—')
  assert.equal(editSecondsLabel(1.5), '1.50 秒')
  assert.equal(editRationalSeconds('17/25'), 0.68)
  assert.equal(editRationalSeconds('bad'), 0)
  assert.equal(editByteSize(512), '512 B')
  assert.equal(editByteSize(2048), '2.0 KB')
  assert.equal(editByteSize(3 * 1024 * 1024), '3.00 MB')
  assert.equal(editTimestamp('2026-12-24T01:02:03.000Z'), '2026-12-24 01:02:03')
  assert.equal(editTimestamp(null), '—')
})

test('解析审批选项与流程列表并拒绝畸形响应', () => {
  const options = optionsOf()
  assert.deepEqual(parseEditApprovalOptionsPayload({ status: 'ok', options }), options)
  assert.equal(parseEditApprovalOptionsPayload({ status: 'no', options }), undefined)
  assert.equal(
    parseEditApprovalOptionsPayload({ status: 'ok', options: { ...options, state: {} } }),
    undefined,
  )
  assert.equal(
    parseEditApprovalOptionsPayload({
      status: 'ok',
      options: { ...options, proposals: [{ proposalId: 'broken' }] },
    }),
    undefined,
  )
  const summary = summaryOf()
  assert.deepEqual(parseEditApprovalFlowListPayload({ status: 'ok', edits: [summary] }), [summary])
  assert.equal(parseEditApprovalFlowListPayload({ status: 'ok', edits: [{ editId: 'x' }] }), undefined)
  assert.equal(parseEditApprovalFlowListPayload({ status: 'no', edits: [] }), undefined)
})

function artifactDetailOf(layout: ReturnType<typeof detailOf>) {
  return {
    ...layout,
    stage: 'final',
    sample: artifactOf('sample'),
    final: artifactOf('final'),
    screenshotSnapshot: {
      formatVersion: 1,
      mode: 'layouts',
      approvedVersion: 1,
      lockedAt: '2026-12-24T00:00:00.000Z',
      actorUserId: 'user-1',
      binding: layout.binding,
      timeline: layout.timeline,
      sampleRange: layout.sampleRange,
      layout: layout.candidates[1],
      frames: [],
      digest: 'f'.repeat(64),
    },
    approvals: [
      {
        id: 'eap_1',
        stage: 'screenshots',
        decision: 'approved',
        version: 1,
        actorUserId: 'user-1',
        decidedAt: '2026-12-24T00:00:00.000Z',
        snapshotDigest: 'f'.repeat(64),
        sampleRenderId: 'anr_sample_1',
        sampleOutputSha256: 'e'.repeat(64),
        reason: null,
        status: 'active',
        invalidatedAt: null,
        invalidatedByUserId: null,
        invalidationReason: null,
        invalidatedAtVersion: null,
      },
    ],
  }
}

test('解析排版与参考模式详情并拒绝畸形数据', () => {
  const layout = detailOf('layouts')
  assert.deepEqual(parseEditApprovalDetailPayload({ status: 'ok', edit: layout }), layout)
  const reference = detailOf('reference')
  const parsedReference = parseEditApprovalDetailPayload({ status: 'ok', edit: reference })
  assert.equal(parsedReference?.referenceFrames.length, 4)
  assert.equal(parsedReference?.candidates.length, 3)
  assert.equal(parsedReference?.candidates[0]?.kind, 'frame')
  assert.equal(
    parseEditApprovalDetailPayload({
      status: 'ok',
      edit: { ...layout, candidates: [{ kind: 'layout', slot: 'Z' }] },
    }),
    undefined,
  )
  assert.equal(
    parseEditApprovalDetailPayload({
      status: 'ok',
      edit: { ...layout, sample: { ...artifactOf('sample'), verification: { ok: true } } },
    }),
    undefined,
  )
  assert.equal(parseEditApprovalDetailPayload({ status: 'no', edit: layout }), undefined)
})

test('解析样片与成片产物及确认记录详情', () => {
  const layout = detailOf('layouts')
  const parsedArtifacts = parseEditApprovalDetailPayload({
    status: 'ok',
    edit: artifactDetailOf(layout),
  })
  assert.equal(parsedArtifacts?.sample?.verification.passed, 17)
  assert.equal(parsedArtifacts?.final?.approvalId, 'eap_sample_1')
  assert.equal(parsedArtifacts?.approvals[0]?.status, 'active')
  assert.equal(parsedArtifacts?.screenshotSnapshot?.layout?.slot, 'B')
})

test('详情模型辅助判断阶段、候选、默认选择与摘要', () => {
  const reference = detailOf('reference')
  assert.deepEqual(frameCandidateIndices(reference.referenceFrames), [0, 1, 2, 3])
  assert.deepEqual(candidateFrameSelection(reference.candidates, reference.referenceFrames), [0, 1, 2])
  assert.deepEqual(candidateFrameSelection([], reference.referenceFrames), [0, 1, 2])
  assert.equal(candidateLabel(reference.candidates[0]!), '帧 1 · 0.68 秒')
  const layout = detailOf('layouts')
  assert.equal(candidateLabel(layout.candidates[1]!), 'B · index-board 名称')
  assert.equal(verificationLabel(artifactOf('sample').verification), '核对通过（17/17 项）')
  assert.equal(
    verificationLabel({ ok: false, passed: 15, total: 17, failures: ['timeline', 'output'] }),
    '核对未通过：timeline、output',
  )
  assert.match(artifactSummary(artifactOf('final')), /final\.mp4/u)
  assert.equal(canSubmitSample(reference), false)
  assert.equal(canRevoke(reference), false)
  assert.equal(activeApprovalOf(reference, 'screenshots'), undefined)
  const options = optionsOf()
  assert.deepEqual(defaultCreateSelection(options), {
    snapshotId: 'ans_snapshot_1',
    proposalId: 'prp_layout_1',
  })
  assert.deepEqual(defaultCreateSelection({ ...options, proposals: [] }), {
    snapshotId: 'ans_snapshot_1',
    proposalId: '',
  })
  assert.deepEqual(defaultReviseSelection(reference), {
    snapshotId: 'ans_snapshot_1',
    proposalId: 'prp_reference_1',
  })
  assert.equal(editApprovalSummaryOf(reference).editId, 'eda_edit_1')
  assert.equal(eventDetailText(reference.events[0]!), '初始化审批流程')
  assert.equal(
    eventDetailText({
      ...reference.events[0]!,
      action: 'rechoose',
      detail: { layoutRound: 1 },
    }),
    '切换到第 2 轮候选',
  )
  assert.equal(
    eventDetailText({
      ...reference.events[0]!,
      action: 'revise',
      detail: {
        previousAnimationSnapshotId: 'ans_old_snapshot',
        animationSnapshotId: 'ans_new_snapshot',
      },
    }),
    '快照 ans_old_snap… → ans_new_snap…',
  )
})

test('审批客户端发送正确路径与载荷并解析响应', async () => {
  const detail = detailOf()
  const calls: { url: string; init: RequestInit | undefined }[] = []
  const restore = fakeFetch((url, init) => {
    calls.push({ url, init })
    return jsonResponse({ status: 'ok', edit: detail }, url.endsWith('/options') ? 200 : 200)
  })
  try {
    const base = editApprovalBasePath('ws1', 'prj1')
    await fetchEditApprovalDetail(base, 'eda_1')
    assert.equal(calls[0]?.url, `${base}/eda_1`)
    await approveEditScreenshots(base, 'eda_1', { version: 1, slot: 'B' })
    assert.equal(calls[1]?.url, `${base}/eda_1/approvals`)
    assert.deepEqual(requestBody(calls[1]?.init), {
      stage: 'screenshots',
      version: 1,
      slot: 'B',
    })
    await approveEditScreenshots(base, 'eda_1', { version: 2, frameIndices: [0, 1, 2] })
    assert.deepEqual(requestBody(calls[2]?.init), {
      stage: 'screenshots',
      version: 2,
      frameIndices: [0, 1, 2],
    })
    await reviseEditFlow(base, 'eda_1', { version: 3, animationSnapshotId: 'ans_2' })
    assert.equal(calls[3]?.url, `${base}/eda_1/revise`)
    assert.deepEqual(requestBody(calls[3]?.init), {
      version: 3,
      animationSnapshotId: 'ans_2',
    })
  } finally {
    restore()
  }
})

test('审批客户端暴露服务端错误码并拒绝畸形响应', async () => {
  const restore = fakeFetch((url) => {
    if (url.endsWith('/options')) {
      return jsonResponse({ code: 'EDIT_APPROVAL_RESPONSE_INVALID', message: '响应异常' }, 200)
    }
    if (url.endsWith('/options/x')) {
      return jsonResponse({ code: 'EDIT_APPROVAL_RESPONSE_INVALID', message: '响应异常' }, 200)
    }
    return jsonResponse(
      { code: 'EDIT_APPROVAL_VERSION_MISMATCH', message: '版本已更新，请查看左边的最新结果后再确认。' },
      409,
    )
  })
  try {
    await assert.rejects(
      () => fetchEditApprovalDetail('/api/edits', 'eda_1'),
      (error: unknown) =>
        error instanceof EditApprovalApiError &&
        error.code === 'EDIT_APPROVAL_VERSION_MISMATCH' &&
        error.status === 409,
    )
    await assert.rejects(
      () => fetchEditApprovalOptions('/api/workbench/workspaces/w/workbenches/cy/projects/p/edits'),
      (error: unknown) =>
        error instanceof EditApprovalApiError && error.code === 'EDIT_APPROVAL_RESPONSE_INVALID',
    )
  } finally {
    restore()
  }
})

test('参考帧和成片模型边界值处理', () => {
  const frame = frameCandidateOf(4)
  assert.equal(candidateLabel(frame), '帧 5 · 1.48 秒')
  assert.equal(editModeLabel(frame.kind === 'frame' ? 'reference' : 'layouts'), '参考片关键帧')
})
