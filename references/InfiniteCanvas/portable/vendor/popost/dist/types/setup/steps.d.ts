/**
 * The steps of `popost setup` that prepare a project: init, settings, pages, references, fonts, plan and image jobs. Each
 * one calls what the matching command calls, and each can run again: it leaves alone what is already as the spec says.
 * The quote step is in `quote.ts`.
 */
import { Project } from '../core/project';
import { type FontLinkReport } from '../fonts/project-fonts';
import { type SetupContext } from './context';
export interface StepResult {
    readonly status: 'done' | 'skipped';
    readonly detail: string;
    /** What was decided for the caller on the way (picture ratios, references), one line each. */
    readonly notes?: readonly string[];
    /** What the caller should reconsider but was not stopped for; `popost setup` lists them together. */
    readonly warnings?: readonly string[];
    /** The pages whose font links this step wrote (or could not), so the caller never has to guess. */
    readonly fontLinks?: FontLinkReport;
}
/** A step that stopped for a reason the caller can fix; `code` is the exit code (2 input, 1 refused). */
export declare class StepFailure extends Error {
    readonly code: number;
    constructor(message: string, code?: number);
}
export declare const skipped: (detail: string) => StepResult;
/** The project, which exists from the init step on. */
export declare const projectOf: (ctx: SetupContext) => Project;
export declare const initStep: (ctx: SetupContext) => Promise<StepResult>;
export declare const settingsStep: (ctx: SetupContext) => Promise<StepResult>;
export declare const pagesStep: (ctx: SetupContext) => Promise<StepResult>;
export declare const referencesStep: (ctx: SetupContext) => Promise<StepResult>;
export declare const fontsStep: (ctx: SetupContext) => Promise<StepResult>;
export declare const planStep: (ctx: SetupContext) => Promise<StepResult>;
export declare const imagesStep: (ctx: SetupContext) => Promise<StepResult>;
