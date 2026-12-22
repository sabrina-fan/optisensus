import type { Runtime } from '../runtime';
export interface AuditIssue {
    code: string;
    severity: 'error' | 'warning';
    message: string;
    evidence?: unknown;
}
export interface AuditPage {
    id: string;
    sourceHtml: string;
    status: 'accepted' | 'failed';
    issues: AuditIssue[];
    facts: Record<string, unknown>;
    artifacts: Record<string, unknown>;
}
export interface AuditOptions {
    /** Output directory (`pages/`, `preview/`, `report.json`). */
    readonly outDir: string;
    /** Declared canvas size; when set, a root that differs by more than 2px is an error. */
    readonly width?: number;
    readonly height?: number;
    readonly scale?: number;
    readonly selector?: string;
    readonly previewWidth?: number;
    /** The directory pages may read from (images, CSS, fonts next to them). Default: the file's own directory. */
    readonly root?: string;
}
export interface AuditReport {
    schemaVersion: 'render-audit.v1';
    acceptanceScope: 'render-audit-only';
    renderOnlyNote: string;
    generatedAt: string;
    summary: {
        total: number;
        pageCount: number;
        accepted: number;
        failed: number;
        issuesByCode: Record<string, number>;
        acceptedMeaning: string;
    };
    reviews: never[];
    pages: AuditPage[];
}
/** The texts of the issues the in-page audit (`AUDIT_SCRIPT`) finds, by issue code. */
export declare const auditMessages: () => Record<string, string>;
/** Source-level rules that need no browser: no scripts, and external references are reported. */
export declare const staticScan: (html: string) => AuditIssue[];
/** Files named explicitly plus the `*.html` files of `htmlDir`, absolute and unique, in that order. */
export declare const collectHtml: (rt: Runtime, files: readonly string[], htmlDir?: string) => Promise<string[]>;
/** Audit and render `files`; writes `report.json` and returns it. The caller turns `summary.failed` into an exit code. */
export declare const auditHtmlFiles: (rt: Runtime, files: readonly string[], options: AuditOptions) => Promise<AuditReport>;
