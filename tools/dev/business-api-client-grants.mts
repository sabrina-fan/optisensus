import type { SgNode } from '@ast-grep/napi'

const find = (node: SgNode, kind: string) => node.findAll({ rule: { kind } })

function fromGrant(node: SgNode) {
  return find(node, 'member_expression').some(
    (member) =>
      /(?:^|\.)grant(?:\.data)?\.url$/u.test(member.text()) ||
      /(?:^|\.)(?:srtUrl|projectUrl|playbackUrl)$/u.test(member.text()),
  )
}

function variable(owner: SgNode, name: string) {
  return find(owner, 'variable_declarator')
    .find((item) => item.field('name')?.text() === name)
    ?.field('value')
}

function calledHelper(root: SgNode, call: SgNode | null | undefined) {
  if (call?.kind() !== 'call_expression') return undefined
  const name = call.field('function')?.text()
  return find(root, 'function_declaration').find((item) => item.field('name')?.text() === name)
}

function returnedGrant(root: SgNode, owner: SgNode, statement: SgNode, seen: Set<string>): boolean {
  if (fromGrant(statement)) return true
  const value = find(statement, 'pair')
    .find((pair) => /^(?:url|srtUrl|projectUrl|playbackUrl)$/u.test(pair.field('key')?.text() ?? ''))
    ?.field('value')
  if (!value) return false
  if (fromGrant(value) || /\.url\b|(?:srt|project|playback)Url\b/u.test(value.text())) return true
  return aliasedGrant(root, owner, value, seen)
}

function aliasedGrant(root: SgNode, owner: SgNode, value: SgNode, seen: Set<string>): boolean {
  if (value.kind() !== 'identifier') return false
  const init = variable(owner, value.text())
  if (init?.kind() !== 'member_expression' || !/(?:^|\.)url$/u.test(init.text())) return false
  const helper = calledHelper(root, variable(owner, init.field('object')?.text() ?? ''))
  return !!helper && helperGrants(root, helper, seen)
}

function helperGrants(root: SgNode, helper: SgNode, seen = new Set<string>()): boolean {
  const key = helper.text().slice(0, 80)
  if (seen.has(key)) return false
  seen.add(key)
  return find(helper, 'return_statement').some((statement) => returnedGrant(root, helper, statement, seen))
}

function ownerOf(node: SgNode) {
  return node.ancestors().find((ancestor) => ancestor.kind() === 'function_declaration')
}

function bindsUrl(node: SgNode) {
  const name = node.field('name')
  return name?.kind() === 'object_pattern' && /(?:^|[{,\s])url\b/u.test(name.text())
}

function destructuredGrant(root: SgNode, owner: SgNode | undefined) {
  if (!owner) return false
  const init = find(owner, 'variable_declarator').find(bindsUrl)?.field('value')
  const helper = calledHelper(root, init)
  return !!helper && !!init?.text().includes('.grant') && helperGrants(root, helper)
}

function valueGrants(root: SgNode, url: SgNode, value: SgNode, owner?: SgNode): boolean {
  if (fromGrant(value)) return true
  if (value.kind() === 'call_expression') {
    const helper = calledHelper(root, value)
    return !!helper && helperGrants(root, helper)
  }
  const member = /^(\w+)\.url$/u.exec(value.text())
  if (member && owner) {
    const helper = calledHelper(root, variable(owner, member[1]!))
    if (helper && helperGrants(root, helper)) return true
  }
  return destructuredGrant(root, owner?.kind() === 'function_declaration' ? owner : ownerOf(url))
}

function localGrant(root: SgNode, url: SgNode, owner: SgNode) {
  return find(owner, 'variable_declarator').some((item) => {
    const value = item.field('value')
    if (!value) return false
    if (item.field('name')?.text() !== url.text() && !(bindsUrl(item) && /\.grant\b/u.test(value.text())))
      return false
    return valueGrants(root, url, value, owner)
  })
}

function callerGrant(root: SgNode, url: SgNode) {
  const containing = ownerOf(url)
  if (!containing) return false
  const params =
    containing
      .field('parameters')
      ?.children()
      .filter((child) => child.isNamed()) ?? []
  const index = params.findIndex((param) => (param.field('pattern')?.text() ?? param.text()) === url.text())
  if (index < 0) return false
  const name = containing.field('name')?.text()
  return find(root, 'call_expression').some((call) => {
    if (call.field('function')?.text() !== name) return false
    const argument = call
      .field('arguments')
      ?.children()
      .filter((child) => child.isNamed())[index]
    const caller = ownerOf(call)
    return !!argument && !!caller && valueGrants(root, url, argument, caller)
  })
}

export function grantAddress(url: SgNode, owner: SgNode): boolean {
  const root = url.getRoot().root()
  if (url.kind() === 'member_expression' || url.kind() === 'call_expression')
    return valueGrants(root, url, url, owner)
  return url.kind() === 'identifier' && (localGrant(root, url, owner) || callerGrant(root, url))
}
