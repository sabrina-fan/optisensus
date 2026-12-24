import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkRenderFragment } from '../src/render/ast.ts'
import { REQUIRED_IMPORT_PREFIX } from '../src/render/ast-rules.ts'
import { isRenderError, type RenderError } from '../src/render/errors.ts'

const PREFIX = REQUIRED_IMPORT_PREFIX

const VALID_FRAGMENT = `${PREFIX}export const Creative = ({ media, f }) => <AbsoluteFill>{media}<div title="原">{String(f)}</div></AbsoluteFill>;
export const CaptionArt = ({ children, t }) => <AbsoluteFill>{children}<div>{String(t)}</div></AbsoluteFill>;
`

function withCreative(body: string): string {
  return `${PREFIX}export const Creative = ({ media, f }) => ${body};
export const CaptionArt = ({ children, t }) => <AbsoluteFill>{children}<div>{String(t)}</div></AbsoluteFill>;
`
}

function rejected(source: string): RenderError {
  try {
    checkRenderFragment(source)
  } catch (error) {
    assert.ok(isRenderError(error), `预期 RenderError，实际 ${String(error)}`)
    assert.equal(error.code, 'RENDER_AST_REJECTED', `错误码不符：${error.code} ${error.detail ?? ''}`)
    assert.equal(error.status, 403)
    return error
  }
  assert.fail('预期 AST 校验拒绝，但通过')
}

function detailOf(source: string): string {
  return rejected(source).detail ?? ''
}

test('纯 JSX 片段通过白名单并生成稳定指纹与摘要', () => {
  const first = checkRenderFragment(VALID_FRAGMENT)
  const second = checkRenderFragment(VALID_FRAGMENT)
  assert.deepEqual(first, second)
  assert.deepEqual(first.exports, ['Creative', 'CaptionArt'])
  assert.match(first.fingerprint, /^[0-9a-f]{64}$/u)
  assert.match(first.digest, /^[0-9a-f]{64}$/u)
  assert.ok(first.nodes > 0)
  assert.equal(first.bytes, Buffer.byteLength(VALID_FRAGMENT))
  const commentAndLiteral = `${PREFIX}// 注释 https://example.com
export const Creative = ({ media, f }) => <AbsoluteFill>{media}<div title="改">{String(f)}</div></AbsoluteFill>;
export const CaptionArt = ({ children, t }) => <AbsoluteFill>{children}<div>{String(t)}</div></AbsoluteFill>;
`
  const changed = checkRenderFragment(commentAndLiteral)
  assert.equal(changed.fingerprint, first.fingerprint)
  assert.notEqual(changed.digest, first.digest)
  const structural = checkRenderFragment(
    VALID_FRAGMENT.replace('<div title="原">{String(f)}</div>', '<p title="原">{String(f)}</p>'),
  )
  assert.notEqual(structural.fingerprint, first.fingerprint)
})

test('允许局部计算、条件、模板字符串、SVG 与本地锚点', () => {
  const source = `${PREFIX}export const Creative = ({ media, f }) => {
  const scale = interpolate(Number(f), [0, 1], [0, 1]);
  const label = \`帧 \${String(f)}\`;
  return <AbsoluteFill style={{ opacity: scale > 0.5 ? 1 : 0.5 }}>{media}<div>{label}</div></AbsoluteFill>;
};
export const CaptionArt = ({ children, t }) => <AbsoluteFill>{children}<svg viewBox="0 0 10 10"><defs><linearGradient id="g"><stop offset="0%" stopColor="#fff" /></linearGradient></defs><rect fill="url(#g)" width="10" height="10" /><use href="#g" /></svg><div>{String(t)}</div></AbsoluteFill>;
`
  const result = checkRenderFragment(source)
  assert.deepEqual(result.exports, ['Creative', 'CaptionArt'])
  const contextual = withCreative('<div>{String({ location: "safe" }.location)}{media}{String(f)}</div>')
  assert.deepEqual(checkRenderFragment(contextual).exports, ['Creative', 'CaptionArt'])
})

test('拒绝缺失导入前缀、额外导入与空片段', () => {
  assert.equal(
    detailOf(VALID_FRAGMENT.replace("import React from 'react';", "import React from 'react'")),
    'IMPORT_PREFIX',
  )
  assert.equal(detailOf(VALID_FRAGMENT.replace("import React from 'react';\n", '')), 'IMPORT_PREFIX')
  assert.equal(detailOf(`${VALID_FRAGMENT}\nimport x from 'node:fs';\n`), 'EXTRA_IMPORT')
  assert.equal(detailOf(''), 'SOURCE_EMPTY')
  assert.equal(detailOf(' '.repeat(4)), 'SOURCE_EMPTY')
  assert.equal(detailOf(`// ${'x'.repeat(200_001)}\n${VALID_FRAGMENT}`), 'SOURCE_TOO_LARGE')
})

