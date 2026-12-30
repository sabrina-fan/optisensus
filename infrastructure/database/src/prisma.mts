import { PrismaPg } from '@prisma/adapter-pg'
import { resolveRuntimeConfig, type EnvRecord, type RuntimeConfig } from './config.mts'
import { OWNERSHIP, type RuntimeModule, type RuntimeRole } from './roles.mts'

type Row = Record<string, unknown>

export type RecordDelegate = {
  findMany(args?: Record<string, unknown>): Promise<Row[]>
  findFirst(args?: Record<string, unknown>): Promise<Row | null>
  findUnique(args: Record<string, unknown>): Promise<Row | null>
  create(args: { data: Row }): Promise<Row>
  createMany(args: { data: Row[] }): Promise<{ count: number }>
  update(args: { where: Row; data: Row }): Promise<Row>
  updateMany(args: { where: Row; data: Row }): Promise<{ count: number }>
  deleteMany(args: { where: Row }): Promise<{ count: number }>
  count(args?: Record<string, unknown>): Promise<number>
}

export type AuthModels = {
  user: RecordDelegate
  session: RecordDelegate
  account: RecordDelegate
  verification: RecordDelegate
  organization: RecordDelegate
  member: RecordDelegate
  invitation: RecordDelegate
  passwordResetRequest: RecordDelegate
}

