import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { renderFixedRecipe } from '../src/render/engine.ts'
import { runSandboxCommand } from '../src/render/process.ts'
import { resolveSandboxRuntimeConfig } from '../src/render/sandbox-config.ts'
import {
  cardRecipe,
  copyRenderInputs,
  expectRenderError,
  expectRenderRejection,
  renderTools,
  tempDir,
} from './support/render-fixtures.mts'
import { cleanChildEnv, cleanRuntimeEnv, withRuntimeEnv } from './support/render-runtime-support.mts'

test('生产环境未配置真实沙箱运行时必须 fail closed', () => {
  expectRenderError(
    () => resolveSandboxRuntimeConfig({ NODE_ENV: 'production' }),
    'RENDER_SANDBOX_UNAVAILABLE',
    'SANDBOX_DRIVER:production-requires-docker',
  )
  expectRenderError(
    () =>
      resolveSandboxRuntimeConfig({
        NODE_ENV: 'production',
        OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
      }),
    'RENDER_SANDBOX_UNAVAILABLE',
    'SANDBOX_DRIVER:local-forbidden-in-production',
  )
  expectRenderError(
    () =>
      resolveSandboxRuntimeConfig({
        NODE_ENV: 'production',
        OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
      }),
    'RENDER_SANDBOX_UNAVAILABLE',
    'CONFIG:OPTISENSUS_RENDER_SANDBOX_IMAGE',
  )
  expectRenderError(
    () =>
      resolveSandboxRuntimeConfig({
        NODE_ENV: 'production',
        OPTISENSUS_RENDER_SANDBOX_DRIVER: 'podman',
      }),
    'RENDER_SANDBOX_UNAVAILABLE',
    'CONFIG:OPTISENSUS_RENDER_SANDBOX_DRIVER',
  )
  expectRenderError(
    () =>
      resolveSandboxRuntimeConfig({
        NODE_ENV: 'production',
        OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
        OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT: 'bad context',
      }),
    'RENDER_SANDBOX_UNAVAILABLE',
    'CONFIG:OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT',
  )
  expectRenderError(
    () =>
      resolveSandboxRuntimeConfig({
        NODE_ENV: 'production',
        OPTISENSUS_RENDER_SANDBOX_IMAGE: '--privileged',
      }),
    'RENDER_SANDBOX_UNAVAILABLE',
    'CONFIG:OPTISENSUS_RENDER_SANDBOX_IMAGE',
  )
})

test('非生产未显式配置驱动时拒绝回退宿主机，仅显式 local 才允许本地执行', () => {
  expectRenderError(
    () => resolveSandboxRuntimeConfig({ NODE_ENV: 'test' }),
    'RENDER_SANDBOX_UNAVAILABLE',
    'SANDBOX_DRIVER:explicit-driver-required',
  )
  expectRenderError(
    () => resolveSandboxRuntimeConfig({}),
    'RENDER_SANDBOX_UNAVAILABLE',
    'SANDBOX_DRIVER:explicit-driver-required',
  )
  const local = resolveSandboxRuntimeConfig({
    NODE_ENV: 'test',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
  })
  assert.equal(local.driver, 'local')
  assert.equal(local.image, undefined)

  const docker = resolveSandboxRuntimeConfig({
    NODE_ENV: 'production',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
    OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
    OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT: 'colima-optisensus',
  })
  assert.equal(docker.driver, 'docker')
  assert.equal(docker.image, 'optisensus-render@sha256:abc')
  assert.equal(docker.dockerContext, 'colima-optisensus')
  assert.equal(docker.dockerBin, 'docker')
  assert.equal(docker.containerTools.ffmpeg, 'ffmpeg')
  assert.equal(docker.containerTools.ffprobe, 'ffprobe')
  assert.equal(docker.containerTools.chromium, '/opt/render-sandbox/bin/chromium')
  assert.equal(docker.containerTools.shell, '/bin/sh')

  const auto = resolveSandboxRuntimeConfig({
    NODE_ENV: 'production',
    OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
  })
  assert.equal(auto.driver, 'docker')
  assert.equal(auto.dockerContext, undefined)
  assert.equal(
    resolveSandboxRuntimeConfig({
      NODE_ENV: 'test',
      OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
    }).driver,
    'local',
  )
  const overridden = resolveSandboxRuntimeConfig({
    NODE_ENV: 'production',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
    OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render:1',
    OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN: '/usr/local/bin/docker',
    OPTISENSUS_RENDER_SANDBOX_CHROMIUM_PATH: '/opt/test/chromium',
    OPTISENSUS_RENDER_SANDBOX_FFMPEG: '/opt/test/ffmpeg',
    OPTISENSUS_RENDER_SANDBOX_FFPROBE: '/opt/test/ffprobe',
  })
  assert.equal(overridden.dockerBin, '/usr/local/bin/docker')
  assert.equal(overridden.containerTools.chromium, '/opt/test/chromium')
  assert.equal(overridden.containerTools.ffmpeg, '/opt/test/ffmpeg')
  assert.equal(overridden.containerTools.ffprobe, '/opt/test/ffprobe')
})

