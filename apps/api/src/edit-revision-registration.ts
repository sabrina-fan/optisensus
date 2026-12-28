import { EditRevisionLayoutRenderService } from './edit-revision-layout-render.service.js'
import { EditRevisionCaptureService } from './edit-revision-capture.service.js'
import { EditRevisionLayoutService } from './edit-revision-layout.service.js'
import { EditRevisionVisionService } from './edit-revision-vision.service.js'
import { EditRevisionController } from './edit-revision.controller.js'
import { EditRevisionDatabaseService } from './edit-revision-database.service.js'
import { EditRevisionContextService } from './edit-revision-context.service.js'
import { EditRevisionModelService } from './edit-revision-model.service.js'
import { EditRevisionResourcesService } from './edit-revision-resources.service.js'
import { EditRevisionAnnotationsService } from './edit-revision-annotations.service.js'
import { EditRevisionPatchesService } from './edit-revision-patches.service.js'
import { EditRevisionHttpService } from './edit-revision-http.service.js'

export const EDIT_REVISION_CONTROLLERS = [EditRevisionController]

export const EDIT_REVISION_PROVIDERS = [
  EditRevisionDatabaseService,
  EditRevisionContextService,
  EditRevisionModelService,
  EditRevisionResourcesService,
  EditRevisionAnnotationsService,
  EditRevisionPatchesService,
  EditRevisionCaptureService,
  EditRevisionLayoutService,
  EditRevisionLayoutRenderService,
  EditRevisionVisionService,
  EditRevisionHttpService,
]
