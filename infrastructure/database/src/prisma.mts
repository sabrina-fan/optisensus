import { PrismaPg } from '@prisma/adapter-pg'
import { resolveRuntimeConfig, type EnvRecord } from './config.mts'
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
  count(): Promise<number>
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
  project: RecordDelegate
  asset: RecordDelegate
  assetUploadIntent: RecordDelegate
  assetVersionLink: RecordDelegate
  assetReference: RecordDelegate
  assetHoldOutbox: RecordDelegate
  businessTask: RecordDelegate
  businessTaskIntent: RecordDelegate
  businessTaskOutbox: RecordDelegate
  businessTaskEvent: RecordDelegate
  template: RecordDelegate
  templateVersion: RecordDelegate
  canvasProject: RecordDelegate
  book: RecordDelegate
  bookPage: RecordDelegate
  bookPageImage: RecordDelegate
  importPreflight: RecordDelegate
  projectImport: RecordDelegate
  deliveryArchive: RecordDelegate
  deliveryItem: RecordDelegate
  deliveryDownloadGrant: RecordDelegate
  libraryItem: RecordDelegate
  libraryJob: RecordDelegate
  observabilityRecord: RecordDelegate
}

export type GeneratedClient = {
  $disconnect(): Promise<void>
}

export type ConnectedAuthClient = GeneratedClient &
  AuthModels & {
    $transaction<T>(fn: (tx: AuthModels) => Promise<T>): Promise<T>
  }
export type ConnectedBusinessClient = GeneratedClient &
  BusinessModels & {
    $transaction<T>(fn: (tx: BusinessModels) => Promise<T>): Promise<T>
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
  observability: BusinessModels
  currentRoles(): Promise<Record<RuntimeModule, RuntimeRole>>
  disconnect(): Promise<void>
}

type GeneratedClientModule = {
  PrismaClient: new (options: { adapter: PrismaPg }) => object
}

const generatedClientUrls: Record<'auth' | 'business', URL> = {
  auth: new URL('../generated/auth/client.ts', import.meta.url),
  business: new URL('../generated/business/client.ts', import.meta.url),
}

async function loadGenerated(module: 'auth' | 'business'): Promise<GeneratedClientModule> {
  const loaded: unknown = await import(generatedClientUrls[module].href)
  return loaded as GeneratedClientModule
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
  const adapter = new PrismaPg({ connectionString: url })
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
    observability: await roleOf('observability', clients.observability),
  }
}

async function trackedClient<T extends GeneratedClient>(
  connected: GeneratedClient[],
  pending: Promise<T>,
): Promise<T> {
  const client = await pending
  connected.push(client)
  return client
}

export async function createRuntimeDatabase(env: EnvRecord): Promise<RuntimeDatabase> {
  const config = resolveRuntimeConfig(env)
  const connected: GeneratedClient[] = []
  try {
    const auth = await trackedClient(connected, connectGeneratedClient('auth', config.auth))
    const identity = await trackedClient(connected, connectGeneratedClient('business', config.identity))
    const project = await trackedClient(connected, connectGeneratedClient('business', config.project))
    const assets = await trackedClient(connected, connectGeneratedClient('business', config.assets))
    const templates = await trackedClient(connected, connectGeneratedClient('business', config.templates))
    const canvas = await trackedClient(connected, connectGeneratedClient('business', config.canvas))
    const books = await trackedClient(connected, connectGeneratedClient('business', config.books))
    const imports = await trackedClient(connected, connectGeneratedClient('business', config.imports))
    const delivery = await trackedClient(connected, connectGeneratedClient('business', config.delivery))
    const library = await trackedClient(connected, connectGeneratedClient('business', config.library))
    const observability = await trackedClient(
      connected,
      connectGeneratedClient('business', config.observability),
    )
    return {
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
      observability,
      currentRoles: () =>
        readRoles({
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
          observability,
        }),
      disconnect: async () => {
        await Promise.all(connected.map((client) => client.$disconnect()))
      },
    }
  } catch (error) {
    await Promise.all(connected.map((client) => client.$disconnect())).catch(() => undefined)
    throw error
  }
}

export function clientForRole(db: RuntimeDatabase, role: RuntimeRole): object {
  const clients: Record<RuntimeRole, object> = {
    auth_app: db.auth,
    identity_app: db.identity,
    project_app: db.project,
    assets_app: db.assets,
    templates_app: db.templates,
    canvas_app: db.canvas,
    books_app: db.books,
    imports_app: db.imports,
    delivery_app: db.delivery,
    library_app: db.library,
    observability_app: db.observability,
  }
  return clients[role]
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
