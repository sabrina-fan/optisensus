import { randomUUID } from 'node:crypto'
import { createEmptyCanvasDocument, documentForSave, parseCanvasDocument } from './document.ts'
import { fail } from './errors.ts'
import { createCanvasExportPackage, parseCanvasPackage } from './package.ts'
import {
  parseCanvasScope,
  parseExpectedVersion,
  parseExportTimestamp,
  parseProjectId,
  parseProjectName,
  requireCanvasWorkbench,
} from './scope.ts'
import type {
  CanvasDocument,
  CanvasExportPackage,
  CanvasProject,
  CanvasProjectStatus,
  CanvasProjectStoreOptions,
  CanvasProjectSummary,
  CanvasScope,
  CopyCanvasProjectInput,
  CreateCanvasProjectInput,
  DeleteCanvasProjectInput,
  ExportCanvasPackageInput,
  ImportCanvasArchiveInput,
  ImportCanvasPackageInput,
  ImportedCanvasProject,
  ListCanvasProjectsInput,
  OpenCanvasProjectInput,
  RenameCanvasProjectInput,
  SaveCanvasDocumentInput,
} from './types.ts'
import {
  assertInputObject,
  failInput,
  identifierValue,
  nameValue,
  timestampValue,
  type Fail,
} from './validate.ts'

type StoredCanvasProject = {
  id: string
  scope: CanvasScope
  name: string
  version: number
  status: CanvasProjectStatus
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  document: CanvasDocument
}

const internalFail: Fail = (message) => {
  throw new Error(message)
}

function scopeMatches(left: CanvasScope, right: CanvasScope): boolean {
  return (
    left.workspaceId === right.workspaceId &&
    left.workbench === right.workbench &&
    left.ownerNamespace === right.ownerNamespace
  )
}

function compareProjects(left: StoredCanvasProject, right: StoredCanvasProject): number {
  const byCreatedAt = left.createdAt.localeCompare(right.createdAt)
  return byCreatedAt === 0 ? left.id.localeCompare(right.id) : byCreatedAt
}

function summaryView(project: StoredCanvasProject): CanvasProjectSummary {
  return {
    id: project.id,
    name: project.name,
    version: project.version,
    status: project.status,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    deletedAt: project.deletedAt,
  }
}

function projectView(project: StoredCanvasProject): CanvasProject {
  return { ...summaryView(project), document: parseCanvasDocument(project.document) }
}

