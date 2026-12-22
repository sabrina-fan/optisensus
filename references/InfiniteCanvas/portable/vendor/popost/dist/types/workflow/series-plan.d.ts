import type { Project } from '../core/project';
import { type SheetPlan } from './composition-grid';
export declare const SCHEMA = "popost-series.v1";
export declare const PLAN_FILE = "series-plan.json";
export type Plan = Record<string, unknown>;
/**
 * Everything wrong with a plan, in the order the agent should fix it; `pageIds` binds it to the project's pages, and
 * `orderHint` is added to the message when the plan's pages do not match them.
 */
export declare const validate: (plan: unknown, pageIds?: readonly string[], orderHint?: string) => string[];
export declare const load: (project: Project) => Promise<Plan | null>;
/** Hash of the plan's content: reviews of the sequence are bound to it. Same bytes as Python's sorted `json.dumps`. */
export declare const digest: (plan: unknown) => string;
/** Validates, writes `series-plan.json`, records it in the manifest and drops the now outdated series review. */
export declare const save: (project: Project, plan: unknown) => Promise<string>;
/** One call, one image containing ALL page panels; no hidden per-page jobs. `sheet` is the grid and proportion from `planSheet`. */
export declare const compositionPrompt: (plan: unknown, sheet: SheetPlan) => string;
