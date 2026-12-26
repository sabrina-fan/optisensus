import { generateWorkerKeys } from './worker-identity.mts'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ROLE_NAMES, type RolePasswords } from '../../../infrastructure/database/src/index.mts'
import type { BatchSecrets } from './batch-state.mts'
import type { RuntimeManifest, RuntimeSecrets } from './runtime-files.mts'

function testKeyPair() {
  const pair = generateKeyPairSync('ed25519')
  return {
    privateKeyPem: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicKeyPem: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  }
}

export function testRuntimeFixture(runId = 'unit-run') {
  const primary = testKeyPair()
  const second = testKeyPair()
  const manifest: RuntimeManifest = {
    testRunId: runId,
    target: 'local-synthetic',
    databaseName: `tc_platform_test_${runId}`,
    queuePrefix: `platform:test:${runId}:`,
    namespacePrefix: `ns_${runId}_`,
    recordPrefix: `integration:${runId}:`,
    objectPrefix: `runtime/storage/objects/${runId}/`,
    storageRoot: `runtime/storage/objects/${runId}`,
    tmpDir: `runtime/tmp/${runId}`,
    identity: {
      issuer: 'optisensus-api',
      audience: 'tc-agent-runtime',
      environment: 'test',
      tenantId: 'synthetic-tenant',
      primary: {
        clientId: 'primary-client',
        keyId: 'primary-kid',
        publicKey: primary.publicKeyPem,
        requiredScopes: ['platform.probe'],
      },
      second: {
        clientId: 'second-client',
        keyId: 'second-kid',
        publicKey: second.publicKeyPem,
        requiredScopes: ['platform.probe'],
      },
    },
  }
  const secrets: RuntimeSecrets = {
    testRunId: runId,
    runtimeUrl: `postgresql://runtime:pw@127.0.0.1:5432/${manifest.databaseName}`,
    migrationUrl: `postgresql://migration:pw@127.0.0.1:5432/${manifest.databaseName}`,
    redisUrl: 'redis://:pw@127.0.0.1:6379/0',
    primaryPrivateKeyPem: primary.privateKeyPem,
    secondPrivateKeyPem: second.privateKeyPem,
  }
  return {
    manifest,
    secrets,
    primaryPublicPem: primary.publicKeyPem,
    secondPublicPem: second.publicKeyPem,
  }
}

export function testBatchSecrets(runId = 'unit-run'): BatchSecrets {
  const rolePasswords = Object.fromEntries(
    ROLE_NAMES.map((role, index) => [role, `role-password-${index}`]),
  ) as RolePasswords
  return {
    testRunId: runId,
    adminUrl: 'postgresql://postgres:admin-password@127.0.0.1:5432/postgres',
    redisUrl: 'redis://:redis-password@127.0.0.1:6379/0',
    postgresPassword: 'postgres-password',
    redisPassword: 'redis-password',
    rolePasswords,
    identityPasswords: {
      ic: 'ic-password',
      cy: 'cy-password',
      jm: 'jm-password',
      multi: 'multi-password',
    },
    sessionSecret: 'session-secret-value',
    adminToken: 'admin-token-value',
    workerPrivateKeys: generateWorkerKeys(),
    workerToken: 'worker-token-value',
    storageSigningSecret: 'storage-signing-secret',
  }
}

export function tempDir(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'opti-int-unit-'))
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}
