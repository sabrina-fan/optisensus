import { preparePrivateBuild, executePrivateBuild } from '../src/hypit/private-build.ts'
import { privateSample } from './support/hypit-private.mts'
import assert from 'node:assert/strict'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildSvrRun } from '../src/hypit/build.ts'
import { parseRuntime, RUNTIME_MISSING_MESSAGE } from '../src/hypit/runtime.ts'
import { checkHypit, planSvrRun } from '../src/hypit/svrun.ts'
import { copyProject, tempDir } from './support/hypit-fixtures.mts'

const FRONTEND_AUTHOR = '@hypit/markup@1'
const FRONTEND_RUN = '@hypit/markup/run@1'
const CAPABILITIES = [
  '@hypit/media-operations@1#inspect-media',
  '@hypit/media-operations@1#normalize-media',
  '@hypit/media-operations@1#render-still-video',
  '@hypit/media-operations@1#render-timeline-audio',
  '@hypit/media-operations@1#mux-program-media',
  '@hypit/html-program@1#rasterize-visual',
]

test('SVML 与 SVS 校验：缺少项目根返回基线提示，合成样例与对照通过', async (t) => {
  const tmp = await tempDir(t)
  const projectDir = copyProject(join(tmp, 'project'))
  const preview = join(projectDir, 'preview.svml')
  const missingProject = checkHypit(preview)
  assert.equal(missingProject.ok, false)
  if (!missingProject.ok) {
    assert.equal(missingProject.format, 'hypit.cli-error@1')
    assert.equal(missingProject.diagnostic.code, 'CLI_ERROR')
    assert.equal(
      missingProject.diagnostic.message,
      'No Hypit project was found; run inside a package.json with hypit.project set to true, or pass --project <directory>',
    )
  }
  const checked = checkHypit(preview, { projectDir })
  assert.equal(checked.ok, true)
  if (checked.ok && checked.sourceKind === 'author') {
    assert.equal(checked.format, 'hypit.cli-check@1')
    assert.equal(checked.source, 'preview.svml')
    assert.equal(checked.frontend, FRONTEND_AUTHOR)
    assert.equal(checked.units, 2)
    assert.equal(checked.assets, 2)
    assert.equal(checked.modules, 13)
    assert.ok(checked.outputCount > 0)
  }
  const oneClip = checkHypit(join(projectDir, 'one-clip.svml'), { projectDir })
  assert.equal(oneClip.ok, true)
  if (oneClip.ok && oneClip.sourceKind === 'author') {
    assert.equal(oneClip.assets, 1)
    assert.equal(oneClip.modules, 11)
  }
  const twoTracks = checkHypit(join(projectDir, 'two-tracks.svml'), { projectDir })
  assert.equal(twoTracks.ok, true)
  if (twoTracks.ok && twoTracks.sourceKind === 'author') {
    assert.equal(twoTracks.assets, 2)
    assert.equal(twoTracks.units, 3)
  }
})

test('SVRun 校验与计划：6 个本地请求、0 个外部供应商请求', async (t) => {
  const tmp = await tempDir(t)
  const projectDir = copyProject(join(tmp, 'project'))
  const runFile = join(projectDir, 'build.svrun')
  const checked = checkHypit(runFile, { projectDir })
  assert.equal(checked.ok, true)
  if (checked.ok && checked.sourceKind === 'run') {
    assert.equal(checked.format, 'hypit.cli-check@1')
    assert.equal(checked.run, 'build.svrun')
    assert.equal(checked.author, 'preview.svml')
    assert.equal(checked.frontend, FRONTEND_RUN)
    assert.equal(checked.targetCount, 1)
    assert.deepEqual(checked.targets, ['final.video'])
    assert.equal(checked.candidates, 0)
    assert.equal(checked.satisfactions, 0)
    assert.equal(checked.historicalOutputCount, 0)
  }
  const planned = planSvrRun(runFile, { projectDir })
  assert.equal(planned.ok, true)
  if (planned.ok) {
    assert.equal(planned.format, 'hypit.cli-plan@1')
    assert.equal(planned.run, 'build.svrun')
    assert.equal(planned.targetCount, 1)
    assert.deepEqual(planned.targets, ['final.video'])
    assert.equal(planned.requestCount, 6)
    assert.equal(planned.requestIssueCount, 0)
    assert.equal(planned.producerFailureCount, 0)
    assert.deepEqual(planned.producerFailures, [])
    assert.equal(planned.choiceCount, 0)
    assert.deepEqual(
      planned.needs.map((need) => need.capability),
      CAPABILITIES,
    )
    assert.deepEqual(planned.endpoints, [
      'media.local',
      'media.local',
      'media.local',
      'media.local',
      'media.local',
      'html.local',
    ])
    assert.equal(planned.localRequestCount, 6)
    assert.equal(planned.providerRequestCount, 0)
  }
})

