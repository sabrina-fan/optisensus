/**
 * Review evidence (port of `workflow_cli.review_page` and the `review --page series` branch). A review is bound to the
 * exact render the agent looked at: the PNG's hash and the page fingerprint at that time. Editing the page or its assets
 * afterwards makes the review stale.
 */
import type { Project } from '../core/project';
/** Record the agent's visual findings for one page; the page has to have a current render and receipt. */
export declare const reviewPage: (project: Project, pid: string, note: string) => Promise<{
    reviewer: string;
    note: string;
    fingerprint: unknown;
    pngHash: unknown;
}>;
/** Record the findings of the whole sequence, bound to the plan and to every page's current fingerprint. */
export declare const reviewSeries: (project: Project, note: string) => Promise<{
    reviewer: string;
    note: string;
    planHash: string;
    pages: Record<string, string>;
}>;
