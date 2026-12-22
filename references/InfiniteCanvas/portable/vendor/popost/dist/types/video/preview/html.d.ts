/**
 * The HTML the server sends: the shell (its script, shell/main.ts, bundled ahead of time into shell-bundle.ts by
 * bundles/build-video.mjs; its style inlined) and the plain page that lists a project's problems when it has errors.
 */
import type { Problem } from '../types';
export declare const escapeHtml: (s: string) => string;
export declare const shellHtml: (edit?: boolean) => string;
/** The page /page sends instead of the video when the project has errors. */
export declare const errorPageHtml: (problems: readonly Problem[], dir: string) => string;
