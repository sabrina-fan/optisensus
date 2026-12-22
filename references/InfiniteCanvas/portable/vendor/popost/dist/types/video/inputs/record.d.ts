import type { Runtime } from '../../runtime';
import { type MaterialRequest } from '../generate/index';
export declare const INPUTS_FILE = "production/inputs.json";
export declare const VOICE_PLAN_FILE = "production/voice-plan.json";
/** Where the input sheet, the summary and the voice samples go. */
export declare const INPUTS_DIR = "production/inputs";
/** One voice of the video: who speaks, in which voice, how fast, and the lines it will say. */
export interface PlannedVoice {
    speaker: string;
    voice: string;
    speed?: number;
    language?: string;
    lines: string[];
}
export interface VoicePlan {
    version: 1;
    voices: PlannedVoice[];
}
/** A text shown to the user in their language beside the text that is sent; sent: the hash of the text it renders. */
export interface DisplayText {
    sent: string;
    lang: string;
    text: string;
}
export interface InputsRecord {
    version: 1;
    /** What the last `inputs show` built: the items with their hashes, the sent texts' hashes, and where the list was read from. */
    shown?: {
        at: string;
        requests?: string;
        anchor?: string;
        lang?: string;
        items: Record<string, string>;
        texts: Record<string, string>;
        sheets: string[];
        summary: string;
        missing?: string[];
    };
    /** The user's answer (or who authorised going on unattended), with the items it was given for. */
    confirmed?: {
        by: 'user' | 'unattended';
        quote: string;
        at: string;
        items: Record<string, string>;
    };
    display?: Record<string, DisplayText>;
}
export declare const readInputs: (rt: Runtime, dir: string) => Promise<InputsRecord>;
export declare const writeInputs: (rt: Runtime, dir: string, record: InputsRecord) => Promise<void>;
export declare const readVoicePlan: (rt: Runtime, dir: string) => Promise<VoicePlan | undefined>;
export declare const voiceKey: (speaker: string) => string;
export declare const voiceHash: (v: PlannedVoice) => string;
export interface CurrentInputs {
    /** Every item of the project as it stands, by key, with its hash. */
    items: Record<string, string>;
    /** The keys of the requested files that do not exist yet: what a paid run would make. */
    toMake: string[];
}
/**
 * The inputs of a project as they stand: its products, cast and voices, the anchor picture when one is given, and
 * every request of the list (when one is given) with all it depends on.
 */
export declare const currentInputs: (rt: Runtime, dir: string, o?: {
    requests?: readonly MaterialRequest[];
    anchor?: string;
}) => Promise<CurrentInputs>;
/** The keys among `needed` whose item was not confirmed as it stands. */
export declare const pendingOf: (record: InputsRecord, current: CurrentInputs, needed: readonly string[]) => string[];
/** The `confirm` block of exit code 3: what to show the user and how to record their answer. */
export declare const confirmBlock: (rt: Runtime, dir: string, record: InputsRecord, pending: readonly string[], project: string) => {
    confirm: Record<string, unknown>;
    next: string;
};
/** Whether a project has anything that makes the paid voice commands wait for the user: inputs that were shown, a voice plan, or a product sheet. */
export declare const gatesVoice: (rt: Runtime, dir: string) => Promise<boolean>;
/**
 * What stands between a paid voice command and its work: undefined when the voice (and the lines, when given) are in
 * the voice plan the user confirmed, else the pending keys and why. A project that never showed inputs, has no voice
 * plan and no product sheet is not held (a video that is only narrated).
 */
export declare const voicePending: (rt: Runtime, dir: string, o: {
    voice?: string;
    speaker?: string;
    lines?: readonly string[];
}) => Promise<{
    pending: string[];
    why: string;
} | undefined>;
/** A paid command stopped before its work: the user has not confirmed these inputs. Printed as { ok: false, confirm, next } with exit code 3. */
export declare class InputsPending extends Error {
    readonly block: {
        confirm: Record<string, unknown>;
        next: string;
    };
    name: string;
    constructor(block: {
        confirm: Record<string, unknown>;
        next: string;
    });
}
/** Stops a paid voice command (paying: it was run with --confirm) whose voice or lines the user has not confirmed. */
export declare const holdVoice: (rt: Runtime, dir: string, project: string, paying: boolean, o: {
    voice?: string;
    speaker?: string;
    lines?: readonly string[];
}) => Promise<void>;