test('沙箱容器身份可配置为非 root UID/GID 并拒绝非法值', () => {
  const identity = resolveSandboxRuntimeConfig({
    NODE_ENV: 'production',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
    OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
    OPTISENSUS_RENDER_SANDBOX_UID: '12345',
    OPTISENSUS_RENDER_SANDBOX_GID: '23456',
  })
  assert.equal(identity.uid, 12345)
  assert.equal(identity.gid, 23456)
  const defaults = resolveSandboxRuntimeConfig({
    NODE_ENV: 'production',
    OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
  })
  assert.ok(defaults.uid > 0 && defaults.gid > 0)
  for (const bad of ['0', '-1', 'abc', '123abc', '']) {
    expectRenderError(
      () =>
        resolveSandboxRuntimeConfig({
          NODE_ENV: 'production',
          OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
          OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
          OPTISENSUS_RENDER_SANDBOX_UID: bad,
        }),
      'RENDER_SANDBOX_UNAVAILABLE',
      'CONFIG:OPTISENSUS_RENDER_SANDBOX_UID',
    )
  }
  expectRenderError(
    () =>
      resolveSandboxRuntimeConfig({
        NODE_ENV: 'production',
        OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
        OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
        OPTISENSUS_RENDER_SANDBOX_GID: '0',
      }),
    'RENDER_SANDBOX_UNAVAILABLE',
    'CONFIG:OPTISENSUS_RENDER_SANDBOX_GID',
  )
})

test('非生产未显式配置驱动时命令与渲染均拒绝宿主机执行', async (t) => {
  const dir = await tempDir(t, 'render-runtime-nonprod-closed-')
  const marker = join(dir, 'host-command-ran')
  await withRuntimeEnv(cleanRuntimeEnv({ NODE_ENV: 'test' }), async () => {
    await expectRenderRejection(
      runSandboxCommand({
        command: '/bin/sh',
        args: ['-c', `echo ran > ${marker}`],
        env: cleanChildEnv(),
        timeoutMs: 5_000,
        label: '非生产未配置沙箱命令',
      }),
      'RENDER_SANDBOX_UNAVAILABLE',
      'SANDBOX_DRIVER:explicit-driver-required',
    )
  })
  assert.equal(existsSync(marker), false)
})

test('生产环境无运行时配置时拒绝在宿主机启动命令与渲染', async (t) => {
  const dir = await tempDir(t, 'render-runtime-closed-')
  const marker = join(dir, 'host-command-ran')
  await withRuntimeEnv(
    cleanRuntimeEnv({ NODE_ENV: 'production', AWS_SECRET_ACCESS_KEY: 'host-secret' }),
    async () => {
      await expectRenderRejection(
        runSandboxCommand({
          command: '/bin/sh',
          args: ['-c', `echo ran > ${marker}`],
          env: cleanChildEnv(),
          timeoutMs: 5_000,
          label: '生产沙箱命令',
        }),
        'RENDER_SANDBOX_UNAVAILABLE',
        'SANDBOX_DRIVER:production-requires-docker',
      )
    },
  )
  assert.equal(existsSync(marker), false)

  const inputs = await copyRenderInputs(t)
  const work = join(dir, 'render')
  const outputPath = join(work, 'out', 'card.mp4')
  const scratchRoot = join(work, 'scratch')
  await withRuntimeEnv(cleanRuntimeEnv({ NODE_ENV: 'production' }), async () => {
    await expectRenderRejection(
      renderFixedRecipe({
        recipe: cardRecipe(inputs),
        inputsRoot: inputs,
        outputPath,
        scratchRoot,
        tools: renderTools(),
      }),
      'RENDER_SANDBOX_UNAVAILABLE',
      'SANDBOX_DRIVER:production-requires-docker',
    )
  })
  assert.equal(existsSync(outputPath), false)
  assert.deepEqual(existsSync(join(work, 'out')) ? readdirSync(join(work, 'out')) : [], [])
  assert.deepEqual(existsSync(scratchRoot) ? readdirSync(scratchRoot) : [], [])
})
