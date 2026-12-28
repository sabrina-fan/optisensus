import type { BusinessTransaction } from '@optisensus/database'
import type { PersonalAssetScope } from './types.js'

type LockClient = Pick<BusinessTransaction, '$queryRaw'>

export async function lockPersonalScope(client: LockClient, scope: PersonalAssetScope): Promise<void> {
  await client.$queryRaw`
    VALUES (business.lock_ic_personal_scope(
      ${scope.workspaceId},
      ${scope.ownerNamespace},
      ${scope.workbench},
      ${scope.userId}
    )::text)
  `
}