export type BusinessModels = {
  workspace: RecordDelegate
  membership: RecordDelegate
  invitation: RecordDelegate
  workbenchEntitlement: RecordDelegate
  workbenchModelSelection: RecordDelegate
  icSystemPrompts: RecordDelegate & {
    upsert(args: { where: Row; create: Row; update: Row }): Promise<Row>
  }
  project: RecordDelegate
  projectCreateIntent: RecordDelegate
  projectEditingRevision: RecordDelegate
  projectPauseTrimAnalysis: RecordDelegate
  projectHandoff: RecordDelegate
  projectExport: RecordDelegate
  projectExportItem: RecordDelegate
  projectAnimationSnapshot: RecordDelegate
  projectAnimationRender: RecordDelegate
  projectSoundRevision: RecordDelegate
  projectSoundExport: RecordDelegate
  projectReferenceAnalysis: RecordDelegate
  projectStyleProposal: RecordDelegate
  projectReferenceState: RecordDelegate
  projectEditApprovalFlow: RecordDelegate
  projectEditApprovalEvent: RecordDelegate
  projectEditAnnotation: RecordDelegate
  projectEditRevision: RecordDelegate
  projectEditPatch: RecordDelegate
  projectEditApprovalCheckpoint: RecordDelegate
  projectHistoryVersion: RecordDelegate
  projectHistoryReference: RecordDelegate
  projectHistoryAccessGrant: RecordDelegate
  projectScriptDocument: RecordDelegate
  projectScriptVideo: RecordDelegate
  projectScriptDraft: RecordDelegate
  projectManuscriptRevision: RecordDelegate
  asset: RecordDelegate
  assetUploadIntent: RecordDelegate
  hypitBuildRun: RecordDelegate
  hypitMediaRun: RecordDelegate
  hypitMediaReceipt: RecordDelegate
  generationHistory: Omit<RecordDelegate, 'deleteMany'> & {
    createMany(args: { data: Row[]; skipDuplicates: true }): Promise<{ count: number }>
  }
  generationHistoryEvent: Omit<RecordDelegate, 'deleteMany' | 'updateMany' | 'update'>
  imageOrderBinding: RecordDelegate & {
    createMany(args: { data: Row[]; skipDuplicates: true }): Promise<{ count: number }>
  }
  assetVersionLink: RecordDelegate
  assetReference: RecordDelegate
  assetHoldOutbox: RecordDelegate
  assetDraft: RecordDelegate
  assetDraftVersion: RecordDelegate
  assetDraftReference: RecordDelegate
  assetDraftRenderRequest: RecordDelegate
  businessTask: RecordDelegate
  businessTaskIntent: RecordDelegate
  businessTaskOutbox: RecordDelegate
  businessTaskEvent: RecordDelegate
  executorJob: RecordDelegate
  budgetAccount: RecordDelegate
  pricingRule: RecordDelegate
  pricingRuleTerm: RecordDelegate
  budgetReservation: RecordDelegate
  textUsageOrder: RecordDelegate & {
    groupBy(args: Record<string, unknown>): Promise<
      {
        costState: 'pending' | 'confirmed' | 'conflict'
        _count: { _all: number; totalTokens: number; calculatedCny: number }
        _sum: {
          totalTokens: bigint | null
          calculatedCny: { toFixed: (digits: number) => string } | null
          chargedCny: { toFixed: (digits: number) => string } | null
          refundedCny: { toFixed: (digits: number) => string } | null
        }
      }[]
    >
  }
  ledgerEntry: RecordDelegate
  template: RecordDelegate
  templateVersion: RecordDelegate
  canvasProject: RecordDelegate
  canvasAssistantGrant: RecordDelegate
  canvasAssistantChange: RecordDelegate
  canvasAssistantAudit: RecordDelegate
  agentEvaluationBatch: RecordDelegate
  agentEvaluationCase: RecordDelegate
  agentEvaluationRecord: RecordDelegate
  promptCategory: RecordDelegate
  promptEntry: RecordDelegate
  promptGenerationSnapshot: RecordDelegate
  book: RecordDelegate
  bookPage: RecordDelegate
  bookPageImage: RecordDelegate
  bookStudioState: RecordDelegate
  bookCreationRun: RecordDelegate
  bookCreationBatch: RecordDelegate
  importPreflight: RecordDelegate
  projectImport: RecordDelegate
  bundleBatch: RecordDelegate
  bundleEntry: RecordDelegate
  bundleCopy: RecordDelegate
  deliveryArchive: RecordDelegate
  deliveryItem: RecordDelegate
  deliveryDownloadGrant: RecordDelegate
  libraryItem: RecordDelegate
  libraryJob: RecordDelegate
  galleryEntry: RecordDelegate
  galleryHistoryClip: RecordDelegate
  galleryTask: RecordDelegate
  galleryTaskItem: RecordDelegate
  personalAsset: RecordDelegate
  personalAssetVersion: RecordDelegate
  personalAssetReference: RecordDelegate
  personalAssetSyncState: RecordDelegate
  observabilityRecord: RecordDelegate
  jmLibrary: RecordDelegate
  jmLibraryAsset: RecordDelegate
  jmLibraryUpload: RecordDelegate
  jmLibrarySetting: RecordDelegate
  jmTask: RecordDelegate
  jmTaskDeletion: RecordDelegate
  jmTaskMedia: RecordDelegate
  jmTaskBenchmark: RecordDelegate
  jmTranscription: RecordDelegate
  jmPaceMeasurement: RecordDelegate
  jmSegmentUpload: RecordDelegate
  jmSegmentVersion: RecordDelegate
  jmSegmentReview: RecordDelegate
  jmSegmentConfirmation: RecordDelegate
  jmTourRouteVersion: RecordDelegate
  jmTourOperation: RecordDelegate
  jmFinalComposition: RecordDelegate
  jmTaskReference: RecordDelegate
  jmReferenceUpload: RecordDelegate
  jmWardrobeExtraction: RecordDelegate
  jmAppearanceCopy: RecordDelegate
  jmTaskRound: RecordDelegate
  jmEditorDraft: RecordDelegate
  jmHoldOutbox: RecordDelegate
  workflow: RecordDelegate
  workflowVersion: RecordDelegate
  workflowRun: RecordDelegate
  workflowStepRun: RecordDelegate
  imageWorkflowBinding: RecordDelegate
  imageWorkflowRun: RecordDelegate
  imageWorkflowItem: RecordDelegate
  remakeReference: RecordDelegate
  remakeFrameBase: RecordDelegate
  remakePlan: RecordDelegate
  remakePlanVersion: RecordDelegate
  remakeRun: RecordDelegate
  depthJob: RecordDelegate
  depthArtifact: RecordDelegate
  depthHoldOutbox: RecordDelegate
  scriptVideoCopy: RecordDelegate
  scriptVideoVersion: RecordDelegate
  scriptVideoTask: RecordDelegate
  scriptVideoRender: RecordDelegate
  popostProject: RecordDelegate
  popostVersion: RecordDelegate
  popostRender: RecordDelegate
}

