/**
 * askFill: a model writes a fill for a template, the program checks it with the template's own rules, and what is
 * wrong goes back to the model as a list of places and fixes. Whatever the model answers, a fill leaves here only
 * when checkFill has no error for it.
 */
import type { Runtime } from '../../runtime';
import type { RetargetPlan } from '../retarget/index';
import type { TemplatePackage } from '../template/types';
import type { Problem } from '../types';
import type { MaterialRequest } from '../generate/index';
import { type GenerateOptions } from './generated';
import type { PlanMaterial } from './materials';
import type { Model, ModelUsage } from './model';
export declare const DEFAULT_ATTEMPTS = 3;
/**
 * The JSON object of an answer. Models wrap it: in a code fence, after a sentence, after their reasoning in
 * <think> tags. The first object that parses is taken.
 */
export declare const extractJson: (answer: string) => {
    value?: unknown;
    problem?: Problem;
};
export interface PlanAttempt {
    answer: string;
    /** Everything checkFill said about this answer (errors and warnings). */
    problems: Problem[];
    ms: number;
    usage?: ModelUsage;
}
export interface PlanResult {
    /** The fill that passed, or undefined when no attempt did. */
    fill?: RetargetPlan;
    attempts: PlanAttempt[];
    /** The first answer passed. */
    first: boolean;
    model: string;
    /** With "generate" shots: the clips to make before the fill can be built (src/generate makeMaterials). */
    requests?: MaterialRequest[];
}
export interface AskOptions {
    pkg: TemplatePackage;
    /** TEMPLATE.md of the template. */
    card: string;
    brief: string;
    model: Model;
    materials?: PlanMaterial[];
    /** Where the materials are: with it, files are looked at (footage long enough for its shot). */
    assetsDir?: string;
    attempts?: number;
    language?: string;
    /** Allow shots filled by { "generate": "..." }, within these limits. */
    generate?: GenerateOptions;
    /** What each shot of the source showed, by position (a person's or a vision model's notes). */
    shotNotes?: string[];
    /**
     * The most characters each line may have, by position (lineBudgets of the voice that will speak them), and the
     * pace they were made from, for the message. A longer line is refused before anything is spoken.
     */
    budgets?: {
        max: number[];
        pace: number;
        tempo?: number;
    };
    /**
     * Pictures of the product as data URLs (pictureUrl), in the order a generated clip calls them @image1, @image2:
     * the model that writes the fill sees what it is writing about.
     */
    productPictures?: string[];
}
/**
 * The budget of every caption line for a voice that says `pace` characters a second; undefined without a pace or without
 * beats. With a tempo cap (--fit-tempo) a line may be sped up that much to fit its beat, so it holds that much more.
 */
export declare const paceBudgets: (pkg: TemplatePackage, pace: number | undefined, tempo?: number) => AskOptions["budgets"];
/** Lines the voice cannot say inside their beat. A hand-written fill is held to the same budgets (template check --pace). */
export declare const budgetProblems: (pkg: TemplatePackage, fill: RetargetPlan, b: AskOptions["budgets"]) => Problem[];
export declare const askFill: (rt: Runtime, o: AskOptions) => Promise<PlanResult>;
