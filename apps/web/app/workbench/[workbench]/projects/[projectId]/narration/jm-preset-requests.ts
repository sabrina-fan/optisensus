import { bundleClient, BundleClientError, type BundleSummary } from '../../../../../../lib/bundles.ts'
import { narrationPresetAccess } from '../../../../../../lib/narration-access.ts'
import { consumeWorkbenchReview } from '../../../../../../lib/workbench-review.ts'
import { narrationProjectPath } from '../../../../../../lib/narration-client.ts'

export function jmPresetClient(workspaceId: string, projectId: string) {
  const bundles = bundleClient(workspaceId, 'jm')
  const project = narrationProjectPath(workspaceId, projectId)
  const mediaURL = (id: string, key: string) => bundles.mediaURL(id, key)

  // 在事件或 effect 发起时绑定一次，整批详情和后续留存都使用同一项目会话。
  async function run<T>(action: (requests: PresetRequests) => Promise<T>) {
    const access = narrationPresetAccess(project)
    let denied = false
    async function send<R>(request: () => Promise<R>) {
      access.ensureActive()
      try {
        const result = await request()
        access.ensureActive()
        return result
      } catch (error) {
        if (error instanceof BundleClientError) {
          if (error.status === 401 || error.status === 403) denied = true
          if (error.status === 401) access.stop('expired')
          if (error.status === 403) {
            access.ensureActive()
            const scope = { actor: access.actorFingerprint, workbench: 'jm' as const, workspaceId, projectId }
            if (!consumeWorkbenchReview(error.response, scope)) await access.verify()
          }
        }
        throw error
      }
    }
    const result = await action({
      list: async () => {
        const result = await send(() => bundles.list())
        await access.check()
        return result
      },
      // 目录和元数据作为整批交付，读取中不展示条目。最终项目核验已包含账号。
      directory: async (load) => {
        const { items } = await send(() => bundles.list())
        const data = await load(items).catch(async (error: unknown) => {
          if (!denied) await access.check()
          throw error
        })
        if (data === undefined) await access.check()
        else await access.verify()
        return data
      },
      detail: (id) => send(() => bundles.detail(id)),
      copy: async (id) => {
        const result = await send(() => bundles.copy(id, 'jm-' + id))
        await access.check()
        return result
      },
      verify: access.verify,
      mediaURL,
    })
    access.ensureActive()
    return result
  }
  return { run, mediaURL }
}

type Bundles = ReturnType<typeof bundleClient>
export type PresetRequests = Pick<Bundles, 'list' | 'detail' | 'mediaURL'> & {
  directory: <T>(load: (items: BundleSummary[]) => Promise<T>) => Promise<T>
  verify: () => Promise<void>
  copy: (id: string) => ReturnType<Bundles['copy']>
}
