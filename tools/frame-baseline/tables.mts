export interface RequestTableRow {
  api: string
  contentType: string
  requiredFields: string[]
  conditionalRule: string
  authAndHeaders: string
  rejected: string[]
  cyNotes: string
}

export const REQUEST_TABLE: RequestTableRow[] = [
  {
    api: 'POST /v1/media/frame-jobs',
    contentType: 'application/json',
    requiredFields: [
      'contractVersion(=0.1.0)',
      'context(clientId,environment,tenantId,namespace,actorId,traceId)',
      'idempotencyKey',
      'assetVersionId',
      'transfer',
      'mode(timestamp|tail)',
    ],
    conditionalRule: 'mode=timestamp 必传非负整数 timeMs；mode=tail 禁止 timeMs',
    authAndHeaders: '服务 Bearer；按凭据定 clientId/environment',
    rejected: [
      'timeMs 缺失/-1/1.5/"100"',
      '非 HTTPS 或 file:///本地路径 ReadGrant/WriteGrant',
      'readGrants=[]',
      'context 缺字段',
      'contractVersion!=0.1.0',
      '额外字段(additionalProperties=false)',
      'tail 带 timeMs',
    ],
    cyNotes:
      'CY 输出业务侧用 JPEG（WriteGrant.contentType=image/jpeg），契约同时允许 PNG；readGrants 示例 1 个 role=source',
  },
  {
    api: 'POST /v1/executions/lookup',
    contentType: 'application/json',
    requiredFields: ['contractVersion(=0.1.0)', 'context(6 项)', 'idempotencyKey（原提交键）'],
    conditionalRule: '不允许传 operation 或额外字段',
    authAndHeaders: '服务 Bearer；context 内归属与提交一致',
    rejected: [
      '缺 contractVersion/context/idempotencyKey',
      '传 operation=media.frame 或 operation=incorrect（0.1.0 封闭对象）',
    ],
    cyNotes: '用于提交超时/503/回执丢失后按原键找回 executionId；404 不证明未受理',
  },
  {
    api: 'GET /v1/executions/{id}',
    contentType: '无请求体',
    requiredFields: ['路径 id'],
    conditionalRule: '4 个必传请求头缺一不可',
    authAndHeaders: '服务 Bearer + X-TENANT-ID + X-NAMESPACE + X-ACTOR-ID + X-TRACE-ID',
    rejected: ['缺任一 X-* 请求头', '空 id', '跨租户/跨命名空间（403）'],
    cyNotes: '按平台执行号查单，与业务 jobId 分开记录',
  },
  {
    api: 'POST /v1/executions/{id}/cancel',
    contentType: '无请求体',
    requiredFields: ['路径 id'],
    conditionalRule: '4 个必传请求头缺一不可；请求体无 output 字段位置',
    authAndHeaders: '服务 Bearer + X-TENANT-ID + X-NAMESPACE + X-ACTOR-ID + X-TRACE-ID',
    rejected: ['缺 X-* 请求头', '携带 output 或非空请求体回执（schema 外）'],
    cyNotes: '202 Accepted{executionId} 仅表示取消申请已受理，仍须查单；取消不得带成功产物',
  },
]

export interface ErrorTableRow {
  httpStatus: number
  code: string
  retryable: boolean
  operations: string[]
  action: string
  source: string
}

export const ERROR_TABLE: ErrorTableRow[] = [
  {
    httpStatus: 400,
    code: 'INVALID_REQUEST',
    retryable: false,
    operations: ['submit', 'lookup', 'get', 'cancel'],
    action: '拒绝并核对参数，不自动重投',
    source: 'components.responses.Status400',
  },
  {
    httpStatus: 401,
    code: 'UNAUTHENTICATED',
    retryable: false,
    operations: ['submit', 'lookup', 'get', 'cancel'],
    action: '检查服务凭据，不按原键盲目重试',
    source: 'components.responses.Status401',
  },
  {
    httpStatus: 403,
    code: 'FORBIDDEN',
    retryable: false,
    operations: ['submit', 'lookup', 'get', 'cancel'],
    action: '停止越权请求并审计，不换命名空间绕过',
    source: 'components.responses.Status403',
  },
  {
    httpStatus: 404,
    code: 'NOT_FOUND',
    retryable: false,
    operations: ['lookup', 'get', 'cancel'],
    action: '单次 404 不等于权威未受理，保持待核对',
    source: 'components.responses.Status404',
  },
  {
    httpStatus: 409,
    code: 'IDEMPOTENCY_CONFLICT',
    retryable: false,
    operations: ['submit'],
    action: '同键关键输入冲突：查原单展示差异，禁止换键强投',
    source: 'components.responses.Status409（仅 submit 列出）',
  },
  {
    httpStatus: 503,
    code: 'UNAVAILABLE',
    retryable: true,
    operations: ['submit', 'lookup', 'get', 'cancel'],
    action: '先按原键查单确认是否已受理，确认未受理后才考虑同键补交',
    source: 'components.responses.Status503',
  },
  {
    httpStatus: 200,
    code: 'GRANT_EXPIRED（failed 样例，Execution.error）',
    retryable: false,
    operations: ['get', 'lookup'],
    action: '终态失败，用户明确重试前须续签新 Grant；契约未定义执行中换 Grant',
    source: 'Status200 examples.failed.error',
  },
]

