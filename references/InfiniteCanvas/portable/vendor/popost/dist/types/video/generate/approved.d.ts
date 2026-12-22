import type { Runtime } from '../../runtime';
export declare const APPROVED_FILE = "production/approved-clips.json";
/** Apply existing user authority to explicit keys; the clip guard does not infer a commission's scope. */
export declare const unplannedNext: (key?: string) => string;
/** A clip paid for under the agreement. */
export interface ApprovedClip {
    /** The request key: the idempotency key of its first attempt (a retry after a failure keeps it). */
    readonly key: string;
    /** Where it goes in the project. */
    readonly file?: string;
    /** What it shows: the start of its prompt. */
    readonly what: string;
    readonly seconds?: number;
    /** The agreed price. */
    readonly credits: number;
    /** plan: one of the agreed list; user: specific authorization applied with --approve-unplanned. */
    readonly by: 'plan' | 'user';
    readonly at: string;
}
/** A clip of the agreed list: its file, the hash of its request as written, and its key once it is made. */
export interface PlannedClip {
    readonly file: string;
    readonly request: string;
    readonly key?: string;
}
export interface ClipRecord {
    readonly plan: readonly PlannedClip[];
    readonly clips: readonly ApprovedClip[];
}
/** What a paid clip that was not agreed to says: the confirm.clip of exit code 3. */
export interface UnplannedClip {
    readonly key: string;
    readonly file?: string;
    readonly what: string;
    readonly seconds?: number;
    readonly aspect?: string;
}
/** Where the built-in generator looks for the agreement of a clip, and what the caller says about it. */
export interface ClipGate {
    /** The project directory; its production/approved-clips.json is the agreement. */
    readonly project: string;
    /** The clip's file in the project, as materials names it. */
    readonly file?: string;
    /** Set by materials: the hash of the request as written (requestHash), for a run under the agreed plan. */
    readonly planned?: string;
    /** Exact keys covered by user authorization and explicitly applied with --approve-unplanned. */
    readonly approve: readonly string[];
}
export declare const recordPath: (rt: Runtime, project: string) => string;
/** The record of a project, or undefined when it has none (no confirmed materials run yet: nothing is gated). */
export declare const readClipRecord: (rt: Runtime, project: string) => Promise<ClipRecord | undefined>;
/**
 * The hash of a request of the materials list as written (its note aside: it only describes the clip; its sitting aside,
 * as the anchor is: a sitting declared or changed later neither makes an agreed clip unplanned nor disowns one), with
 * the model and resolution of the environment: another prompt, length, aspect, reference, model or resolution is
 * another request. A request without those two fields hashes as it always did.
 */
export declare const requestHash: (rt: Runtime, request: {
    readonly note?: unknown;
    readonly sitting?: unknown;
    readonly ownTake?: unknown;
}) => string;
/** The first confirmed materials run of a project that asks for clips makes its list the plan; later runs leave it. */
export declare const startPlan: (rt: Runtime, project: string, planned: readonly PlannedClip[]) => Promise<void>;
/**
 * How a paid clip under `key` stands: 'agreed' (paid before: nothing new), 'plan' or 'user' (to be recorded once it is
 * paid), or 'unplanned'. undefined: the project has no agreement, so nothing is gated.
 */
export declare const clipStanding: (rt: Runtime, gate: ClipGate, key: string) => Promise<"agreed" | "plan" | "user" | "unplanned" | undefined>;
/** Adds a clip that was just paid for to the record, and gives its plan entry the key. */
export declare const recordClip: (rt: Runtime, gate: ClipGate, clip: Omit<ApprovedClip, "at">) => Promise<void>;
/** The start of a prompt, for the record and for the user. */
export declare const shortWhat: (prompt: string) => string;
/**
 * The project of a clip made outside materials: the nearest folder above `out` that has production/approved-clips.json.
 * A clip written into a project with an agreement is gated even when the generator is called on its own.
 */
export declare const projectOf: (rt: Runtime, out: string) => Promise<string | undefined>;