test('拒绝语法错误与超深结构', () => {
  assert.match(detailOf(`${PREFIX}export const Creative = ({ media, f }) => <div>{media`), /^PARSE_FAILED:/u)
  const nested = `${'<div>'.repeat(150)}{media}{String(f)}${'</div>'.repeat(150)}`
  assert.equal(detailOf(withCreative(`<AbsoluteFill>${nested}</AbsoluteFill>`)), 'COMPLEXITY:depth')
})

test('拒绝危险标识符、间接调用与全局对象', () => {
  const cases: [string, string][] = [
    ['process.env', 'BLOCKED_IDENTIFIER:process'],
    ['fetch("/x")', 'BLOCKED_IDENTIFIER:fetch'],
    ['window.name', 'BLOCKED_IDENTIFIER:window'],
    ['document.title', 'BLOCKED_IDENTIFIER:document'],
    ['eval("1")', 'BLOCKED_IDENTIFIER:eval'],
    ['Function("return 1")', 'BLOCKED_IDENTIFIER:Function'],
    ['require("fs")', 'BLOCKED_IDENTIFIER:require'],
    ['new Date()', 'BLOCKED_NODE:NewExpression'],
    ['new XMLHttpRequest()', 'BLOCKED_NODE:NewExpression'],
    ['new WebSocket("ws://x")', 'BLOCKED_NODE:NewExpression'],
    ['localStorage.getItem("a")', 'BLOCKED_IDENTIFIER:localStorage'],
    ['String(location)', 'BLOCKED_IDENTIFIER:location'],
    ['String(parent)', 'BLOCKED_IDENTIFIER:parent'],
    ['useRef()', 'BLOCKED_IDENTIFIER:useRef'],
    ['WebAssembly.compile(x)', 'BLOCKED_IDENTIFIER:WebAssembly'],
    ['Reflect.get(o, "x")', 'BLOCKED_IDENTIFIER:Reflect'],
    ['String(this)', 'BLOCKED_NODE:ThisExpression'],
  ]
  for (const [expression, expected] of cases) {
    const source = withCreative(
      `<AbsoluteFill>{media}<div>{String(f)}</div><div>{String(${expression})}</div></AbsoluteFill>`,
    )
    assert.equal(detailOf(source), expected, `表达式 ${expression}`)
  }
  const computed = withCreative(
    '<AbsoluteFill>{media}<div>{String(f)}{String({ a: 1 }["fetch"])}</div></AbsoluteFill>',
  )
  assert.equal(detailOf(computed), 'FORBIDDEN_STRING')
})

test('拒绝非白名单节点与控制流', () => {
  const cases: [string, string][] = [
    ['while (Number(f) < 1) {}', 'BLOCKED_NODE:WhileStatement'],
    ['for (let i = 0; i < 2; i += 1) {}', 'BLOCKED_NODE:ForStatement'],
    ['for (const x of [1]) {}', 'BLOCKED_NODE:ForOfStatement'],
    ['do {} while (false)', 'BLOCKED_NODE:DoWhileStatement'],
    ['class Local {}', 'BLOCKED_NODE:ClassDeclaration'],
    ['function* gen() { yield 1 }', 'BLOCKED_NODE:FunctionDeclaration'],
    ['const f1 = async () => 1', 'BLOCKED_NODE:ArrowFunctionExpression'],
    ['String.raw`x`', 'BLOCKED_NODE:TaggedTemplateExpression'],
  ]
  for (const [statement, expected] of cases) {
    const source = withCreative(
      `{ ${statement}; return <AbsoluteFill>{media}<div>{String(f)}</div></AbsoluteFill>; }`,
    )
    const actual = detailOf(source)
    if (expected === 'BLOCKED_NODE:FunctionDeclaration') {
      assert.match(actual, /^BLOCKED_NODE:/u, `语句 ${statement}`)
    } else {
      assert.equal(actual, expected, `语句 ${statement}`)
    }
  }
})

