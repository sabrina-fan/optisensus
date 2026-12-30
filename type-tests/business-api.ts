import type {
  BusinessApi,
  BusinessArgs,
  BusinessError,
  BusinessOperation,
  BusinessOutcome,
  BusinessResult,
  BusinessReturn,
  runBusinessCall,
} from '../apps/web/lib/business-api/contract.ts'

type Assert<T extends true> = T
type Equal<A, B> = [A, B] extends [B, A] ? true : false

type Projects = BusinessOperation<'ic', 'image', 'fetchImageProjects'>
type Revision = BusinessOperation<'cy', 'editor', 'fetchEditorRevision'>
type Submit = BusinessOperation<'jm', 'generation', 'submitJmGeneration'>
type Session = BusinessOperation<'shared', 'workspace', 'readSession'>
type Intent = BusinessResult<BusinessOperation<'shared', 'projectIntent', 'createProjectIntent'>>
type Created = BusinessResult<Intent['submit']>
type Success<T> = Extract<BusinessOutcome<T>, { ok: true }>['value']
export type IntentSuccess = Assert<Equal<Success<Created>, { id: string }>>
export type IntentRaw = Assert<Equal<Extract<BusinessError<Created>, { source: 'result' }>['raw'], Created>>
type WithMetadata = { id: string; error: string; busy: true }
export type MetadataSuccess = Assert<Equal<Success<WithMetadata>, WithMetadata>>
type ApplyLibrary = BusinessOperation<'jm', 'tasks', 'applyNarrationLibrary'>
export type ApplyArgs = Assert<Equal<BusinessArgs<ApplyLibrary>, [string, string, string, string, number]>>

export type ProjectArgs = Assert<Equal<BusinessArgs<Projects>, [string]>>
export type RevisionInput = Assert<Equal<BusinessArgs<Revision>, [string, number]>>
export type Receipt = Assert<Equal<BusinessResult<Submit>['attempt']['errorCode'], string | null>>
export type SessionReturn = Assert<Equal<BusinessReturn<Session>, Promise<Response>>>
export type SessionResult = Assert<Equal<BusinessResult<Session>, Response>>
export type SyncPath = Assert<Equal<BusinessReturn<BusinessApi['cy']['editor']['editorBasePath']>, string>>
export type ProjectOutcome = Assert<
  Equal<
    Awaited<ReturnType<typeof runBusinessCall<BusinessReturn<Projects>>>>,
    BusinessOutcome<BusinessResult<Projects>>
  >
>
type ProjectSuccess = Extract<BusinessOutcome<BusinessResult<Projects>>, { ok: true }>
export type ProjectsNarrowed = Assert<Equal<ProjectSuccess['value']['ok'], true>>
type OriginalReceipt = Extract<BusinessError<BusinessResult<Submit>>, { source: 'result' }>
export type OriginalAttempt = Assert<Equal<OriginalReceipt['raw'], BusinessResult<Submit>>>

// @ts-expect-error 计费提交不能省略幂等键
export const missingKey: BusinessArgs<Submit> = ['w', 'p', 't', { segmentIndex: 1, expectedVersion: 2 }]
// @ts-expect-error 构造器不是业务操作
export type NotCallable = BusinessOperation<'cy', 'editor', 'EditorApiError'>
// @ts-expect-error 工作台不能串用命名空间
export type WrongDomain = BusinessOperation<'ic', 'editor', 'fetchEditorRevision'>
