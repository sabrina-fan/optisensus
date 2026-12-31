import type { BusinessApi } from '../../apps/web/lib/business-api/contract.ts'
import type { Contracts } from '../../apps/web/lib/business-api/generated/contracts.ts'

type Client<K extends keyof Contracts> =
  K extends `${infer D extends keyof BusinessApi}.${infer N}.${infer F}`
    ? N extends keyof BusinessApi[D]
      ? F extends keyof BusinessApi[D][N]
        ? BusinessApi[D][N][F]
        : never
      : never
    : never
type Args<K extends keyof Contracts> = Parameters<Client<K>>
type Result<K extends keyof Contracts> = Awaited<ReturnType<Client<K>>>
type Response<K extends keyof Contracts> = Contracts[K]['response']

// 与客户端序列化时的参数位置和解包字段对应。类型始终取实际域导出。
type Requests = {
  'ic.promptLibrary.deletePromptEntry': { expectedVersion: Args<'ic.promptLibrary.deletePromptEntry'>[2] }
  'cy.manuscript.requestManuscriptAnalysis': Args<'cy.manuscript.requestManuscriptAnalysis'>[1]
  'cy.manuscript.initializeManuscript': Args<'cy.manuscript.initializeManuscript'>[1]
  'cy.manuscript.saveManuscriptRevision': Args<'cy.manuscript.saveManuscriptRevision'>[1]
  'jm.finals.composeFinalVersion': Args<'jm.finals.composeFinalVersion'>[3]
  'jm.finals.issueFinalCompositionReadGrant': { purpose: Args<'jm.finals.issueFinalCompositionReadGrant'>[4] }
  'shared.admin.updateAdminSettings': { name: Args<'shared.admin.updateAdminSettings'>[1] }
}
// 解析器会去掉成功信封，删除回执与读取授权只返回部分字段。
type Payload<K extends keyof Contracts> = Omit<Response<K>, 'status'>
type Composition = Payload<'jm.finals.composeFinalVersion'>
type Responses = {
  'ic.promptLibrary.deletePromptEntry': Pick<
    Response<'ic.promptLibrary.deletePromptEntry'>['prompt'],
    'id' | 'version'
  >
  'cy.manuscript.requestManuscriptAnalysis': Response<'cy.manuscript.requestManuscriptAnalysis'>['analysis']
  'cy.manuscript.initializeManuscript': Response<'cy.manuscript.initializeManuscript'>['manuscript']
  'cy.manuscript.saveManuscriptRevision': Response<'cy.manuscript.saveManuscriptRevision'>['manuscript']
  'cy.manuscript.fetchManuscriptState': Response<'cy.manuscript.fetchManuscriptState'>['manuscript']
  'cy.manuscript.fetchManuscriptRevision': Response<'cy.manuscript.fetchManuscriptRevision'>['detail']
  'jm.finals.composeFinalVersion': Omit<Composition, 'state'> & {
    state: Omit<Composition['state'], 'status'>
  }
  'jm.finals.fetchFinalCompositions': Payload<'jm.finals.fetchFinalCompositions'>
  'jm.finals.issueFinalCompositionReadGrant': Pick<
    Response<'jm.finals.issueFinalCompositionReadGrant'>['grant'],
    'url' | 'versionId' | 'purpose'
  >
  'shared.admin.updateAdminSettings': Payload<'shared.admin.updateAdminSettings'>
  'shared.admin.fetchAdminSettings': Payload<'shared.admin.fetchAdminSettings'>
}
type BodyKeys = {
  [K in keyof Contracts]: Contracts[K] extends { request: unknown } ? K : never
}[keyof Contracts]
type ExpectResults<T extends { [K in keyof Contracts]: Result<K> }> = T
type ExpectBodies<T extends { [K in BodyKeys]: Contracts[K]['request'] }> = T
export type CheckResults = ExpectResults<Responses>
export type CheckRequests = ExpectBodies<Requests>

// 结构赋值会放过被删除的可选键和多发字段，另按数组元素和联合分支核对字段路径。
type Paths<T> = T extends readonly (infer E)[]
  ? Paths<E>
  : T extends object
    ? {
        [K in keyof T & string]-?: K | `${K}.${Paths<T[K]>}`
      }[keyof T & string]
    : never
type Difference<A, B> = Exclude<Paths<A>, Paths<B>> | Exclude<Paths<B>, Paths<A>>
type NoGap<T extends never> = T
export type CheckRequestKeys = NoGap<
  { [K in BodyKeys]: Difference<Requests[K], Contracts[K]['request']> }[BodyKeys]
>
export type CheckResultKeys = NoGap<
  { [K in keyof Contracts]: Difference<Result<K>, Responses[K]> }[keyof Contracts]
>