export interface ReceiptTableRow {
  api: string
  requestRule: string
  successHttp: string
  successBody: string
  statusMeaning: string
  errorHttp: string
  retryableCodes: string
  gaps: string
}

function statusBranch(status: string, body: string, meaning: string, gap: string): ReceiptTableRow {
  return {
    api: `状态分支 · ${status}`,
    requestRule: 'GET /v1/executions/{id} 或 POST /v1/executions/lookup → 200',
    successHttp: '200',
    successBody: `Execution{status:"${status}"}：${body}`,
    statusMeaning: meaning,
    errorHttp: '违反 Execution oneOf 组合即 invalid',
    retryableCodes: status === 'failed' ? '按 error.retryable 字段' : '无',
    gaps: gap,
  }
}

export const RECEIPT_TABLE: ReceiptTableRow[] = [
  {
    api: 'POST /v1/media/frame-jobs',
    requestRule:
      'FrameRequest：contractVersion、context、idempotencyKey、assetVersionId、transfer、mode；timestamp 必带非负整数 timeMs',
    successHttp: '202',
    successBody: 'Accepted{executionId}（受理，非终态）',
    statusMeaning: '持久化受理并返回平台 executionId，重复命中沿用原 executionId',
    errorHttp: '400/401/403/409/503（409 为 IDEMPOTENCY_CONFLICT）',
    retryableCodes: '仅 503 UNAVAILABLE retryable=true',
    gaps: '无业务 jobId、上传/探测确认入口、精确 PTS 输入；timeMs 仅整数',
  },
  {
    api: 'POST /v1/executions/lookup',
    requestRule: 'Lookup：contractVersion、context、idempotencyKey（无 operation）',
    successHttp: '200',
    successBody: 'Execution',
    statusMeaning: '丢失受理回执后按原键查平台执行',
    errorHttp: '400/401/403/404/503',
    retryableCodes: '仅 503 retryable=true；404 NOT_FOUND retryable=false',
    gaps: '缺 operation 维度（架构 16 章幂等范围含操作）；404 不等于权威未受理',
  },
  {
    api: 'GET /v1/executions/{id}',
    requestRule: '路径 id + 必传请求头 X-TENANT-ID、X-NAMESPACE、X-ACTOR-ID、X-TRACE-ID',
    successHttp: '200',
    successBody: 'Execution：queued/running/succeeded/failed/cancelled + progress',
    statusMeaning:
      'queued/running 非终态；succeeded 必须 progress=100 且仅带 output；failed 必带 error；cancelled 无 output/error',
    errorHttp: '400/401/403/404/503',
    retryableCodes: '仅 503 retryable=true',
    gaps: '成功 output 仅 byteSize、sha256、contentType，无对象版本、实际 PTS、时基、请求时间与用量',
  },
  {
    api: 'POST /v1/executions/{id}/cancel',
    requestRule: '路径 id + 四个 X-* 归属请求头（无请求体）',
    successHttp: '202',
    successBody: 'Accepted{executionId}（CancelRequested）',
    statusMeaning: '仅受理取消申请，仍须查单到 cancelled 终态；若先 succeeded 则按成功处理',
    errorHttp: '400/401/403/404/503',
    retryableCodes: '仅 503 retryable=true',
    gaps: '202 不能当作已取消；取消后用户零扣额与平台实耗需 MP-010/业务账本另证',
  },
  statusBranch('queued', 'progress=0（示例），无 output/error', '非终态：排队中', '进度不能代替状态'),
  statusBranch(
    'running',
    'progress=40（示例），无 output/error',
    '非终态：执行中，progress=100 无 output 仍非终态',
    '进度不能代替状态',
  ),
  statusBranch(
    'succeeded',
    'progress=100 且 output{byteSize,sha256,contentType}，禁 error',
    '终态成功（但 0.1.0 回执无法证明命中哪一帧）',
    '缺 actual PTS/时基、对象版本、源版本、用量',
  ),
  statusBranch(
    'failed',
    '必带 error{code,traceId,retryable}，禁 output；progress 0～100（示例 40）',
    '终态失败',
    'GRANT_EXPIRED retryable=false 与续签流程冲突待解',
  ),
  statusBranch(
    'cancelled',
    '禁 output 和 error；progress 0～100（示例 40）',
    '确认取消（终态），与 cancel 202 区分',
    '取消后实耗需 MP-010 另证，用户零扣额属业务账本',
  ),
  {
    api: '跨台能力边界（不在 0.1.0 paths）',
    requestRule:
      '上传/完成、MP-002 对象版本与持有、探测（流/旋转/时基/编辑列表）、Grant 续签、预览链接、MP-010 用量、结算',
    successHttp: '无对应 MP-003 操作',
    successBody: '无',
    statusMeaning: '须由两仓后续版本化契约或独立服务边界提供',
    errorHttp: '无',
    retryableCodes: '无',
    gaps: '上传、探测、续签、预览、实际用量操作全部缺失；封闭对象禁止直接加字段',
  },
]
