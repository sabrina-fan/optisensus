import assert from 'node:assert/strict'
import { existsSync, lstatSync, readFileSync, symlinkSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  assertSandboxEnv,
  buildSandboxEnv,
  buildSandboxPlan,
  isAllowedSandboxUrl,
  SANDBOX_ENV_ALLOWLIST,
  SANDBOX_LIMITS,
  SANDBOX_NETWORK_ALLOWLIST,
  SANDBOX_PROFILE,
  sandboxDockerArgs,
} from '../src/render/sandbox-policy.ts'
import { resolveSandboxRuntimeConfig } from '../src/render/sandbox-config.ts'
import {
  assertPublishPath,
  cleanupSandboxScratch,
  createSandboxScratch,
  createStageTarget,
  isInsideRoot,
} from '../src/render/scratch.ts'
import { expectRenderError, renderTools, tempDir } from './support/render-fixtures.mts'

test('沙箱策略固定无网、零凭据、最小挂载与清理要求', () => {
  const plan = buildSandboxPlan(12_345)
  assert.equal(plan.profile, SANDBOX_PROFILE)
  assert.deepEqual(plan.network, {
    mode: 'none',
    allowlist: SANDBOX_NETWORK_ALLOWLIST,
    blockAllExternal: true,
    cdpRequestGuard: true,
  })
  assert.deepEqual(plan.env.allowlist, SANDBOX_ENV_ALLOWLIST)
  assert.equal(plan.env.inheritHost, false)
  assert.equal(plan.env.platformCredentials, 'cleared')
  assert.equal(plan.filesystem.rootfs, 'read-only')
  assert.equal(plan.filesystem.inputs, 'read-only')
  assert.equal(plan.filesystem.outputs, 'staging-write')
  assert.equal(plan.filesystem.scratchCleanup, 'always')
  assert.deepEqual(plan.filesystem.mounts, [
    { source: 'job-input', target: '/work/input', mode: 'ro' },
    { source: 'job-output', target: '/work/output', mode: 'rw' },
  ])
  assert.deepEqual(plan.limits, {
    cpus: SANDBOX_LIMITS.cpus,
    memoryBytes: SANDBOX_LIMITS.memoryBytes,
    pids: SANDBOX_LIMITS.pids,
    tempDiskBytes: SANDBOX_LIMITS.tempDiskBytes,
    timeoutMs: 12_345,
  })
  assert.deepEqual(plan.tempFiles, {
    cleanupOnSuccess: true,
    cleanupOnFailure: true,
    cleanupOnTimeout: true,
    publish: 'atomic-rename',
  })
  assert.equal(plan.versions.sandbox, SANDBOX_PROFILE)
  for (const secret of ['AWS_SECRET_ACCESS_KEY', 'OPTISENSUS_SESSION', 'COOKIE', 'NODE_OPTIONS']) {
    assert.ok(!(SANDBOX_ENV_ALLOWLIST as readonly string[]).includes(secret))
  }
})

test('沙箱环境变量只允许白名单键与合法字符串值', () => {
  const env = buildSandboxEnv({
    tmpDir: '/tmp/job/tmp',
    homeDir: '/tmp/job/home',
    configDir: '/tmp/job/config',
    cacheDir: '/tmp/job/cache',
  })
  assert.deepEqual(Object.keys(env).sort(), [...SANDBOX_ENV_ALLOWLIST].sort())
  assert.equal(env.PATH, '/usr/bin:/bin')
  assert.equal(env.HOME, '/tmp/job/home')
  assert.equal(env.TMPDIR, '/tmp/job/tmp')
  assertSandboxEnv(env)
  assertSandboxEnv({})
  for (const key of ['AWS_SECRET_ACCESS_KEY', 'OPTISENSUS_COOKIE', 'HTTP_PROXY', 'NODE_OPTIONS']) {
    expectRenderError(
      () => assertSandboxEnv({ ...env, [key]: 'secret' }),
      'RENDER_ENV_FORBIDDEN',
      `ENV:${key}`,
    )
  }
  expectRenderError(() => assertSandboxEnv({ PATH: undefined }), 'RENDER_ENV_FORBIDDEN', 'ENV_VALUE:PATH')
  expectRenderError(
    () => assertSandboxEnv({ PATH: '/usr/bin:/bin\u0000x' }),
    'RENDER_ENV_FORBIDDEN',
    'ENV_VALUE:PATH',
  )
})

