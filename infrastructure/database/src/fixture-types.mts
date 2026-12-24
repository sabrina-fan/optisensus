import type { templateFixtureRows } from './fixture-templates.mts'
import type { canvasFixtureRows } from './fixture-canvas.mts'
import type { bookFixtureRows } from './fixture-books.mts'
import type { importsFixtureRows } from './fixture-imports.mts'
import type { deliveryFixtureRows } from './fixture-deliveries.mts'
import type { taskFixtureRows } from './fixture-tasks.mts'
import type { libraryFixtureRows } from './fixture-library.mts'
import type { workflowFixtureRows } from './fixture-workflows.mts'

type Row = Record<string, unknown>

type GeneratedFixtureRows = ReturnType<typeof templateFixtureRows> &
  ReturnType<typeof canvasFixtureRows> &
  ReturnType<typeof bookFixtureRows> &
  ReturnType<typeof importsFixtureRows> &
  ReturnType<typeof deliveryFixtureRows> &
  ReturnType<typeof taskFixtureRows> &
  ReturnType<typeof libraryFixtureRows> &
  ReturnType<typeof workflowFixtureRows>

export type SyntheticBatch = {
  label: string
  names: Record<'user' | 'organization' | 'project' | 'asset', string>
  auth: {
    user: Row
    session: Row
    account: Row
    verification: Row
    organization: Row
    member: Row
    invitation: Row
    passwordResetRequest: Row
  }
  business: {
    workspace: Row
    membership: Row
    invitation: Row
    entitlements: Row[]
    projects: Row[]
    assets: Row[]
    uploadIntents: Row[]
    versionLinks: Row[]
    references: Row[]
    holdOutbox: Row[]
  } & GeneratedFixtureRows
}
