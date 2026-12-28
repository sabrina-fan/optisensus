import { asRecord } from '../../../lib/identity-client.ts'
import { benches, read, rolePath, rows, spacesPath, type Bench } from './access.ts'
import { Opening } from './Opening.tsx'

type Props = { space: string; only: Bench | undefined }
async function Members({ space, only }: Props) {
  const result = await read(rolePath(space))
  if (!result) return <p role="alert">授权状态无法读取，请返回总览。</p>
  const platform = result.platformAdmin === true && !only
  const openings = rows(result.workbenches)
  const visible = benches.filter((key) => !only || key === only)
  return (
    <>
      <h2>{String(asRecord(result.workspace)?.name)}</h2>
      {visible.map((key) => {
        const row = openings.find((item) => item.workbench === key)
        if (!row && !platform) return <p key={key}>无此工作台的管理权限。</p>
        return <Opening key={key} platform={platform} space={space} workbench={key} row={row} />
      })}
    </>
  )
}
export async function Space({ space, only }: Props) {
  if (only) return <Members space={space} only={only} />
  const directory = await read(spacesPath)
  const selected = directory && rows(directory.workspaces).find((item) => item.id === space)
  return (
    <>
      <a href="/admin/roles">← 全部空间</a>
      {!selected ? <p role="alert">空间不存在或无法访问。</p> : <Members space={space} only={undefined} />}
    </>
  )
}