function assertVersion(project: StoredCanvasProject, expectedVersion: number): void {
  if (project.version !== expectedVersion) {
    fail('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
  }
}

export class CanvasProjectStore {
  private readonly projects = new Map<string, StoredCanvasProject>()
  private readonly now: () => string
  private readonly nextId: () => string

  constructor(options: CanvasProjectStoreOptions = {}) {
    this.now = options.now ?? (() => new Date().toISOString())
    this.nextId = options.nextId ?? (() => `prj_${randomUUID()}`)
  }

  create(input: CreateCanvasProjectInput): CanvasProject {
    assertInputObject(input, '创建画布输入')
    const scope = parseCanvasScope(input.scope)
    requireCanvasWorkbench(scope)
    const name = parseProjectName(input.name)
    const document =
      input.document === undefined ? createEmptyCanvasDocument() : parseCanvasDocument(input.document)
    const now = this.timestamp()
    const stored: StoredCanvasProject = {
      id: this.projectId(),
      scope,
      name,
      version: 1,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      document,
    }
    this.projects.set(stored.id, stored)
    return projectView(stored)
  }

  open(input: OpenCanvasProjectInput): CanvasProject {
    assertInputObject(input, '打开画布输入')
    const scope = parseCanvasScope(input.scope)
    requireCanvasWorkbench(scope)
    const projectId = parseProjectId(input.projectId)
    return projectView(this.requireActive(scope, projectId))
  }

  list(input: ListCanvasProjectsInput): CanvasProjectSummary[] {
    assertInputObject(input, '画布列表输入')
    const scope = parseCanvasScope(input.scope)
    requireCanvasWorkbench(scope)
    if (input.includeDeleted !== undefined && typeof input.includeDeleted !== 'boolean') {
      failInput('includeDeleted 必须是布尔值')
    }
    const includeDeleted = input.includeDeleted ?? false
    return [...this.projects.values()]
      .filter(
        (project) => scopeMatches(project.scope, scope) && (includeDeleted || project.status === 'active'),
      )
      .sort(compareProjects)
      .map(summaryView)
  }

  rename(input: RenameCanvasProjectInput): CanvasProject {
    assertInputObject(input, '改名输入')
    const scope = parseCanvasScope(input.scope)
    requireCanvasWorkbench(scope)
    const projectId = parseProjectId(input.projectId)
    const expectedVersion = parseExpectedVersion(input.expectedVersion)
    const name = parseProjectName(input.name)
    const project = this.requireActive(scope, projectId)
    assertVersion(project, expectedVersion)
    project.name = name
    project.document.autoTitlePending = false
    project.version += 1
    project.updatedAt = this.timestamp()
    return projectView(project)
  }

  saveDocument(input: SaveCanvasDocumentInput): CanvasProject {
    assertInputObject(input, '保存文档输入')
    const scope = parseCanvasScope(input.scope)
    requireCanvasWorkbench(scope)
    const projectId = parseProjectId(input.projectId)
    const expectedVersion = parseExpectedVersion(input.expectedVersion)
    const project = this.requireActive(scope, projectId)
    assertVersion(project, expectedVersion)
    project.document = documentForSave(project.document, input.document)
    project.version += 1
    project.updatedAt = this.timestamp()
    return projectView(project)
  }

  copy(input: CopyCanvasProjectInput): CanvasProject {
    assertInputObject(input, '复制画布输入')
    const scope = parseCanvasScope(input.scope)
    requireCanvasWorkbench(scope)
    const projectId = parseProjectId(input.projectId)
    const expectedVersion = parseExpectedVersion(input.expectedVersion)
    const name = parseProjectName(input.name)
    const source = this.requireActive(scope, projectId)
    assertVersion(source, expectedVersion)
    const now = this.timestamp()
    const document = parseCanvasDocument(source.document)
    document.autoTitlePending = false
    const copy: StoredCanvasProject = {
      id: this.projectId(),
      scope: { ...source.scope },
      name,
      version: 1,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      document,
    }
    this.projects.set(copy.id, copy)
    return projectView(copy)
  }

  softDelete(input: DeleteCanvasProjectInput): CanvasProjectSummary {
    assertInputObject(input, '删除画布输入')
    const scope = parseCanvasScope(input.scope)
    requireCanvasWorkbench(scope)
    const projectId = parseProjectId(input.projectId)
    const expectedVersion = parseExpectedVersion(input.expectedVersion)
    const project = this.requireActive(scope, projectId)
    assertVersion(project, expectedVersion)
    const now = this.timestamp()
    project.status = 'deleted'
    project.deletedAt = now
    project.updatedAt = now
    project.version += 1
    return summaryView(project)
  }

  importPackage(input: ImportCanvasPackageInput): CanvasProject[] {
    assertInputObject(input, '导入画布包输入')
    const scope = parseCanvasScope(input.scope)
    requireCanvasWorkbench(scope)
    const options = input.mediaDigests === undefined ? {} : { mediaDigests: input.mediaDigests }
    const imported = parseCanvasPackage(input.package, options)
    const now = this.timestamp()
    const prepared = imported.map((item) => this.prepareImported(scope, item, now))
    for (const project of prepared) this.projects.set(project.id, project)
    return prepared.map(projectView)
  }

  importArchive(input: ImportCanvasArchiveInput): CanvasProject[] {
    assertInputObject(input, '导入画布归档输入')
    const scope = parseCanvasScope(input.scope)
    requireCanvasWorkbench(scope)
    if (!Array.isArray(input.projects)) failInput('导入画布归档列表必须是数组')
    const now = this.timestamp()
    const seen = new Set<string>()
    const prepared = input.projects.map((entry) => {
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        failInput('导入画布归档条目必须是对象')
      }
      const id = parseProjectId(entry.id)
      if (seen.has(id)) failInput(`导入画布 ID 重复：${id}`)
      seen.add(id)
      if (this.projects.has(id)) fail('CANVAS_VERSION_CONFLICT', '画布项目 ID 已存在')
      if (typeof entry.project !== 'object' || entry.project === null || Array.isArray(entry.project)) {
        failInput('导入画布内容必须是对象')
      }
      return this.prepareImported(scope, entry.project, now, id)
    })
    for (const project of prepared) this.projects.set(project.id, project)
    return prepared.map(projectView)
  }

  exportPackage(input: ExportCanvasPackageInput): CanvasExportPackage {
    assertInputObject(input, '导出画布包输入')
    const scope = parseCanvasScope(input.scope)
    requireCanvasWorkbench(scope)
    const exportedAt =
      input.exportedAt === undefined ? this.timestamp() : parseExportTimestamp(input.exportedAt)
    const projects = this.projectsForExport(scope, input.projectIds)
    return createCanvasExportPackage({ projects, exportedAt })
  }

  private prepareImported(
    scope: CanvasScope,
    item: ImportedCanvasProject,
    now: string,
    id: string = this.projectId(),
  ): StoredCanvasProject {
    return {
      id,
      scope: { ...scope },
      name: nameValue(item.name, '画布名称', internalFail),
      version: 1,
      status: 'active',
      createdAt: timestampValue(item.createdAt, '画布创建时间', internalFail),
      updatedAt: now,
      deletedAt: null,
      document: parseCanvasDocument(item.document),
    }
  }

  private projectsForExport(scope: CanvasScope, projectIds: readonly string[] | undefined): CanvasProject[] {
    if (projectIds === undefined) {
      return [...this.projects.values()]
        .filter((project) => scopeMatches(project.scope, scope) && project.status === 'active')
        .sort(compareProjects)
        .map(projectView)
    }
    if (!Array.isArray(projectIds) || projectIds.length === 0) {
      failInput('导出项目 ID 列表必须是非空数组')
    }
    const seen = new Set<string>()
    return projectIds.map((rawId) => {
      const projectId = parseProjectId(rawId)
      if (seen.has(projectId)) failInput(`导出项目 ID 重复：${projectId}`)
      seen.add(projectId)
      return projectView(this.requireActive(scope, projectId))
    })
  }

  private requireActive(scope: CanvasScope, projectId: string): StoredCanvasProject {
    const project = this.projects.get(projectId)
    if (!project || project.status !== 'active' || !scopeMatches(project.scope, scope)) {
      return fail('CANVAS_PROJECT_NOT_FOUND', '画布项目不存在')
    }
    return project
  }

  private timestamp(): string {
    return timestampValue(this.now(), '项目时间', internalFail)
  }

  private projectId(): string {
    return identifierValue(this.nextId(), '项目 ID', internalFail)
  }
}
