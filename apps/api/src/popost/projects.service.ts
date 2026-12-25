import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { isUniqueViolation } from '../delivery-failures.js'
import { PopostDatabaseService } from './database.service.ts'
import { PopostError } from './errors.ts'
import type { PopostHttpScope } from './http-support.ts'
import { ownerScopeOf } from './http-support.ts'
import { parseCreateProjectBody, parsePatchProjectBody } from './policy.ts'
import { PopostRendersService } from './renders.service.ts'
import { buildSnapshot, projectRequestHash, snapshotDigestOf } from './snapshot.ts'
import type { PopostStore } from './store.ts'
import type { PopostOwnerScope, PopostProjectRecord, PopostVersionRecord } from './types.ts'
import { detailView, projectView } from './views.ts'

@Injectable()
export class PopostProjectsService {
  constructor(
    @Inject(PopostDatabaseService) private readonly database: PopostDatabaseService,
    @Inject(PopostRendersService) private readonly renders: PopostRendersService,
  ) {}

  async list(scope: PopostHttpScope) {
    const store = await this.database.store()
    const projects = await store.listProjects(ownerScopeOf(scope))
    return { status: 200, body: { status: 'ok', projects: projects.map(projectView) } }
  }

  private async requireProject(
    store: PopostStore,
    owner: PopostOwnerScope,
    popostId: string,
  ): Promise<PopostProjectRecord> {
    const project = await store.findProject(owner, popostId)
    if (!project) throw new PopostError('POPOST_PROJECT_NOT_FOUND', '场景工程不存在或无权访问')
    return project
  }

  private async detailOf(
    store: PopostStore,
    scope: PopostHttpScope,
    project: PopostProjectRecord,
    version?: PopostVersionRecord,
  ) {
    const owner = ownerScopeOf(scope)
    const versions = await store.listVersions(owner, project.id)
    const current = version ?? (await store.findVersion(owner, project.id, project.latestVersion))
    if (!current) throw new PopostError('POPOST_PROJECT_NOT_FOUND', '场景工程不存在或无权访问')
    const renderViews = await this.renders.views(scope, await store.listRenders(owner, project.id))
    return detailView({ project, version: current, versions, renders: renderViews })
  }

  async detail(scope: PopostHttpScope, popostId: string) {
    const store = await this.database.store()
    const project = await this.requireProject(store, ownerScopeOf(scope), popostId)
    return { status: 200, body: { status: 'ok', ...(await this.detailOf(store, scope, project)) } }
  }

  private async replay(
    store: PopostStore,
    scope: PopostHttpScope,
    existing: PopostProjectRecord,
    requestHash: string,
  ) {
    if (existing.requestHash !== requestHash) {
      throw new PopostError('POPOST_REQUEST_CONFLICT', '请求标识与已有工程冲突')
    }
    return {
      status: 200,
      body: { status: 'ok', reused: true, ...(await this.detailOf(store, scope, existing)) },
    }
  }

  async create(scope: PopostHttpScope, body: unknown) {
    const input = parseCreateProjectBody(body)
    const snapshot = buildSnapshot(input.name, input.spec)
    const snapshotDigest = snapshotDigestOf(snapshot)
    const requestHash = projectRequestHash({ name: input.name, snapshotDigest })
    const store = await this.database.store()
    const owner = ownerScopeOf(scope)
    const existing = await store.findProjectByRequestKey(owner, input.requestKey)
    if (existing) return this.replay(store, scope, existing, requestHash)
    const now = new Date().toISOString()
    const project: PopostProjectRecord = {
      id: `pp_${randomUUID()}`,
      scope: owner,
      requestKey: input.requestKey,
      requestHash,
      name: input.name,
      latestVersion: 1,
      createdByUserId: scope.userId,
      createdAt: now,
      updatedAt: now,
    }
    const version: PopostVersionRecord = {
      id: `ppv_${randomUUID()}`,
      scope: owner,
      popostId: project.id,
      version: 1,
      name: input.name,
      snapshot,
      snapshotDigest,
      createdByUserId: scope.userId,
      createdAt: now,
    }
    try {
      await store.createProjectWithVersion(project, version)
    } catch (error) {
      if (!isUniqueViolation(error)) throw error
      const raced = await store.findProjectByRequestKey(owner, input.requestKey)
      if (!raced) throw error
      return this.replay(store, scope, raced, requestHash)
    }
    return {
      status: 201,
      body: {
        status: 'ok',
        reused: false,
        ...(await this.detailOf(store, scope, project, version)),
      },
    }
  }

  async update(scope: PopostHttpScope, popostId: string, body: unknown) {
    const input = parsePatchProjectBody(body)
    const store = await this.database.store()
    const owner = ownerScopeOf(scope)
    const project = await this.requireProject(store, owner, popostId)
    if (project.latestVersion !== input.expectedVersion) {
      throw new PopostError('POPOST_VERSION_CONFLICT', '工程已被更新，请刷新后再试')
    }
    const current = await store.findVersion(owner, popostId, project.latestVersion)
    if (!current) throw new PopostError('POPOST_PROJECT_NOT_FOUND', '场景工程不存在或无权访问')
    const name = input.name ?? project.name
    const spec = input.spec ?? current.snapshot.spec
    const snapshot = buildSnapshot(name, spec)
    const snapshotDigest = snapshotDigestOf(snapshot)
    const now = new Date().toISOString()
    const nextVersion = current.version + 1
    const version: PopostVersionRecord = {
      id: `ppv_${randomUUID()}`,
      scope: owner,
      popostId,
      version: nextVersion,
      name,
      snapshot,
      snapshotDigest,
      createdByUserId: scope.userId,
      createdAt: now,
    }
    let updated: PopostProjectRecord | null
    try {
      updated = await store.updateProjectWithVersion({
        scope: owner,
        popostId,
        expectedVersion: input.expectedVersion,
        project: { ...project, name, latestVersion: nextVersion, updatedAt: now },
        version,
      })
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new PopostError('POPOST_VERSION_CONFLICT', '工程已被更新，请刷新后再试')
      }
      throw error
    }
    if (!updated) throw new PopostError('POPOST_VERSION_CONFLICT', '工程已被更新，请刷新后再试')
    return { status: 200, body: { status: 'ok', ...(await this.detailOf(store, scope, updated, version)) } }
  }
}
