import { randomUUID } from 'node:crypto'
import { TemplateError } from './errors.ts'
import { assertKindWorkbench } from './kind-workbench.ts'
import type {
  CopyTemplateInput,
  CreateTemplateInput,
  ListTemplatesInput,
  ReadTemplateInput,
  RetireTemplateInput,
  TemplateOperations,
  UpdateTemplateInput,
} from './operations.ts'
import { parseTemplateSnapshot } from './snapshot.ts'
import type { JsonValue, TemplateKind, TemplateScope, TemplateSummary, TemplateVersion } from './types.ts'

type StoredVersion = {
  snapshot: JsonValue
  snapshotHash: string
}

type StoredTemplate = {
  templateId: string
  ownerNamespace: string
  workbench: TemplateScope['workbench']
  kind: TemplateKind
  name: string
  versions: Map<number, StoredVersion>
  latestVersion: number
  status: 'active' | 'retired'
}

function storedSnapshot(snapshot: JsonValue): StoredVersion {
  return parseTemplateSnapshot(snapshot)
}

export class TemplateCatalog implements TemplateOperations {
  private readonly templates = new Map<string, StoredTemplate>()

  create(input: CreateTemplateInput): TemplateVersion {
    assertKindWorkbench(input.scope.workbench, input.kind)
    if (this.activeNameExists(input.scope, input.kind, input.name)) {
      throw new TemplateError('TEMPLATE_NAME_CONFLICT', 'active template name already exists')
    }
    const templateId = randomUUID()
    const stored = storedSnapshot(input.snapshot)
    const template: StoredTemplate = {
      templateId,
      ownerNamespace: input.scope.ownerNamespace,
      workbench: input.scope.workbench,
      kind: input.kind,
      name: input.name,
      versions: new Map([[1, stored]]),
      latestVersion: 1,
      status: 'active',
    }
    this.templates.set(templateId, template)
    return this.versionView(template, 1)
  }

  update(input: UpdateTemplateInput): TemplateVersion {
    assertKindWorkbench(input.scope.workbench, input.kind)
    const template = this.templateFor(input.scope, input.kind, input.templateId)
    if (template.latestVersion !== input.expectedVersion) {
      throw new TemplateError('TEMPLATE_VERSION_CONFLICT', 'template version changed')
    }
    if (template.status === 'retired') {
      throw new TemplateError('TEMPLATE_RETIRED', 'template is retired')
    }
    const nextVersion = template.latestVersion + 1
    template.versions.set(nextVersion, storedSnapshot(input.snapshot))
    template.latestVersion = nextVersion
    return this.versionView(template, nextVersion)
  }

  copy(input: CopyTemplateInput): TemplateVersion {
    assertKindWorkbench(input.scope.workbench, input.kind)
    const source = this.read({
      scope: input.scope,
      kind: input.kind,
      templateId: input.sourceTemplateId,
      version: input.sourceVersion,
    })
    return this.create({
      scope: input.scope,
      kind: input.kind,
      name: input.name,
      snapshot: source.snapshot,
    })
  }

  read(input: ReadTemplateInput): TemplateVersion {
    const template = this.templateFor(input.scope, input.kind, input.templateId)
    if (!template.versions.has(input.version)) {
      throw new TemplateError('TEMPLATE_VERSION_NOT_FOUND', 'template version not found')
    }
    if (input.purpose === 'new-run' && template.status === 'retired') {
      throw new TemplateError('TEMPLATE_RETIRED', 'template is retired')
    }
    return this.versionView(template, input.version)
  }

  retire(input: RetireTemplateInput): TemplateSummary {
    assertKindWorkbench(input.scope.workbench, input.kind)
    const template = this.templateFor(input.scope, input.kind, input.templateId)
    if (template.latestVersion !== input.expectedVersion) {
      throw new TemplateError('TEMPLATE_VERSION_CONFLICT', 'template version changed')
    }
    template.status = 'retired'
    return this.summaryView(template)
  }

  list(input: ListTemplatesInput): TemplateSummary[] {
    assertKindWorkbench(input.scope.workbench, input.kind)
    const includeRetired = input.includeRetired ?? false
    return [...this.templates.values()]
      .filter(
        (template) =>
          template.ownerNamespace === input.scope.ownerNamespace &&
          template.workbench === input.scope.workbench &&
          template.kind === input.kind &&
          (includeRetired || template.status === 'active'),
      )
      .map((template) => this.summaryView(template))
  }

  private templateFor(scope: TemplateScope, kind: TemplateKind, templateId: string): StoredTemplate {
    const template = this.templates.get(templateId)
    if (
      !template ||
      template.ownerNamespace !== scope.ownerNamespace ||
      template.workbench !== scope.workbench ||
      template.kind !== kind
    ) {
      throw new TemplateError('TEMPLATE_NOT_FOUND', 'template not found')
    }
    return template
  }

  private activeNameExists(scope: TemplateScope, kind: TemplateKind, name: string): boolean {
    return [...this.templates.values()].some(
      (template) =>
        template.status === 'active' &&
        template.ownerNamespace === scope.ownerNamespace &&
        template.workbench === scope.workbench &&
        template.kind === kind &&
        template.name === name,
    )
  }

  private versionView(template: StoredTemplate, version: number): TemplateVersion {
    const stored = template.versions.get(version)
    if (!stored) {
      throw new TemplateError('TEMPLATE_VERSION_NOT_FOUND', 'template version not found')
    }
    return {
      templateId: template.templateId,
      version,
      name: template.name,
      kind: template.kind,
      workbench: template.workbench,
      snapshot: structuredClone(stored.snapshot),
      snapshotHash: stored.snapshotHash,
    }
  }

  private summaryView(template: StoredTemplate): TemplateSummary {
    return {
      templateId: template.templateId,
      name: template.name,
      kind: template.kind,
      workbench: template.workbench,
      latestVersion: template.latestVersion,
      status: template.status,
    }
  }
}
