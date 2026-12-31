import { checkCreation, current } from './book-creation-control.js'
import type { BookStudioRuntime } from './book-studio-runtime.js'

// 每次调用前查验执行权。保留原服务实例，不给其他并发请求安装拦截器。
function overlay<T extends object>(service: T, methods: Partial<T>): T {
  return Object.assign(Object.create(service ?? null) as T, methods)
}

export function guardedCreationRuntime(
  runtime: BookStudioRuntime,
  check?: () => Promise<void>,
): BookStudioRuntime {
  const { platform, renderer, database } = runtime
  async function effect<T>(operation: () => Promise<T>) {
    if (check) await check()
    checkCreation()
    const result = await operation()
    checkCreation()
    return result
  }
  return overlay(runtime, {
    platform: overlay(platform, {
      transcribe: (...args) => effect(() => platform.transcribe(...args)),
      generateFreeText: (...args) => effect(() => platform.generateFreeText(...args)),
      upload: (...args) => effect(() => platform.upload(...args)),
      acquireHold: (...args) =>
        effect(async () => {
          await platform.acquireHold(...args)
          current.getStore()?.uncommitted.set(args[2], () => platform.releaseHold(...args))
        }),
    }),
    renderer: overlay(renderer, {
      renderLayoutPreviews: (...args) => effect(() => renderer.renderLayoutPreviews(...args)),
      renderFilm: (...args) => effect(() => renderer.renderFilm(...args)),
      renderFreeFragment: (...args) => effect(() => renderer.renderFreeFragment(...args)),
    }),
    database: overlay(database, {
      async assetStore() {
        const store = await database.assetStore()
        return overlay(store, {
          registerGeneratedArtifact: (...args) => effect(() => store.registerGeneratedArtifact(...args)),
          createReference: (...args) => effect(() => store.createReference(...args)),
        })
      },
      async deliveryStore() {
        const store = await database.deliveryStore()
        return overlay(store, {
          createHandoffWithProject: (...args) => effect(() => store.createHandoffWithProject(...args)),
        })
      },
    }),
    save: (...args) =>
      effect(async () => {
        const saved = await runtime.save(...args)
        // 已存入稿件的预览仍需持有，只撤回尚未绑定的本次输出。
        current.getStore()?.uncommitted.clear()
        return saved
      }),
  })
}
