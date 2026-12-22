/**
 * Fonts as a project sees them: `font install` (CLI) and `POST /api/font-install` (local editor) both put the chosen
 * roles into the project, record them in `manifest.fonts`, and - unless the caller keeps the pages untouched - link their
 * CSS from every page.
 */
import type { Project } from '../core/project';
import type { Runtime } from '../runtime';
import { type InstallResult } from './install';
/** A previously injected font stylesheet link (self-closed or not). */
export declare const FONT_LINK: RegExp;
export declare const fontLinkTag: (cssPath: string) => string;
/**
 * `html` with the font links replaced by `links`: before `</head>`; a page without it gets them after an open `<head>`,
 * before `<body`, or before its first tag (browsers hoist a `<link>` into the head). Links the page already had are replaced,
 * so a page that has exactly these links comes back identical.
 */
export declare const withFontLinks: (html: string, links: string) => string;
/**
 * The `<link>` tags of every installed font, as a page has them; empty when the project has no fonts. With the page's
 * `html`, a font whose family the page embeds as `@font-face` is left out.
 */
export declare const installedFontLinks: (project: Project, html?: string) => string;
/** What `linkInstalledFonts` did: the pages it changed and, defensively, the ones it could not read or write. */
export interface FontLinkReport {
    linked: string[];
    failed?: {
        page: string;
        reason: string;
    }[];
}
/**
 * Every page (or just `only`) gets a link for every installed font, replacing the links it had. Returns the pages that
 * changed; a page that already has exactly these links is not written.
 */
export declare const linkInstalledFonts: (project: Project, only?: readonly string[]) => Promise<FontLinkReport>;
/**
 * A warning for each installed `cjk-*` role when the project's copy language is known and not Chinese: the export carries the
 * CSS a page links on every page, and the Chinese stylesheets are large. Only a warning, the roles are installed anyway; an
 * unknown language (nothing saved by `settings`) warns about nothing.
 */
export declare const cjkFontWarnings: (project: Project, roleIds: readonly string[]) => string[];
export interface FontInstall {
    result: InstallResult;
    fontLinks: FontLinkReport;
}
/**
 * Install `rolesCsv` into the project and save the manifest. With `injectLinks`, every page gets a link for every installed
 * font (`fontLinks` says which pages changed); the editor passes `false` so its unsaved canvas keeps its own font CSS.
 */
export declare const installFonts: (rt: Runtime, project: Project, rolesCsv: string, injectLinks: boolean) => Promise<FontInstall>;
/** `installFonts` for callers that only need what was installed. */
export declare const installFontsIntoProject: (rt: Runtime, project: Project, rolesCsv: string, injectLinks: boolean) => Promise<InstallResult>;
