import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import * as ts from 'typescript/unstable/ast'
import { SignatureKind, type Checker, type Type, type Project } from 'typescript/unstable/sync'
import { nodes } from './api-types-routes.mts'
import { location } from './api-types-inspect.mts'

import { member } from './api-types-shapes.mts'

function lookup(checker: Checker, root: Type, client: string) {
  let type: Type | undefined = root
  for (const part of client.split('.')) {
    if (!type) return
    const call = checker.getSignaturesOfType(type, SignatureKind.Call)[0]
    const owner = call ? checker.getReturnTypeOfSignature(call) : type
    if (!owner) return
    type = member(checker, owner, part)
  }
  return type
}
function awaited(checker: Checker, type: Type) {
  return type.isTypeReference() && type.getSymbol()?.name === 'Promise'
    ? checker.getTypeArguments(type)[0]
    : type
}
function operation(checker: Checker, root: Type, client: string) {
  const type = lookup(checker, root, client)
  if (!type) return
  const signatures = checker.getSignaturesOfType(type, SignatureKind.Call)
  if (signatures.length !== 1) return
  const sig = signatures[0]
  const node = sig?.declaration?.resolve()
  if (!sig || !node) return
  const returned = checker.getReturnTypeOfSignature(sig)
  if (!returned) return
  const result = awaited(checker, returned)
  if (!result) return
  const args = sig
    .getParameters()
    .map((p, i) => ({ label: p.name, type: checker.getParameterType(sig, i), index: i }))
  return { source: location(node), args, result, node }
}

export function clientIndex(project: Project, names: Set<string>) {
  const file = project.program.getSourceFile(resolve('apps/web/lib/business-api/contract.ts'))
  assert(file)
  const api = nodes(file, ts.isTypeAliasDeclaration).find((n) => n.name.text === 'BusinessApi')
  assert(api)
  const root = project.checker.getTypeAtLocation(api.name)
  assert(root)
  return new Map([...names].map((name) => [name, operation(project.checker, root, name)]))
}
export type Client = NonNullable<ReturnType<typeof operation>>

function bodyPosition(checker: Checker, call: ts.CallExpression) {
  if (/^(JSON\.stringify|postJson|putJson|patchJson)$/u.test(call.expression.getText())) return 0
  if (!/request|post|send|submit|patch|put/iu.test(call.expression.getText())) return -1
  return (
    checker
      .getResolvedSignature(call)
      ?.getParameters()
      .findIndex((p) => p.name === 'body') ?? -1
  )
}

export function serialized(checker: Checker, client: Client) {
  const inputs: ts.Node[] = []
  for (const call of nodes(client.node, ts.isCallExpression)) {
    const index = bodyPosition(checker, call)
    if (index >= 0 && call.arguments[index]) inputs.push(call.arguments[index])
  }
  for (const field of nodes(client.node, ts.isPropertyAssignment)) {
    if (/^(body|put|post|json)$/u.test(field.name.getText())) inputs.push(field.initializer)
  }
  return inputs.flatMap((node) => {
    const type = checker.getTypeAtLocation(node)
    return type?.isObjectType() || type?.isUnionType() ? [{ label: location(node), type }] : []
  })
}

export function normalizedError(project: Project) {
  const file = project.program.getSourceFile(resolve('apps/web/lib/business-api/contract.ts'))
  assert(file)
  const error = nodes(file, ts.isTypeAliasDeclaration).find((n) => n.name.text === 'BusinessError')
  assert(error)
  const root = project.checker.getTypeAtLocation(error.name)
  assert(root)
  return { source: location(error), root }
}
