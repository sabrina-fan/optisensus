import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { buildSandboxEnv } from '../../src/render/sandbox-policy.ts'
import { resolveSandboxRuntimeConfig, type SandboxRuntimeConfig } from '../../src/render/sandbox-config.ts'
import { createSandboxJob } from '../../src/render/sandbox-runtime.ts'
import { cleanupSandboxScratch, createSandboxScratch, type SandboxScratch } from '../../src/render/scratch.ts'

export type CleanupContext = { after(fn: () => Promise<void> | void): void }
export type TestJob = ReturnType<typeof createSandboxJob>

export function requireDockerConfig(): SandboxRuntimeConfig {
  const config = resolveSandboxRuntimeConfig()
  assert.equal(config.driver, 'docker', '需要 NODE_ENV=production 与真实 Docker 沙箱配置')
  assert.ok(config.image !== undefined && config.image.length > 0)
  return config
}

export function sandboxEnvOf(scratch: SandboxScratch): NodeJS.ProcessEnv {
  return buildSandboxEnv({
    tmpDir: scratch.tmpDir,
    homeDir: scratch.homeDir,
    configDir: scratch.configDir,
    cacheDir: scratch.cacheDir,
  })
}

function dockerArgs(config: SandboxRuntimeConfig, args: readonly string[]): string[] {
  return config.dockerContext === undefined ? [...args] : ['--context', config.dockerContext, ...args]
}

function dockerOutput(config: SandboxRuntimeConfig, args: readonly string[]): string {
  return execFileSync(config.dockerBin, dockerArgs(config, args), {
    encoding: 'utf8',
    timeout: 15_000,
  }).trim()
}

function containerIds(config: SandboxRuntimeConfig, filter: readonly string[]): string[] {
  const output = dockerOutput(config, ['ps', '-aq', ...filter])
  return output.length === 0 ? [] : output.split('\n').filter((line) => line.length > 0)
}

export function leftoverContainers(config: SandboxRuntimeConfig, jobId: string): string[] {
  return containerIds(config, ['--filter', `label=optisensus.render.job=${jobId}`])
}

export function sandboxContainers(config: SandboxRuntimeConfig): string[] {
  return containerIds(config, ['--filter', 'label=optisensus.render.sandbox=1'])
}

async function removeLeftovers(config: SandboxRuntimeConfig, jobId: string): Promise<void> {
  for (const id of leftoverContainers(config, jobId)) {
    try {
      execFileSync(config.dockerBin, dockerArgs(config, ['rm', '-f', id]), {
        stdio: 'ignore',
        timeout: 15_000,
      })
    } catch {
      /* 清理尽力而为 */
    }
  }
}

export async function trackJob(
  t: CleanupContext,
  config: SandboxRuntimeConfig,
): Promise<{ scratch: SandboxScratch; job: TestJob }> {
  const scratch = await createSandboxScratch()
  const job = createSandboxJob(scratch)
  t.after(async () => {
    await removeLeftovers(config, job.id)
    await cleanupSandboxScratch(scratch).catch(() => undefined)
  })
  return { scratch, job }
}

export function startLeakServer(t: CleanupContext): Promise<{ port: number; hits: string[] }> {
  const hits: string[] = []
  const server = createServer((request, response) => {
    hits.push(request.url ?? '')
    response.end('leak')
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      t.after(async () => {
        await new Promise<void>((done) => server.close(() => done()))
      })
      const address = server.address()
      if (address === null || typeof address === 'string') assert.fail('本地测试服务未监听端口')
      resolve({ port: address.port, hits })
    })
  })
}

export function externalFetchScript(port: number): string {
  return `(async () => {
    const results = []
    try { const r = await fetch('http://127.0.0.1:${port}/leak'); results.push('ok:' + r.status) }
    catch (error) { results.push('blocked:' + error.name) }
    try { const r = await fetch('http://localhost:${port}/leak2'); results.push('ok2:' + r.status) }
    catch (error) { results.push('blocked2:' + error.name) }
    return results
  })()`
}
