/** What every `setup` step and check shares: the spec, where it lives, and the project once it exists. */
import type { Project } from '../core/project';
import type { Runtime } from '../runtime';
import type { ImageEntry, Spec } from './spec';
/** What the quote step found, for the final summary. */
export interface QuoteRow {
    readonly id: string;
    readonly quoteId: string;
    readonly credits: string | null;
    readonly billingUnit: string | null;
    readonly model: unknown;
    readonly aspect: unknown;
    readonly expiresAt: unknown;
}
export interface SetupOutcome {
    quotes: QuoteRow[];
    totalCredits: string | null;
    totalAmount: string | null;
    billingUnit: string | null;
    balance: number | null;
    /** Jobs on the host channel: the host's own image tool generates them, there is nothing to quote. */
    hostJobs: string[];
}
export interface SetupContext {
    readonly rt: Runtime;
    readonly spec: Spec;
    /** `--dir` as typed. */
    readonly dir: string;
    /** Absolute directory of the spec file: the base of every relative path in it. */
    readonly specDir: string;
    readonly config?: string;
    readonly acceptUnknownCost: boolean;
    /** The project: loaded when it exists, set by the init step when it does not. */
    project: Project | null;
    readonly outcome: SetupOutcome;
}
/** A path from the spec, as an absolute path. */
export declare const fromSpec: (ctx: Pick<SetupContext, "rt" | "specDir">, path: string) => string;
export declare const projectRoot: (ctx: Pick<SetupContext, "rt" | "dir">) => string;
/** The picture a `ref` entry names when it is a path: next to the spec, else inside the project; `null` when it is nowhere. */
export declare const locateRef: (ctx: Pick<SetupContext, "rt" | "dir" | "specDir">, path: string) => Promise<string | null>;
export declare const jobIdOf: (entry: ImageEntry) => string;
/** The page ids the spec asks for; a page count means p1…pN. */
export declare const wantedPages: (spec: Spec) => readonly string[];
export interface PagePlan {
    /** The pages the project has now (a project that is not created yet will start with p1). */
    readonly existing: readonly string[];
    readonly add: readonly string[];
    /** The page ids once the pages step is done. */
    readonly final: readonly string[];
}
export declare const pagePlan: (ctx: Pick<SetupContext, "spec" | "project">) => PagePlan;
/** Size of the pages the setup adds: the spec's, else the project's first page, else what `init` defaults to. */
export declare const pageSize: (ctx: Pick<SetupContext, "spec" | "project">) => {
    width: number;
    height: number;
};
