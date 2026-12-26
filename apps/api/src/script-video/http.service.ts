import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from '../access-policy.js'
import { ScriptVideoArchivesService } from './archives.service.js'
import { ScriptVideoContextService } from './context.service.ts'
import { ScriptVideoCopiesService } from './copies.service.ts'
import { ScriptVideoError } from './errors.ts'
import { exampleDetailView, exampleListView } from './examples.ts'
import type { ScriptVideoRoute } from './http-support.ts'
import { parseEmptyBody } from './policy.ts'
import { ScriptVideoRendersService } from './renders.service.ts'

@Injectable()
export class ScriptVideoHttpService {
  constructor(
    @Inject(ScriptVideoContextService) private readonly context: ScriptVideoContextService,
    @Inject(ScriptVideoCopiesService) private readonly copies: ScriptVideoCopiesService,
    @Inject(ScriptVideoRendersService) private readonly renders: ScriptVideoRendersService,
    @Inject(ScriptVideoArchivesService) private readonly archives: ScriptVideoArchivesService,
  ) {}

  examples(route: ScriptVideoRoute): Promise<AccessResult> {
    return this.context.run(route, 'read_script_video_examples', false, async () => ({
      status: 200,
      body: { status: 'ok', examples: exampleListView() },
    }))
  }

  example(route: ScriptVideoRoute, exampleId: string): Promise<AccessResult> {
    return this.context.run(route, 'read_script_video_example', false, async () => {
      const example = exampleDetailView(exampleId)
      if (!example) throw new ScriptVideoError('SCRIPT_VIDEO_EXAMPLE_NOT_FOUND', '示例不存在或不可用')
      return { status: 200, body: { status: 'ok', example } }
    })
  }

  preview(route: ScriptVideoRoute, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'preview_script_video', false, async () => this.copies.preview(body))
  }

  modelProfiles(route: ScriptVideoRoute, purpose: string | undefined): Promise<AccessResult> {
    return this.context.run(route, 'read_script_video_models', false, async () =>
      this.copies.modelProfiles(route, purpose),
    )
  }

  listCopies(route: ScriptVideoRoute): Promise<AccessResult> {
    return this.context.run(route, 'list_script_video_copies', false, async (scope) =>
      this.copies.list(scope),
    )
  }

  createCopy(route: ScriptVideoRoute, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'create_script_video_copy', true, async (scope) =>
      this.copies.create(route, scope, body),
    )
  }

  getCopy(route: ScriptVideoRoute, copyId: string): Promise<AccessResult> {
    return this.context.run(route, 'read_script_video_copy', false, async (scope) =>
      this.copies.detail(scope, copyId),
    )
  }

  updateCopy(route: ScriptVideoRoute, copyId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'update_script_video_copy', true, async (scope) =>
      this.copies.update(route, scope, copyId, body),
    )
  }

  stopTasks(route: ScriptVideoRoute, copyId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'stop_script_video_tasks', true, async (scope) =>
      this.copies.stopTasks(scope, copyId, body),
    )
  }

  retryTasks(route: ScriptVideoRoute, copyId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'retry_script_video_tasks', true, async (scope) =>
      this.copies.retryTasks(route, scope, copyId, body),
    )
  }

  listRenders(route: ScriptVideoRoute, copyId: string): Promise<AccessResult> {
    return this.context.run(route, 'list_script_video_renders', false, async (scope) => ({
      status: 200,
      body: { status: 'ok', renders: await this.renders.list(scope, copyId) },
    }))
  }

  getRender(route: ScriptVideoRoute, copyId: string, renderId: string): Promise<AccessResult> {
    return this.context.run(route, 'read_script_video_render', false, async (scope) => ({
      status: 200,
      body: { status: 'ok', render: await this.renders.get(scope, copyId, renderId) },
    }))
  }

  createRender(route: ScriptVideoRoute, copyId: string, body: unknown): Promise<AccessResult> {
    return this.context.run(route, 'create_script_video_render', true, async (scope) =>
      this.renders.create(scope, copyId, body),
    )
  }

  retryRender(
    route: ScriptVideoRoute,
    copyId: string,
    renderId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return this.context.run(route, 'retry_script_video_render', true, async (scope) => {
      parseEmptyBody(body)
      return {
        status: 200,
        body: { status: 'ok', render: await this.renders.retry(scope, copyId, renderId) },
      }
    })
  }

  createArchive(
    route: ScriptVideoRoute,
    copyId: string,
    renderId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return this.context.run(route, 'create_script_video_archive', true, async (scope) =>
      this.archives.create(route, scope, copyId, renderId, body),
    )
  }

  getArchive(route: ScriptVideoRoute, copyId: string, renderId: string): Promise<AccessResult> {
    return this.context.run(route, 'read_script_video_archive', false, async (scope) =>
      this.archives.get(route, scope, copyId, renderId),
    )
  }

  retryArchive(
    route: ScriptVideoRoute,
    copyId: string,
    renderId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return this.context.run(route, 'retry_script_video_archive', true, async (scope) =>
      this.archives.retry(route, scope, copyId, renderId, body),
    )
  }

  downloadGrant(
    route: ScriptVideoRoute,
    copyId: string,
    renderId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return this.context.run(route, 'grant_script_video_download', false, async (scope) =>
      this.archives.downloadGrant(route, scope, copyId, renderId, body),
    )
  }
}
