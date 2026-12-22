/**
 * The prompt of the plan step: the template's card (TEMPLATE.md, one screen), the materials, the brief, and the shape
 * of the answer. A weak model does this well because nothing in the answer is a time: it writes two lists that line
 * up with the template by position, and the program does the rest.
 */
import type { Slots } from '../template/types';
import type { Problem } from '../types';
import { type PlanMaterial } from './materials';
import type { ChatMessage } from './model';
export declare const SYSTEM: string;
export interface PromptInput {
    /** TEMPLATE.md. */
    card: string;
    slots: Slots;
    /** What the new video is about, in the user's words. */
    brief: string;
    materials: PlanMaterial[];
    /** The language of the captions, as a word a model understands ("Chinese", "English"). Default: the brief's language. */
    language?: string;
    /** Shots may be filled by { "generate": "..." }; product: reference pictures of the product go with every clip. */
    generate?: {
        product: boolean;
    };
    /** What each shot of the source showed, by position. */
    shotNotes?: string[];
    /** The most characters each line may have, by position: what the voice says in that beat. */
    budgets?: number[];
    /**
     * The voice (and its speed) the writer of the fill puts into it: given when the agent writes the fill itself (plan
     * --dry --voice), since template fill --speak reads the voice from the fill. A model's fill gets them by program.
     */
    voice?: {
        name: string;
        speed?: number;
    };
}
/** The rules of a fill as the model is told them, one per line: the system message, then the shape of the answer. */
export declare const planRules: (o: PromptInput) => string[];
export declare const planMessages: (o: PromptInput) => ChatMessage[];
/** What the model is told when its answer has problems: each with its place and one way to fix it. */
export declare const repairMessage: (problems: Problem[]) => string;
