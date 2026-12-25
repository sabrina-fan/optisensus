import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  parseFreeModelOutput,
  validateCreationBrief,
  validateFreeFragmentBody,
} from '../src/books/creation.ts'
import { BookError } from '../src/books/errors.ts'
import { REQUIRED_IMPORT_PREFIX } from '../src/render/ast-rules.ts'

const VALID_FREE_BODY = `export const Creative = ({ media, f }) => {
  const progress = interpolate(Number(f), [0, 252], [0, 1]);
  const label = \`自由创作第 \${String(Math.round(progress * 100))} 帧\`;
  return (
    <AbsoluteFill style={{ backgroundColor: "#f3f0e8", color: "#183c32" }}>
      <div style={{ position: "absolute", top: "140px", left: "80px", fontSize: "64px", fontWeight: 800 }}>{label}</div>
      {media}
      <div style={{ position: "absolute", bottom: "160px", left: "80px", fontSize: "42px" }}>合成自由创作画面，只使用本地帧计算与本地排版元素。</div>
    </AbsoluteFill>
  );
};
export const CaptionArt = ({ children, t }) => (
  <AbsoluteFill style={{ backgroundColor: "#183c32", color: "#f3f0e8" }}>
    {children}
    <div style={{ fontSize: "38px" }}>{String(Math.round(t))}</div>
  </AbsoluteFill>
);`

function bookErrorCode(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof BookError, `预期 BookError，实际 ${String(error)}`)
    return error.code
  }
  assert.fail('预期抛出 BookError')
}

test('CY-012 领域：自由创作 brief 校验、模型输出解析与白名单 AST', () => {
  assert.equal(validateCreationBrief('  做一期讲清楚复利的内容  '), '做一期讲清楚复利的内容')
  assert.equal(
    bookErrorCode(() => validateCreationBrief('   ')),
    'BOOK_CREATION_BRIEF_INVALID',
  )
  assert.equal(
    bookErrorCode(() => validateCreationBrief('长'.repeat(501))),
    'BOOK_CREATION_BRIEF_INVALID',
  )
  assert.equal(
    bookErrorCode(() => validateCreationBrief('含\u0000空字节')),
    'BOOK_CREATION_BRIEF_INVALID',
  )

  const parsed = parseFreeModelOutput(
    JSON.stringify({
      name: '复利的力量',
      concept: '用三步拆解复利与时间的关系',
      code: VALID_FREE_BODY,
    }),
  )
  assert.equal(parsed.name, '复利的力量')
  assert.equal(parsed.concept, '用三步拆解复利与时间的关系')
  assert.ok(parsed.source.startsWith(REQUIRED_IMPORT_PREFIX))
  assert.deepEqual(parsed.check.exports, ['Creative', 'CaptionArt'])
  assert.match(parsed.check.fingerprint, /^[0-9a-f]{64}$/u)
  assert.match(parsed.source, /合成自由创作画面/u)

  assert.equal(
    bookErrorCode(() => parseFreeModelOutput('not json')),
    'BOOK_AI_INVALID_OUTPUT',
  )
  assert.equal(
    bookErrorCode(() => parseFreeModelOutput(JSON.stringify({ name: 'x', concept: 'y', code: 'too short' }))),
    'BOOK_AI_INVALID_OUTPUT',
  )
  const direct = validateFreeFragmentBody(VALID_FREE_BODY)
  assert.equal(direct.check.bytes, Buffer.byteLength(direct.source, 'utf8'))
})

test('CY-012 领域：恶意 TSX 片段全部被白名单阻断', () => {
  const malicious: [string, string][] = [
    ['额外 import', `${VALID_FREE_BODY}\nimport fs from 'node:fs';`],
    ['环境变量', VALID_FREE_BODY.replace('Math.round(progress * 100)', 'Number(process.env.SECRET)')],
    ['Shell 命令', VALID_FREE_BODY.replace('String(Math.round(t))', 'String(child_process.execSync("id"))')],
    ['Shell 路径', VALID_FREE_BODY.replace('String(Math.round(t))', 'String("/bin/sh -c id")')],
    ['文件系统模块', VALID_FREE_BODY.replace('String(Math.round(t))', 'String(fs.readFileSync("/tmp/x"))')],
    ['宿主路径', VALID_FREE_BODY.replace('String(Math.round(t))', 'String("/etc/passwd")')],
    ['宿主用户路径', VALID_FREE_BODY.replace('String(Math.round(t))', 'String("/Users/demo/secret")')],
    ['网络 fetch', VALID_FREE_BODY.replace('String(Math.round(t))', 'String(fetch("https://example.test"))')],
    ['浏览器全局', VALID_FREE_BODY.replace('String(Math.round(t))', 'String(window.location.href)')],
    ['动态导入', VALID_FREE_BODY.replace('String(Math.round(t))', 'String(import("node:fs"))')],
    ['宿主文件名', VALID_FREE_BODY.replace('String(Math.round(t))', 'String(__dirname)')],
    ['模块导出', VALID_FREE_BODY.replace('String(Math.round(t))', 'String(module.exports)')],
  ]
  for (const [label, body] of malicious) {
    assert.equal(
      bookErrorCode(() => validateFreeFragmentBody(body)),
      'BOOK_CREATION_AST_REJECTED',
      `${label} 应被拒绝`,
    )
  }
})
