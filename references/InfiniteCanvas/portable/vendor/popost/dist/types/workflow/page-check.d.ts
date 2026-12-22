import type { Project } from '../core/project';
export interface PageProblem {
    page: string;
    code: string;
    message: string;
    fix: string;
}
type Found = Omit<PageProblem, 'page'>;
/** The problems of one page's HTML. */
export declare const pageProblems: (project: Project, html: string) => Promise<Found[]>;
/** The problems of `pids`, in page order; an unreadable page is a problem too. */
export declare const checkPages: (project: Project, pids: readonly string[]) => Promise<PageProblem[]>;
export {};