export type GeneratedClient = {
  $disconnect(): Promise<void>
}

type RawQueryClient = {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>
}

export type AuthTransaction = AuthModels & RawQueryClient
export type BusinessTransaction = BusinessModels & RawQueryClient

export type ConnectedAuthClient = GeneratedClient &
  AuthModels &
  RawQueryClient & {
    $transaction<T>(fn: (tx: AuthTransaction) => Promise<T>): Promise<T>
  }
export type ConnectedBusinessClient = GeneratedClient &
  BusinessModels & {
    $transaction<T>(fn: (tx: BusinessTransaction) => Promise<T>): Promise<T>
  }

export type RuntimeDatabase = {
  auth: AuthModels
  identity: BusinessModels
  project: BusinessModels
  assets: BusinessModels
  templates: BusinessModels
  canvas: BusinessModels
  books: BusinessModels
  imports: BusinessModels
  delivery: BusinessModels
  library: BusinessModels
  gallery: BusinessModels
  observability: BusinessModels
  jm: BusinessModels
  workflows: BusinessModels
  currentRoles(): Promise<Record<RuntimeModule, RuntimeRole>>
  disconnect(): Promise<void>
}

type GeneratedClientModule = {
  PrismaClient: new (options: { adapter: PrismaPg }) => object
  Prisma?: { DbNull?: object }
}

const generatedClientUrls: Record<'auth' | 'business', URL> = {
  auth: new URL(
    `../generated/auth/client.${import.meta.url.endsWith('.mjs') ? 'js' : 'ts'}`,
    import.meta.url,
  ),
  business: new URL(
    `../generated/business/client.${import.meta.url.endsWith('.mjs') ? 'js' : 'ts'}`,
    import.meta.url,
  ),
}

async function loadGenerated(module: 'auth' | 'business'): Promise<GeneratedClientModule> {
  const loaded: unknown = await import(generatedClientUrls[module].href)
  return loaded as GeneratedClientModule
}

export async function businessDbNull(): Promise<object> {
  const generated = await loadGenerated('business')
  const sentinel = generated.Prisma?.DbNull
  if (typeof sentinel !== 'object' || sentinel === null) {
    throw new Error('无法读取 Prisma DbNull 占位值')
  }
  return sentinel
}

export async function connectGeneratedClient(module: 'auth', url: string): Promise<ConnectedAuthClient>
export async function connectGeneratedClient(
  module: 'business',
  url: string,
): Promise<ConnectedBusinessClient>
export async function connectGeneratedClient(
  module: 'auth' | 'business',
  url: string,
): Promise<ConnectedAuthClient | ConnectedBusinessClient> {
  const adapter = new PrismaPg({ connectionString: url, options: '-c timezone=UTC' })
  const generated = await loadGenerated(module)
  const client = new generated.PrismaClient({ adapter })
  return client as unknown as ConnectedAuthClient | ConnectedBusinessClient
}

type RoleQueryClient = {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>
}

async function roleOf(module: RuntimeModule, client: object): Promise<RuntimeRole> {
  const queryable = client as unknown as RoleQueryClient
  const rows = await queryable.$queryRaw<{ role: string }[]>`SELECT current_user::text AS role`
  const role = rows[0]?.role
  if (role === undefined) throw new Error(`无法读取 ${module} 模块当前数据库角色`)
  return role as RuntimeRole
}

async function readRoles(
  clients: Record<RuntimeModule, object>,
): Promise<Record<RuntimeModule, RuntimeRole>> {
  return {
    auth: await roleOf('auth', clients.auth),
    identity: await roleOf('identity', clients.identity),
    project: await roleOf('project', clients.project),
    assets: await roleOf('assets', clients.assets),
    templates: await roleOf('templates', clients.templates),
    canvas: await roleOf('canvas', clients.canvas),
    books: await roleOf('books', clients.books),
    imports: await roleOf('imports', clients.imports),
    delivery: await roleOf('delivery', clients.delivery),
    library: await roleOf('library', clients.library),
    gallery: await roleOf('gallery', clients.gallery),
    observability: await roleOf('observability', clients.observability),
    jm: await roleOf('jm', clients.jm),
    workflows: await roleOf('workflows', clients.workflows),
  }
}

