import { Lang, parse } from '@ast-grep/napi'

// 匹配已登记的推理服务域名，URL 中的凭据与参数不进入报告。
const provider =
  /^(?:https?|wss?):\/\/(?:[^/@\s]+@)?(?:[\w-]+\.)*(?:dashscope(?:-intl|-us)?\.aliyuncs\.com|ark\.[\w-]+\.volces\.com|openspeech\.bytedance\.com|api\.openai\.com|api\.anthropic\.com)(?=[:/?#\x60'"]|$)/i
const entry = /\/(?:web|api|contracts)(?:\/index)?\.[cm]?[jt]sx?$/
const internals = /(?:^|\/)(domain|application|infrastructure|presentation|workers|internal)(?:\/|\.|$)/

export function patternViolations(file: string, code: string) {
  if (!/(^|\/)(?:apps|modules|packages|platform|engines|devices)\//.test(file)) return []
  const root = parse(file.endsWith('x') ? Lang.Tsx : Lang.TypeScript, code).root()
  const issues = []
  for (const node of root.findAll({ rule: { any: [{ kind: 'string' }, { kind: 'template_string' }] } })) {
    if (provider.test(node.text().slice(1)))
      issues.push({
        from: file,
        line: node.range().start.line + 1,
        rule: { name: 'model-endpoint', severity: 'error' },
      })
  }
  if (entry.test(file)) {
    for (const node of root.findAll({ rule: { kind: 'export_statement' } })) {
      const source = node.field('source')?.text().slice(1, -1)
      if (source && internals.test(source))
        issues.push({
          from: file,
          line: node.range().start.line + 1,
          rule: { name: 'private-reexport', severity: 'error' },
        })
    }
  }
  return issues
}
