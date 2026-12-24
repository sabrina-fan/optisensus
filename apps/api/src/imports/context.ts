import type {
  AccountDataEntry,
  DamagedMember,
  DigestMismatch,
  ImportFinding,
  LocalPathFinding,
  MissingMedia,
  UnparseableField,
} from './types.ts'

export type ImportContext = {
  members: Map<string, Buffer>
  includeAccountData: boolean
  findings: ImportFinding[]
  missingMedia: MissingMedia[]
  damagedMembers: DamagedMember[]
  digestMismatches: DigestMismatch[]
  localPaths: LocalPathFinding[]
  unparseableFields: UnparseableField[]
  accountEntries: AccountDataEntry[]
}

export function createImportContext(
  members: Map<string, Buffer>,
  includeAccountData: boolean,
): ImportContext {
  return {
    members,
    includeAccountData,
    findings: [],
    missingMedia: [],
    damagedMembers: [],
    digestMismatches: [],
    localPaths: [],
    unparseableFields: [],
    accountEntries: [],
  }
}

function addFinding(
  ctx: ImportContext,
  code: string,
  severity: ImportFinding['severity'],
  message: string,
  location: string,
): void {
  ctx.findings.push({ code, severity, message, location })
}

export function addError(ctx: ImportContext, code: string, message: string, location: string): void {
  addFinding(ctx, code, 'error', message, location)
}

function addWarning(ctx: ImportContext, code: string, message: string, location: string): void {
  addFinding(ctx, code, 'warning', message, location)
}

export function addUnparseableField(ctx: ImportContext, location: string, reason: string): void {
  ctx.unparseableFields.push({ location, field: location, reason })
  addError(ctx, 'UNPARSEABLE_FIELD', reason, location)
}

export function addMissingMedia(ctx: ImportContext, item: MissingMedia): void {
  ctx.missingMedia.push(item)
  addError(ctx, 'MISSING_MEDIA', `缺少媒体文件：${item.expectedPath}`, item.field)
}

export function addDigestMismatch(ctx: ImportContext, item: DigestMismatch): void {
  ctx.digestMismatches.push(item)
  addError(ctx, 'MEDIA_DIGEST_MISMATCH', `媒体摘要与声明不一致：${item.path}`, item.location)
}

export function addDamagedMember(ctx: ImportContext, item: DamagedMember): void {
  ctx.damagedMembers.push(item)
  addError(ctx, item.code, item.message, `member:${item.path}`)
}

export function addAccountEntry(ctx: ImportContext, entry: AccountDataEntry): void {
  ctx.accountEntries.push(entry)
  ctx.findings.push({
    code:
      entry.kind === 'credential' ? 'CREDENTIAL_DATA_REMOVED' : `ACCOUNT_DATA_${entry.action.toUpperCase()}`,
    severity: 'info',
    message:
      entry.action === 'removed'
        ? `已移除${entry.kind === 'credential' ? '凭据' : '账号'}字段：${entry.key}`
        : `已按用户选择保留账号字段：${entry.key}`,
    location: entry.location,
  })
}

export function addLocalPath(ctx: ImportContext, location: string, value: string): void {
  if (ctx.localPaths.length >= 100) return
  if (ctx.localPaths.some((item) => item.location === location && item.value === value)) return
  ctx.localPaths.push({ location, value })
  addWarning(ctx, 'LOCAL_PATH', `包含本机绝对路径：${value}`, location)
}

export function hasErrors(ctx: ImportContext): boolean {
  return ctx.findings.some((finding) => finding.severity === 'error')
}