type RuntimeClients = Omit<RuntimeDatabase, 'currentRoles' | 'disconnect'>

async function connectRuntimeClients(
  config: RuntimeConfig,
): Promise<{ clients: RuntimeClients; connected: GeneratedClient[] }> {
  const connected: GeneratedClient[] = []
  try {
    const auth = await connectGeneratedClient('auth', config.auth)
    connected.push(auth)
    const identity = await connectGeneratedClient('business', config.identity)
    connected.push(identity)
    const project = await connectGeneratedClient('business', config.project)
    connected.push(project)
    const assets = await connectGeneratedClient('business', config.assets)
    connected.push(assets)
    const templates = await connectGeneratedClient('business', config.templates)
    connected.push(templates)
    const canvas = await connectGeneratedClient('business', config.canvas)
    connected.push(canvas)
    const books = await connectGeneratedClient('business', config.books)
    connected.push(books)
    const imports = await connectGeneratedClient('business', config.imports)
    connected.push(imports)
    const delivery = await connectGeneratedClient('business', config.delivery)
    connected.push(delivery)
    const library = await connectGeneratedClient('business', config.library)
    connected.push(library)
    const gallery = await connectGeneratedClient('business', config.gallery)
    connected.push(gallery)
    const observability = await connectGeneratedClient('business', config.observability)
    connected.push(observability)
    const jm = await connectGeneratedClient('business', config.jm)
    connected.push(jm)
    const workflows = await connectGeneratedClient('business', config.workflows)
    connected.push(workflows)
    return {
      clients: {
        auth,
        identity,
        project,
        assets,
        templates,
        canvas,
        books,
        imports,
        delivery,
        library,
        gallery,
        observability,
        jm,
        workflows,
      },
      connected,
    }
  } catch (error) {
    await Promise.all(connected.map((client) => client.$disconnect())).catch(() => undefined)
    throw error
  }
}

export async function createRuntimeDatabase(env: EnvRecord): Promise<RuntimeDatabase> {
  const { clients, connected } = await connectRuntimeClients(resolveRuntimeConfig(env))
  return {
    ...clients,
    currentRoles: () => readRoles(clients),
    disconnect: () => Promise.all(connected.map((client) => client.$disconnect())).then(() => undefined),
  }
}

const ROLE_SELECTORS: Readonly<Record<RuntimeRole, (db: RuntimeDatabase) => object>> = {
  auth_app: (db) => db.auth,
  identity_app: (db) => db.identity,
  project_app: (db) => db.project,
  assets_app: (db) => db.assets,
  templates_app: (db) => db.templates,
  canvas_app: (db) => db.canvas,
  books_app: (db) => db.books,
  imports_app: (db) => db.imports,
  delivery_app: (db) => db.delivery,
  library_app: (db) => db.library,
  gallery_app: (db) => db.gallery,
  observability_app: (db) => db.observability,
  jm_app: (db) => db.jm,
  workflows_app: (db) => db.workflows,
}

export function clientForRole(db: RuntimeDatabase, role: RuntimeRole): object {
  const selector = ROLE_SELECTORS[role]
  if (!selector) throw new Error(`未知运行时数据库角色 ${String(role)}`)
  return selector(db)
}

type Counter = {
  count(): Promise<number>
}

function counterOf(client: object, name: string): Counter {
  const candidate = (client as Record<string, unknown>)[name]
  if (
    typeof candidate !== 'object' ||
    candidate === null ||
    typeof (candidate as { count?: unknown }).count !== 'function'
  ) {
    throw new Error(`Prisma 客户端缺少模型委托 ${name}`)
  }
  return candidate as Counter
}

export async function countOwnedTables(db: RuntimeDatabase): Promise<Record<string, number>> {
  const counts: Record<string, number> = {}
  for (const entry of OWNERSHIP) {
    const counter = counterOf(clientForRole(db, entry.role), entry.delegate)
    counts[`${entry.schema}.${entry.table}`] = await counter.count()
  }
  return counts
}
