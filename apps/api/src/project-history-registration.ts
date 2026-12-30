import { HistoryTasksService } from './project-history-tasks.service.js'
import { ProjectHistoryArchiveService } from './project-history-archive.service.js'
import { ProjectHistoryContextService } from './project-history-context.service.js'
import { ProjectHistoryDatabaseService } from './project-history-database.service.js'
import { ProjectHistoryHttpService } from './project-history-http.service.js'
import { ProjectHistoryController } from './project-history.controller.js'

export const PROJECT_HISTORY_CONTROLLERS = [ProjectHistoryController]

export const PROJECT_HISTORY_PROVIDERS = [
  HistoryTasksService,
  ProjectHistoryDatabaseService,
  ProjectHistoryContextService,
  ProjectHistoryArchiveService,
  ProjectHistoryHttpService,
]