test('拒绝非白名单 JSX 标签、危险属性与非本地链接', () => {
  const tagCases: [string, string][] = [
    ['<iframe>{media}</iframe>', 'JSX_TAG:iframe'],
    ['<img src="x" />{media}', 'JSX_TAG:img'],
    ['<a href="#x">{media}</a>', 'JSX_TAG:a'],
    ['<video>{media}</video>', 'JSX_TAG:video'],
  ]
  for (const [jsx, expected] of tagCases) {
    const source = withCreative(`<AbsoluteFill>${jsx}<div>{String(f)}</div></AbsoluteFill>`)
    assert.equal(detailOf(source), expected, `标签 ${jsx}`)
  }
  const attrCases: [string, string][] = [
    ['<div onClick={() => 1}>{media}</div>', 'JSX_ATTRIBUTE:onClick'],
    ['<div src="x">{media}</div>', 'JSX_ATTRIBUTE:src'],
    ['<div ref={null}>{media}</div>', 'JSX_ATTRIBUTE:ref'],
    ['<div dangerouslySetInnerHTML={{ __html: "x" }}>{media}</div>', 'JSX_ATTRIBUTE:dangerouslySetInnerHTML'],
    ['<svg><use href="sprite.svg#x" /></svg>{media}', 'JSX_HREF:href'],
    ['<svg><use href="https://evil.test/s.svg#x" /></svg>{media}', 'JSX_HREF:href'],
  ]
  for (const [jsx, expected] of attrCases) {
    const source = withCreative(`<AbsoluteFill>${jsx}<div>{String(f)}</div></AbsoluteFill>`)
    assert.equal(detailOf(source), expected, `属性 ${jsx}`)
  }
})

test('拒绝外联协议与远程资源字符串', () => {
  const cases: [string, string][] = [
    ['http://example.test/a', 'FORBIDDEN_STRING'],
    ['https://example.test/a', 'FORBIDDEN_STRING'],
    ['file:///etc/passwd', 'FORBIDDEN_STRING'],
    ['data:text/html,<b>x</b>', 'FORBIDDEN_STRING'],
    ['blob:https://example.test/1', 'FORBIDDEN_STRING'],
    ['javascript:alert(1)', 'FORBIDDEN_STRING'],
    ['@import "x.css"', 'FORBIDDEN_STRING'],
    ['url(https://example.test/a.png)', 'FORBIDDEN_STRING'],
  ]
  for (const [value, expected] of cases) {
    const source = withCreative(
      `<AbsoluteFill>{media}<div>{String(f)}</div><div>{String(${JSON.stringify(value)})}</div></AbsoluteFill>`,
    )
    assert.equal(detailOf(source), expected, `字符串 ${value}`)
  }
  const template = withCreative(
    '<AbsoluteFill>{media}<div>{String(f)}</div><div>{`https://example.test/${String(f)}`}</div></AbsoluteFill>',
  )
  assert.equal(detailOf(template), 'FORBIDDEN_STRING')
})

test('校验导出集合、驱动信号与插槽', () => {
  assert.equal(
    detailOf(
      `${PREFIX}export const Creative = ({ media, f }) => <AbsoluteFill>{media}<div>{String(f)}</div></AbsoluteFill>;`,
    ),
    'MISSING_EXPORT:CaptionArt',
  )
  assert.equal(detailOf(`${VALID_FRAGMENT}\nexport const Extra = () => <div />;`), 'EXPORT_NAME:Extra')
  assert.equal(detailOf(`${VALID_FRAGMENT}\nexport { Creative } from './x';`), 'EXPORT_INVALID')
  assert.equal(detailOf(`${VALID_FRAGMENT}\nexport { Creative, CaptionArt };`), 'EXPORT_INVALID')
  assert.equal(
    detailOf(`${VALID_FRAGMENT}\nexport default Creative;`),
    'BLOCKED_NODE:ExportDefaultDeclaration',
  )
  assert.equal(
    detailOf(`${PREFIX}export const Creative = ({ media }) => <AbsoluteFill>{media}</AbsoluteFill>;
export const CaptionArt = ({ children, t }) => <AbsoluteFill>{children}<div>{String(t)}</div></AbsoluteFill>;`),
    'MISSING_DRIVER:Creative',
  )
  assert.equal(
    detailOf(`${PREFIX}export const Creative = ({ f }) => <AbsoluteFill><div>{String(f)}</div></AbsoluteFill>;
export const CaptionArt = ({ children, t }) => <AbsoluteFill>{children}<div>{String(t)}</div></AbsoluteFill>;`),
    'MISSING_SLOT:media',
  )
  assert.equal(
    detailOf(`${PREFIX}export const Creative = ({ media, f }) => <AbsoluteFill>{media}<div>{String(f)}</div></AbsoluteFill>;
export const CaptionArt = ({ t }) => <AbsoluteFill><div>{String(t)}</div></AbsoluteFill>;`),
    'MISSING_SLOT:children',
  )
})
