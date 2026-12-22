import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rename, rm, writeFile, mkdir, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { preview, prune } from './preview.mts'

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'optisensus-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return { dir, base: join(dir, 'cache'), input: join(dir, '测试 源文件.mp4') }
}
function sample(input: string, size = '320x180', audio = false) {
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-nostdin',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=' + size + ':r=4:d=1',
      ...(audio ? ['-f', 'lavfi', '-i', 'sine=duration=1'] : []),
      '-c:v',
      'libx264',
      '-threads',
      '2',
      '-preset',
      'ultrafast',
      input,
    ],
    { timeout: 15000 },
  )
}
function probe(path: string) {
  return JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-of', 'json', '-show_streams', path], {
      encoding: 'utf8',
      timeout: 10000,
    }),
  ).streams
}
test('4K 转 720p，保留音轨和原片，改名复用，内容变化失效', async (t) => {
  const { dir, base, input } = await setup(t)
  sample(input, '3840x2160', true)
  const before = await readFile(input)
  const first = await preview(input, base)
  assert.equal(first.cached, false)
  assert.deepEqual(await readFile(input), before)
  const [video, audio] = probe(join(base, first.id, 'preview.mp4'))
  assert.deepEqual(
    [video.width, video.height, video.codec_name, audio.codec_name],
    [1280, 720, 'h264', 'aac'],
  )
  assert.equal(Number(video.duration), 1)
  const next = join(dir, 'moved.mp4')
  await rename(input, next)
  assert.equal((await preview(next, base)).cached, true)
  sample(next, '360x640')
  const second = await preview(next, base)
  assert.notEqual(second.id, first.id)
  const tracks = probe(join(base, second.id, 'preview.mp4'))
  assert.deepEqual([tracks.length, tracks[0].width, tracks[0].height], [1, 360, 640])
  assert.equal((await prune(base, second.id, 1)).removed, 1)
  assert.deepEqual(await readdir(base), [second.id])
  assert.equal((await prune(base, '', Infinity, Date.now() + 31 * 86400000)).removed, 1)
})
test('无法解码时清理临时目录，拒绝目录输入', async (t) => {
  const { base, input, dir } = await setup(t)
  await writeFile(input, 'bad file')
  await assert.rejects(preview(input, base))
  assert.deepEqual(await readdir(base), [])
  await assert.rejects(preview(dir, base), /普通文件/)
})
test('跳过陌生目录、链接、额外文件和已修改的代理', async (t) => {
  const { dir, base, input } = await setup(t)
  sample(input)
  const { id } = await preview(input, base)
  const unknown = join(base, 'a'.repeat(64))
  await mkdir(unknown)
  await writeFile(join(unknown, 'preview.mp4'), 'keep')
  await symlink(dir, join(base, 'b'.repeat(64)), 'junction')
  const extra = join(base, id, 'notes.txt')
  await writeFile(extra, 'note')
  assert.equal((await prune(base, '', 0)).removed, 0)
  await rm(extra)
  const video = join(base, id, 'preview.mp4')
  await writeFile(video, Buffer.alloc((await readFile(video)).length))
  await assert.rejects(preview(input, base), /变化/)
  assert.equal((await prune(base, '', 0)).removed, 0)
  assert.equal(await readFile(join(unknown, 'preview.mp4'), 'utf8'), 'keep')
})