test('随包原样例同轨共用时间窗构建失败，返回诊断且不发布残片', async (t) => {
  const tmp = await tempDir(t)
  const projectDir = copyProject(join(tmp, 'project'))
  const output = join(tmp, 'out', 'sample.mp4')
  const built = await buildSvrRun(join(projectDir, 'build.svrun'), {
    projectDir,
    outputPath: output,
    chromiumPath: '/nonexistent/hypit-chromium',
  })
  assert.equal(built.ok, false)
  if (!built.ok) {
    assert.equal(built.format, 'hypit.cli-build@1')
    assert.equal(built.diagnostic.code, 'SVML_BUILD_FAILED')
    assert.equal(built.diagnostic.message, 'Visual Track showcase already contains speech.')
    assert.match(built.build.failure ?? '', /Visual Track showcase already contains speech\./)
    assert.deepEqual(built.build.targets, ['final.video'])
    assert.equal(built.build.work.outcome, 'failed')
    assert.equal(built.build.result.state, 'failed')
    assert.equal(built.build.result.outputCount, 0)
  }
  assert.equal(existsSync(output), false)
  assert.equal(existsSync(join(tmp, 'out')), false)
})

test('非法 SVML、缺失素材、错误目标和运行时配置返回诊断', async (t) => {
  const tmp = await tempDir(t)
  const projectDir = copyProject(join(tmp, 'project'))
  rmSync(join(projectDir, 'flush.png'))
  const missingAsset = checkHypit(join(projectDir, 'preview.svml'), { projectDir })
  assert.equal(missingAsset.ok, false)
  if (!missingAsset.ok) {
    assert.equal(missingAsset.diagnostic.code, 'SVML_ASSET_MISSING')
    assert.match(missingAsset.diagnostic.message, /flush\.png/)
  }
  const malformed = join(projectDir, 'broken.svml')
  writeFileSync(
    malformed,
    '<?svml using="@hypit/markup@1"?>\n<svml><space:Canvas id="v" width="720" height="1280"></svml>\n',
  )
  const broken = checkHypit(malformed, { projectDir })
  assert.equal(broken.ok, false)
  if (!broken.ok) assert.equal(broken.diagnostic.code, 'SVML_INVALID')
  const badTarget = join(projectDir, 'bad.svrun')
  writeFileSync(
    badTarget,
    '<?svml using="@hypit/markup/run@1"?>\n<svrun version="1">\n<author source="./one-clip.svml"/>\n<target output="final.audio"/>\n</svrun>\n',
  )
  const checkedTarget = checkHypit(badTarget, { projectDir })
  assert.equal(checkedTarget.ok, false)
  if (!checkedTarget.ok) {
    assert.equal(checkedTarget.diagnostic.code, 'SVML_INVALID')
    assert.match(checkedTarget.diagnostic.message, /final\.audio/)
  }
  const missingRuntime = await buildSvrRun(join(projectDir, 'one-clip.svrun'), {
    projectDir,
    runtimePath: 'missing.runtime.json',
    outputPath: join(tmp, 'runtime.mp4'),
  })
  assert.equal(missingRuntime.ok, false)
  if (!missingRuntime.ok) {
    assert.equal(missingRuntime.diagnostic.code, 'CLI_ERROR')
    assert.equal(missingRuntime.diagnostic.message, RUNTIME_MISSING_MESSAGE)
  }
  assert.equal(existsSync(join(tmp, 'runtime.mp4')), false)
})

test('构建参数与运行时校验拒绝越界和缺失输出路径', async (t) => {
  const tmp = await tempDir(t)
  const projectDir = copyProject(join(tmp, 'project'))
  assert.throws(
    () =>
      parseRuntime({
        format: 'hypit.runtime-local@1',
        dataRoot: '.hypit/runtimes/local',
        endpoints: {
          'media.local': { use: '@hypit/media-local' },
          'html.local': { use: '@hypit/provider-remote' },
        },
      }),
    (error: unknown) => error instanceof Error && error.message.includes('仅允许本机离线端点'),
  )
  assert.throws(
    () =>
      parseRuntime({
        format: 'hypit.runtime-local@1',
        dataRoot: '../escape',
        endpoints: {
          'media.local': { use: '@hypit/media-local' },
          'html.local': { use: '@hypit/provider-html-local' },
        },
      }),
    (error: unknown) => error instanceof Error && error.message.includes('dataRoot'),
  )
  const withoutOutput = await buildSvrRun(join(projectDir, 'one-clip.svrun'), { projectDir })
  assert.equal(withoutOutput.ok, false)
  if (!withoutOutput.ok) {
    assert.equal(withoutOutput.diagnostic.code, 'CLI_ERROR')
    assert.match(withoutOutput.diagnostic.message, /输出路径/)
  }
})

