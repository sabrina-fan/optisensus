import { Lang, parse, type SgNode } from '@ast-grep/napi'
import { existsSync, readFileSync } from 'node:fs'
import { importTarget, nodeName, nodes } from './business-api-media-ast.mts'

type ResponseState = {
  files: Map<string, SgNode>
  fields: Set<string>
  seen: Set<string>
}

const playbackFields = ['url', 'versionId', 'purpose', 'method', 'expiresAt']

function source(state: ResponseState, file: string) {
  if (!state.files.has(file)) state.files.set(file, parse(Lang.TypeScript, readFileSync(file, 'utf8')).root())
  return state.files.get(file)!
}

function importedType(state: ResponseState, file: string, id: SgNode) {
  const root = source(state, file)
  const imported = nodes(root, 'import_specifier').find(
    (item) => (item.field('alias')?.text() ?? nodeName(item)) === id.text(),
  )
  if (!imported) return { dep: file, name: id.text() }
  return { dep: importTarget(file, imported), name: nodeName(imported) }
}

function aliasValue(state: ResponseState, dep: string, name: string) {
  return nodes(source(state, dep), 'type_alias_declaration')
    .find((item) => nodeName(item) === name)
    ?.field('value')
}

function hasPlaybackCredential(value: SgNode) {
  const props = nodes(value, 'property_signature')
  return playbackFields.every((field) =>
    props.some((prop) => nodeName(prop) === field && /^:\s*string$/u.test(prop.field('type')?.text() ?? '')),
  )
}

function addPropertyField(fields: Set<string>, prop: SgNode) {
  const field = nodeName(prop)
  if (/(?:[pP]layback|preview)Url$/u.test(field) && prop.field('type')?.text().includes('string'))
    fields.add(field)
}

function followProperties(state: ResponseState, dep: string, value: SgNode) {
  for (const prop of nodes(value, 'property_signature')) {
    addPropertyField(state.fields, prop)
    const nested = prop.field('type')
    if (nested) follow(state, dep, nested, nodeName(prop) === 'playback')
  }
}

function followIdentifier(state: ResponseState, file: string, id: SgNode, playback: boolean) {
  const key = [file, id.text(), playback].join(':')
  if (state.seen.has(key)) return
  state.seen.add(key)
  const { dep, name } = importedType(state, file, id)
  if (!dep || !existsSync(dep)) return
  const value = aliasValue(state, dep, name)
  if (!value) return
  if (playback) {
    if (hasPlaybackCredential(value)) state.fields.add('playback.url')
    return
  }
  followProperties(state, dep, value)
}

function follow(state: ResponseState, file: string, type: SgNode, playback = false) {
  for (const id of nodes(type, 'type_identifier')) followIdentifier(state, file, id, playback)
}

// 类型依赖只证明响应结构，不能算作页面运行时引用。
export function responseFields(path: string, method: string) {
  const state: ResponseState = { files: new Map(), fields: new Set(), seen: new Set() }
  const result = nodes(source(state, path), 'function_declaration')
    .find((item) => nodeName(item) === method && item.parent()?.kind() === 'export_statement')
    ?.field('return_type')
  if (result) follow(state, path, result)
  return state.fields
}
