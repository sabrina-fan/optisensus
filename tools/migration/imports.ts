import type { Codemod } from 'codemod/ast-grep'
import type TSX from 'codemod/ast-grep/langs/tsx'

const renameImport: Codemod<TSX> = async (file, { params }) => {
  const root = file.root()
  const statements = root.findAll({
    rule: { any: [{ kind: 'import_statement' }, { kind: 'export_statement' }] },
  })
  const edits = statements.flatMap((statement) => {
    const source = statement.field('source')
    if (!source || source.text().slice(1, -1) !== params.from) return []
    return [source.replace(JSON.stringify(params.to))]
  })
  return edits.length ? root.commitEdits(edits) : null
}

export default renameImport
