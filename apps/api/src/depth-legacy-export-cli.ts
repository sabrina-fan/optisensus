import { resolveIdentityConfig } from './identity-config.js'
import { checkDepthLegacy, exportDepthLegacy } from './depth-legacy-exporter.js'
import { PlatformAssetsClient } from './platform-assets.client.js'
import { resolveApiConfig } from './platform-readiness.js'

function databaseUrlOf(env: NodeJS.ProcessEnv): string {
  const url =
    env.OPTISENSUS_DEPTH_LEGACY_DATABASE_URL ??
    env.OPTISENSUS_BUSINESS_MIGRATION_URL ??
    env.OPTISENSUS_CANVAS_DATABASE_URL
  if (url === undefined || url.length === 0) {
    throw new Error(
      '缺少数据库连接：请设置 OPTISENSUS_DEPTH_LEGACY_DATABASE_URL 或 OPTISENSUS_BUSINESS_MIGRATION_URL',
    )
  }
  return url
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const checkOnly = args.includes('--check')
  const databaseUrl = databaseUrlOf(process.env)
  if (checkOnly) {
    const check = await checkDepthLegacy(databaseUrl)
    process.stdout.write(`${JSON.stringify(check, null, 2)}\n`)
    if (!check.metadataColumnsReady || check.pending > 0) process.exitCode = 1
    return
  }
  const identity = resolveIdentityConfig(process.env)
  if (identity.serviceJwt === undefined) {
    throw new Error('缺少服务身份配置：无法访问平台对象存储')
  }
  const platform = new PlatformAssetsClient(resolveApiConfig(process.env).platform, identity.serviceJwt)
  const report = await exportDepthLegacy({ databaseUrl, platform })
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  if (report.failed > 0 || report.pending > 0) process.exitCode = 1
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(`${message}\n`)
  process.exitCode = 1
})