test('项目根 package.json 声明 hypit.project 时可自动定位', async (t) => {
  const tmp = await tempDir(t)
  const projectDir = copyProject(join(tmp, 'auto-project'))
  writeFileSync(
    join(projectDir, 'package.json'),
    JSON.stringify({ name: 'hypit-sample', hypit: { project: true } }),
  )
  const checked = checkHypit(join(projectDir, 'preview.svml'))
  assert.equal(checked.ok, true)
  if (checked.ok && checked.sourceKind === 'author') assert.equal(checked.source, 'preview.svml')
})

test('IC-013 私有计划从唯一视频生成目标，冻结版本、输入和派生，跨目录可重算', async () => {
  const sample = privateSample()
  const changed = sample.files[sample.entryFile]!.replace('id="final"', 'id="movie"')
  sample.files[sample.entryFile] = changed
  const plan = await preparePrivateBuild(sample)
  assert.equal(plan.target, 'movie.video')
  assert.equal(plan.frameCount, 150)
  assert.equal(plan.durationSeconds, 5)
  assert.deepEqual(
    await preparePrivateBuild({
      ...sample,
      files: Object.fromEntries(Object.entries(sample.files).reverse()),
    }),
    plan,
  )
  const original = await preparePrivateBuild(privateSample())
  const direct = await preparePrivateBuild(privateSample('one-clip.svrun'))
  assert.equal(direct.programSha256, original.programSha256)
  assert.notEqual(direct.projectSha256, original.projectSha256)
  const signal = new AbortController().signal
  for (const change of [
    { projectVersion: 5 },
    { ownerNamespace: 'other' },
    { workspaceId: 'other' },
    { projectId: 'other' },
  ]) {
    const input = { ...sample, project: { ...sample.project, ...change } }
    assert.notEqual((await preparePrivateBuild(input)).projectSha256, plan.projectSha256)
    await assert.rejects(executePrivateBuild(input, plan, signal), { code: 'SOURCE_UNAUTHORIZED' })
  }
  const withWhitespace = { ...sample, files: { ...sample.files, [sample.entryFile]: changed + ' ' } }
  await assert.rejects(executePrivateBuild(withWhitespace, plan, signal), { code: 'SOURCE_UNAUTHORIZED' })
  await assert.rejects(executePrivateBuild(sample, { ...plan, width: 2 }, signal), {
    code: 'SOURCE_UNAUTHORIZED',
  })
  await assert.rejects(executePrivateBuild(sample, plan, AbortSignal.abort()), { code: 'RENDER_CANCELLED' })
})

test('IC-013 私有编译不允许多目标、注入运行时、伪造图片、外部路径或同轨冲突', async () => {
  for (const name of ['preview.svml', 'build.svrun'])
    await assert.rejects(preparePrivateBuild(privateSample(name)), { code: 'SVML_BUILD_FAILED' })
  const run = privateSample('one-clip.svrun')
  run.files[run.entryFile] = run.files[run.entryFile]!.replace(
    '</svrun>',
    '<target output="final.video"/></svrun>',
  )
  await assert.rejects(preparePrivateBuild(run), { code: 'SVML_INVALID' })
  const sample = privateSample()
  const files = sample.files
  const entry = sample.entryFile
  const source = files[entry]!
  for (const text of [
    source.replace('id="final"', 'id="a.b"'),
    source.replace('</svml>', '<html:Video id="extra"/></svml>'),
    source.replace('./rounded.png', '../rounded.png'),
  ])
    await assert.rejects(preparePrivateBuild({ ...sample, files: { ...files, [entry]: text } }))
  for (const name of ['../bad.svml', 'hypit.runtime.json', 'side.js'])
    await assert.rejects(preparePrivateBuild({ ...sample, files: { ...files, [name]: 'forbidden' } }))
  for (const extra of [{ outputPath: 'no.mp4' }, { chromiumPath: 'foreign' }, { proof: {} }])
    await assert.rejects(preparePrivateBuild({ ...sample, ...extra }))
  await assert.rejects(
    preparePrivateBuild({ ...sample, images: { 'rounded.png': Buffer.from('not an image') } }),
  )
})

test('IC-013 项目执行拒绝宿主机渲染驱动，原素材不得替换', async () => {
  const input = privateSample()
  const plan = await preparePrivateBuild(input)
  const images = privateSample('two-tracks.svrun').images
  const changed = { ...input, images: { 'rounded.png': images['flush.png']! } }
  const signal = new AbortController().signal
  await assert.rejects(executePrivateBuild(changed, plan, signal), { code: 'SOURCE_UNAUTHORIZED' })
  const old = process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER
  try {
    process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
    await assert.rejects(executePrivateBuild(input, plan, signal), { code: 'DEPENDENCY_MISSING' })
  } finally {
    if (old === undefined) delete process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER
    else process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = old
  }
})