test('外联白名单只允许 data 与 about 协议', () => {
  assert.equal(isAllowedSandboxUrl('data:text/html,<b>x</b>'), true)
  assert.equal(isAllowedSandboxUrl('DATA:image/png;base64,AAAA'), true)
  assert.equal(isAllowedSandboxUrl('about:blank'), true)
  for (const url of [
    'http://127.0.0.1:8080/a',
    'https://example.test',
    'file:///etc/passwd',
    'blob:https://example.test/1',
    'ws://127.0.0.1:9222',
    'wss://example.test',
    'javascript:alert(1)',
    'chrome://settings',
    'devtools://devtools',
    'datax:text/plain,x',
    '',
    '/relative/path',
  ]) {
    assert.equal(isAllowedSandboxUrl(url), false, url)
  }
})

test('Docker 沙箱参数固定无网只读与最小挂载并拒绝可疑路径', () => {
  const args = sandboxDockerArgs({
    image: 'optisensus-render@sha256:abc',
    inputDir: '/work/job/input',
    outputDir: '/work/job/output',
    command: ['node', '/work/app/render.js'],
  })
  const identity = resolveSandboxRuntimeConfig({
    NODE_ENV: 'production',
    OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
  })
  assert.equal(args[0], 'run')
  assert.equal(args[1], '--rm')
  for (const flag of [
    '--network=none',
    '--read-only',
    '--cap-drop=ALL',
    'no-new-privileges',
    '--pids-limit',
    '256',
    '--memory',
    '1024m',
    '--cpus',
    String(SANDBOX_LIMITS.cpus),
    '--user',
    `${identity.uid}:${identity.gid}`,
    '/work/job/input:/work/input:ro',
    '/work/job/output:/work/output:rw',
  ]) {
    assert.ok(args.includes(flag), `缺少参数 ${flag}`)
  }
  assert.ok(!args.includes('--privileged'))
  const envIndexes = args.flatMap((arg, index) => (arg === '--env' ? [index] : []))
  assert.ok(envIndexes.length > 0)
  for (const index of envIndexes) {
    const pair = args[index + 1] ?? ''
    const key = pair.split('=')[0] ?? ''
    assert.ok((SANDBOX_ENV_ALLOWLIST as readonly string[]).includes(key), `非白名单环境变量 ${key}`)
    assert.ok(!pair.includes('SECRET') && !pair.includes('COOKIE'))
  }
  assert.deepEqual(args.slice(-3), ['optisensus-render@sha256:abc', 'node', '/work/app/render.js'])
  for (const path of ['relative/input', '/tmp/a:b', '/tmp/a\nb', '/tmp/a\u0000b']) {
    expectRenderError(
      () =>
        sandboxDockerArgs({
          image: 'img',
          inputDir: path,
          outputDir: '/work/output',
          command: ['true'],
        }),
      'RENDER_PATH_FORBIDDEN',
      'MOUNT:inputDir',
    )
  }
})

test('临时目录以 0700 创建并在成功或失败后清理', async (t) => {
  const base = await tempDir(t, 'render-scratch-')
  const scratch = await createSandboxScratch(base)
  assert.ok(isInsideRoot(base, scratch.root))
  assert.equal(lstatSync(scratch.root).mode & 0o777, 0o700)
  for (const dir of [
    scratch.inputDir,
    scratch.workDir,
    scratch.outputDir,
    scratch.tmpDir,
    scratch.homeDir,
    scratch.configDir,
    scratch.cacheDir,
    scratch.profileDir,
    scratch.framesDir,
    scratch.stageDir,
  ]) {
    assert.ok(existsSync(dir), dir)
    assert.ok(isInsideRoot(scratch.root, dir), dir)
  }
  await writeFile(join(scratch.tmpDir, 'a.bin'), 'x')
  await mkdir(join(scratch.outputDir, 'nested'), { recursive: true })
  await cleanupSandboxScratch(scratch)
  assert.equal(existsSync(scratch.root), false)
  await cleanupSandboxScratch(scratch)
})

