/**
 * The grid of the one composition contact sheet, and the picture ratio it is generated at.
 *
 * `series prompt` asks the model for "all pages as separate panels in C columns and R rows"; the job that generates it
 * needs an aspect ratio that suits that grid. Both come from here, so the prompt and the job agree: a panel gets the
 * pages' own proportion instead of being squeezed (three 9:16 pages in a 1:1 sheet) or letterboxed.
 *
 * With `columns x rows` cells on a sheet of ratio `A`, a panel has ratio `A * rows / columns`. A page scaled to fit its
 * panel fills `min(q, 1/q)` of it, where `q` is panel ratio over page ratio, so the share of the sheet that shows page
 * content is `pages / cells * min(q, 1/q)`. The plan with the largest share wins: the pages stay as big as the sheet allows.
 */
export declare const STANDARD_ASPECTS: readonly string[];
export interface PageSize {
    readonly width: number;
    readonly height: number;
}
export interface Grid {
    readonly columns: number;
    readonly rows: number;
}
export interface SheetPlan extends Grid {
    /** The sheet's picture ratio, one of the candidates (`16:9`). */
    readonly aspect: string;
    /** The ratio of one page, reduced (`9:16`). */
    readonly pageAspect: string;
    /** The share of the sheet that shows page content, 0..1. */
    readonly fill: number;
}
/** `W:H` as a number, or `null` when it is not a ratio of two positive integers of up to three digits. */
export declare const parseAspect: (text: string) => number | null;
/** The ratio most pages have (ties go to the earlier page); a project always has at least one page. */
export declare const typicalPage: (pages: readonly PageSize[]) => PageSize;
export interface PlanOptions {
    /** The ratios the picture model can make; defaults to the common ones. */
    readonly aspects?: readonly string[];
    /** Keep this grid (what the prompt already says) and only pick the ratio. */
    readonly grid?: Grid;
    /** How many pages the sheet holds, when that is not `pages.length` (the plan's pages). */
    readonly count?: number;
}
/** The grid and the picture ratio that keep the pages largest (see the top of this file for the measure). */
export declare const planSheet: (pages: readonly PageSize[], options?: PlanOptions) => SheetPlan;
/** `3 columns and 1 row`, the way the composition prompt says it. */
export declare const describeGrid: ({ columns, rows }: Grid) => string;
