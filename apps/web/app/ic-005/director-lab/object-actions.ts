import { cloneJson, type DirectorProject } from './model.ts'
import { mutateProject } from './project.ts'

export function duplicateObject(project: DirectorProject, id: string, copyId: string) {
  return mutateProject(project, (draft) => {
    const source = draft.objects.find((o) => o.id === id)
    if (!source) throw new Error('所选对象不存在')
    const copy = cloneJson(source)
    copy.id = copyId
    copy.name = copy.name.slice(0, 196) + ' 副本'
    copy.transform.position[0] += 0.5
    draft.objects.push(copy)
  })
}