test('发布路径拒绝输入目录、临时目录与符号链接越界', async (t) => {
  const inputs = await tempDir(t, 'render-inputs-')
  const scratch = await tempDir(t, 'render-scratch-')
  const outside = await tempDir(t, 'render-outside-')
  const okPath = join(outside, 'nested', 'out.mp4')
  assert.equal(assertPublishPath(okPath, inputs, scratch), okPath)
  expectRenderError(
    () => assertPublishPath('relative/out.mp4', inputs, scratch),
    'RENDER_PATH_FORBIDDEN',
    'PATH:output.absolute',
  )
  expectRenderError(() => assertPublishPath('', inputs, scratch), 'RENDER_PATH_FORBIDDEN', 'PATH:output')
  expectRenderError(
    () => assertPublishPath('/tmp/a\u0000b', inputs, scratch),
    'RENDER_PATH_FORBIDDEN',
    'PATH:output',
  )
  expectRenderError(
    () => assertPublishPath(join(inputs, 'out.mp4'), inputs, scratch),
    'RENDER_PATH_FORBIDDEN',
    'PATH:output.inputs-root',
  )
  expectRenderError(
    () => assertPublishPath(join(scratch, 'out.mp4'), inputs, scratch),
    'RENDER_PATH_FORBIDDEN',
    'PATH:output.scratch-root',
  )
  const linkToInputs = join(outside, 'to-inputs')
  symlinkSync(inputs, linkToInputs)
  expectRenderError(
    () => assertPublishPath(join(linkToInputs, 'out.mp4'), inputs, scratch),
    'RENDER_PATH_FORBIDDEN',
    'PATH:output.inputs-root',
  )
  const linkToScratch = join(outside, 'to-scratch')
  symlinkSync(scratch, linkToScratch)
  expectRenderError(
    () => assertPublishPath(join(linkToScratch, 'out.mp4'), inputs, scratch),
    'RENDER_PATH_FORBIDDEN',
    'PATH:output.scratch-root',
  )
})

test('暂存输出原子发布且清理暂存目录', async (t) => {
  const base = await tempDir(t, 'render-stage-')
  const outputPath = join(base, 'nested', 'final.mp4')
  const stage = await createStageTarget(outputPath)
  assert.equal(stage.outputPath, outputPath)
  assert.ok(isInsideRoot(join(base, 'nested'), stage.stageDir))
  assert.equal(existsSync(outputPath), false)
  await writeFile(stage.stagePath, 'video-bytes')
  await stage.publish()
  assert.equal(readFileSync(outputPath, 'utf8'), 'video-bytes')
  assert.equal(existsSync(stage.stageDir), false)
  const failed = await createStageTarget(join(base, 'failed.mp4'))
  await writeFile(failed.stagePath, 'partial')
  await failed.cleanup()
  assert.equal(existsSync(failed.stageDir), false)
  assert.equal(existsSync(join(base, 'failed.mp4')), false)
  const replace = await createStageTarget(join(base, 'replace.mp4'))
  await writeFile(join(base, 'replace.mp4'), 'old')
  await writeFile(replace.stagePath, 'new')
  await replace.publish()
  assert.equal(readFileSync(join(base, 'replace.mp4'), 'utf8'), 'new')
})

test('辅助断言与渲染工具引用可用', () => {
  assert.equal(isInsideRoot('/a/b', '/a/b/c'), true)
  assert.equal(isInsideRoot('/a/b', '/a/bc'), false)
  const tools = renderTools()
  assert.ok(tools.ffmpegPath.length > 0)
  assert.ok(tools.ffprobePath.length > 0)
  assert.ok(tools.chromiumPath.length > 0)
})
