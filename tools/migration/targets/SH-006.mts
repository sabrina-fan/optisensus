import { runAdapter } from '../adapter.mts'
import { TemplateCatalog, TemplateError, type JsonValue } from '../../../apps/api/src/templates/index.ts'

type Address = Pick<Parameters<TemplateCatalog['create']>[0], 'scope' | 'kind'>
type Input = Address & {
  first: JsonValue
  next: JsonValue
  edit: JsonValue
  attempt?: Partial<Address> & { expectedVersion?: number }
}

function rejection(operation: () => unknown) {
  try {
    operation()
    return null
  } catch (error) {
    if (
      error instanceof TemplateError &&
      [
        'TEMPLATE_RETIRED',
        'TEMPLATE_VERSION_CONFLICT',
        'TEMPLATE_NOT_FOUND',
        'TEMPLATE_KIND_MISMATCH',
      ].includes(error.code)
    )
      return error.code
    throw error
  }
}

await runAdapter(({ scope, kind, first, next, edit, attempt }: Input) => {
  const catalog = new TemplateCatalog()
  const address = { scope, kind }
  const { templateId } = catalog.create({ ...address, name: '初稿', snapshot: first })
  const original = { ...address, templateId }
  catalog.update({ ...original, expectedVersion: 1, snapshot: next })
  if (attempt) {
    const error = rejection(() =>
      catalog.update({ ...original, expectedVersion: 2, ...attempt, snapshot: edit }),
    )
    const latest = catalog.list(address)[0]?.latestVersion
    if (latest === undefined) throw new Error('原件丢失')
    return { error, latest, snapshot: catalog.read({ ...original, version: latest }).snapshot }
  }
  const copy = catalog.copy({ ...address, sourceTemplateId: templateId, sourceVersion: 1, name: '副本' })
  catalog.update({ ...address, templateId: copy.templateId, expectedVersion: 1, snapshot: edit })
  catalog.retire({ ...original, expectedVersion: 2 })
  const history = (id: string) =>
    [1, 2].map(
      (version) => catalog.read({ ...address, templateId: id, version, purpose: 'historical' }).snapshot,
    )
  return {
    original: history(templateId),
    independent: copy.templateId !== templateId,
    copy: history(copy.templateId),
    active: catalog.list(address).map((item) => [item.name, item.latestVersion]),
    newRun: rejection(() => catalog.read({ ...original, version: 2, purpose: 'new-run' })),
  }
})
