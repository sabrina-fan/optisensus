import type { Runtime } from '../../runtime';
import type { Problem } from '../types';
import { type UnplannedClip } from './approved';
import { type VisibleSpeech } from './speech';
import { type BeatTimes } from './dialogue';
import { type MeasuredPace, type SpeechRate } from './speech-budget';
import { type PromptPolicy } from '../prompt-lang';
import { type MaterialProvider } from './provenance';
import { type ClipMusicBasis, type ModeContext, type RecordedException, type SoundMode } from '../sound/modes';
import { type ClipMusicUse } from './clip-sound';
import { type ReferenceLimits } from '../product/requests';
import { type Failure } from './failure';
import { type FittedPicture } from './picture-fit';
import { type AnchorPicture, type AnchorSource } from './anchor';
import { type SittingDeclaration } from './sitting';
export type GenerateKind = 'video' | 'image';
export interface GenerateRequest {
    prompt: string;
    /** Video: whole seconds. */
    seconds?: number;
    /** "16:9", "9:16", "1:1", another W:H, or "adaptive"; which ones a model takes is the generator's business. */
    aspect?: string;
    /** Reference pictures, as paths the command can read. */
    images?: string[];
    /** Reference clips and sounds, as paths, for a clip; a generator that cannot use them refuses the request. */
    videos?: string[];
    audios?: string[];
    /**
     * The picture the clip starts from, and the one it ends on (a path; lastFrame only with firstFrame). A clip made from
     * frames takes no references: a generator refuses a request that has both, and one whose model takes no frames.
     */
    firstFrame?: string;
    lastFrame?: string;
    /**
     * false: the clip is used without its sound ("sound": "silent"). A generator makes it without a sound track where
     * its model can, at that model's price for it; materials takes the sound out of any clip that still has one.
     */
    audio?: false;
    /**
     * Only the price is wanted: a generator that asks before it charges answers with the price (ConfirmNeeded) and makes
     * nothing, whatever budget it has. Sent only to a generator that has just asked for another clip of the same list.
     */
    priceOnly?: true;
}
/** A price the user has not agreed to: what a generator answers instead of charging, with exit code 3. */
export interface PriceToConfirm {
    credits: number;
    model?: string;
    resolution?: string;
    seconds?: number;
    aspectRatio?: string;
    balance?: number | null;
    /** "unplanned": a paid clip that is not one of the clips the user agreed to; clip says which. */
    reason?: 'unplanned';
    clip?: UnplannedClip;
}
/** Nothing was made or charged: the user has to agree to the price first. */
export declare class ConfirmNeeded extends Error {
    readonly confirm: PriceToConfirm;
    name: string;
    constructor(confirm: PriceToConfirm, message: string);
}
/** The exit code of a generator that asks for the user's agreement to a price. */
export declare const CONFIRM_EXIT = 3;
/**
 * What a generator says of a request it sent and that is still being made: its task, how it stands, what this call
 * charged, and the pictures it fitted to the model before it sent them (picture-fit.ts).
 */
export interface Pending {
    task?: string;
    state?: string;
    chargedCredits?: number;
    fitted?: FittedPicture[];
}
/** The request was sent and is paid for; the file is still being made. The same call later picks it up without a new charge. */
export declare class StillMaking extends Error {
    readonly pending: Pending;
    name: string;
    constructor(pending: Pending, message: string);
}
/** The exit code of a generator that sent the request and returned before the file was made (POPOST_GEN_NO_WAIT=1). */
export declare const PENDING_EXIT = 4;
/**
 * What a generator says it made: what the file cost and, when it says so, what this call charged, the request key and
 * the pictures it fitted to the model before it sent them.
 */
export interface Made {
    credits?: number;
    chargedCredits?: number;
    key?: string;
    task?: string;
    fitted?: FittedPicture[];
}
export interface Generator {
    /** Makes one file at out, with `env` added to its environment. Resolves with what it cost, when the command says. */
    make(kind: GenerateKind, request: GenerateRequest, out: string, env?: Readonly<Record<string, string>>): Promise<Made>;
}
/** The generator behind POPOST_GEN_CMD, or undefined when it is not set. It runs its command through `rt`. */
export declare const commandGenerator: (rt: Runtime) => Generator | undefined;
/** One material to make: where it goes in the project, and what it should show. */
export interface MaterialRequest extends GenerateRequest {
    /** Visible role ids from cast.json; [] explicitly declares a shot without people. */
    cast?: string[];
    /**
     * The products of the project's product sheet this file shows (production/product.json; product/requests.ts); []
     * declares that it shows none. Every picture the user gave of them goes with the request as a reference picture,
     * and the sheet's product block into its prompt. A project with a sheet refuses a request without this.
     */
    products?: string[];
    speech?: VisibleSpeech;
    /**
     * The role of the clip's own sound in the video (sound/modes.ts; video-sound.md): "speech", "exhibit", "ambience"
     * or "silent". Left out: speech for a clip with lines, else ambience; narration never implies silence.
     */
    sound?: SoundMode;
    /** Why this clip carries music of its own: one of the exceptions the project's music plan records (music plan --clip-music). */
    clipMusic?: ClipMusicBasis;
    /** Path in the project, for example "assets/desk.mp4". Its extension says what it is. */
    file: string;
    /** What the material shows, for whoever chooses materials later. Default: the prompt. */
    note?: string;
    /** false: this clip shares nothing with the others, so it neither gives nor takes the anchor picture. */
    anchor?: boolean;
    /** The file of another clip (of this list, or of the project): this clip starts from its last frame, as its firstFrame. */
    continues?: string;
    /** A reviewed source frame to continue from; omitted means the last frame. */
    continueAt?: number;
    /**
     * The sitting this clip was filmed in, or why it shares none with the others (sitting.ts): its clips get the
     * sitting's picture with a sentence built from what they share. Kept out of the clip's signature and request hash,
     * as the anchor is: declaring it later neither disowns a clip already made nor makes an agreed clip unplanned.
     */
    sitting?: SittingDeclaration;
    /**
     * Why this speaking clip stays a call of its own where it could go on in the take of its neighbours (takes.ts): each
     * shot another outfit or place, say. Kept out of the clip's signature and request hash, as the sitting is.
     */
    ownTake?: string;
}
/** What a clip that was not sent waits for, and why: the anchor's frame, the clip it starts from, a voice, its sitting's first clip or frame. */
export interface ClipWait {
    file: string;
    why: 'anchor' | 'continues' | 'voice' | 'sitting-first' | 'sitting-frame';
    sitting?: string;
    at?: number;
}
/** motionAmount: how much a clip's picture moves (measure/amount.ts), to hold against the reference shot it is for. */
/**
 * pending: sent and paid for, still being made (submitOnly); task is its task on the platform. queued: not sent yet,
 * because what it starts from (waitsFor) is still being made; a later run sends it. failure: what the generator said of
 * a request that failed (its code, whether it may pass again, the model's reason, what was refunded). fitted: the
 * pictures the generator fitted to the model before it sent them (paths in the project where they are in it).
 */
export interface MadeMaterial {
    receipt?: string;
    file: string;
    kind: GenerateKind;
    made: boolean;
    credits?: number;
    chargedCredits?: number;
    seconds?: number;
    motionAmount?: number;
    error?: string;
    failure?: Failure;
    fitted?: FittedPicture[];
    anchor?: true;
    waiting?: true;
    waitsFor?: string;
    unanchored?: true;
    confirm?: PriceToConfirm;
    pending?: true;
    task?: string;
    queued?: true; /** Not sent: the first clip of its sitting came in during this command, to be looked at first (sitting.ts); look: the frame the clip would get. */
    held?: true;
    sitting?: string;
    look?: string; /** What a clip that waited waits for, and why. */
    awaits?: ClipWait[];
}
/**
 * toConfirm: the prices the user has to agree to before the files that wait for them are made. anchor: the picture the
 * clips got as a reference, and where it came from. A material with waiting was not made because the anchor clip is
 * not there yet: priced only (confirm) when the anchor clip's price waits for the user, not sent at all when it failed.
 */
export interface MaterialsReport {
    materials: MadeMaterial[];
    credits: number;
    chargedCredits: number;
    problems: Problem[];
    anchor?: {
        picture: string;
        from: AnchorSource;
    };
    toConfirm?: {
        credits: number;
        materials: number;
    };
    notes?: string[]; /** The clips of the list that carry music under a recorded exception (R4), for the user with the price. */
    clipMusic?: ClipMusicUse[];
}
/**
 * What the requests are held to beyond their own shape. times: the template's shots and beats, which give lines that
 * name a beat their times (dialogue.ts); with them, every beat the reference said on camera must be said by one clip
 * of the list, or by a clip the project already has (covered).
 */
export interface RequestPolicy {
    frames?: boolean;
    selectedIdentity?: boolean;
    times?: BeatTimes;
    covered?: ReadonlySet<number>; /** The exceptions the project records for music inside clips. */
    clipMusic?: readonly RecordedException[];
}
export declare const NOTES = "materials.json";
/** The name of a requested file among the inputs the user confirms (inputs/record.ts): "clip:assets/a.mp4", "picture:assets/a.png". */
export declare const inputKey: (file: string) => string;
/** A clip this short is near the shortest a model makes. */
export declare const SHORT_CLIP = 5;
/** From this many short clips on, a list is asked whether they could be one call. */
export declare const MANY_SHORT = 3;
/**
 * Advice on how a list is cut into calls: several short clips that could be made in one call. Each call has a sound
 * of its own, so shots made one by one do not sound like one film. Clips that need a call of their own are left out:
 * one with frames, with reference clips or sounds, or that says "anchor": false (another world than the rest).
 */
export declare const groupingAdvice: (requests: unknown) => Problem[];
/** What is wrong with a list of requests, before anything is paid for. */
export declare const checkRequests: (rt: Runtime, requests: unknown, dir: string, policy?: RequestPolicy) => Promise<Problem[]>;
/**
 * What a list is told about its lengths without being refused: a speaking clip that is made already and was ordered
 * longer than its lines need, and what the reference budget only warns of. Shown by materials beside its problems.
 */
export declare const lengthAdvice: (rt: Runtime, requests: unknown, dir: string, times?: BeatTimes) => Promise<Problem[]>;
/** What the lines of one speaking clip of a list need against what it is ordered for (speech-budget.ts), for whoever reads a check. */
export interface ClipBudget {
    file: string;
    seconds?: number;
    needs: number;
    most: number;
    charactersPerSecond: number;
    from: SpeechRate['from'];
    over?: true;
}
/** The speaking clips of a list with the seconds their lines need: shown by materials --check, so that "seconds" is written from it. */
export declare const speechBudgets: (rt: Runtime, requests: unknown, dir: string, times?: BeatTimes, measured?: readonly MeasuredPace[]) => Promise<ClipBudget[]>;
/** The beats the clips a project already has say: the lines of their speech receipts (<clip>.speech.json) that name a beat. */
export declare const beatsSaid: (rt: Runtime, dir: string, files: readonly string[]) => Promise<Map<number, string[]>>;
export { ANCHOR_FILE, anchorIndex, anchorSentence, type AnchorPicture, type AnchorSource } from './anchor';
/** Where the last frame of a clip is kept, beside it: "assets/walk.mp4" -> "assets/walk.last.png". */
export declare const lastFrameFile: (clip: string) => string;
/**
 * Makes every requested material that does not exist yet, one after another, and records what each shows. A request
 * that fails is reported and the others go on: what was made stays made.
 *
 * The anchor keeps what the clips share the same (text alone does not: "the same young woman" gave a different woman
 * in every clip). Every clip that does not say "anchor": false gets one picture as a reference, with a sentence that
 * points at it (anchorSentence). The picture is o.picture when the caller gives one. Otherwise one of the requested
 * clips is made first (anchorIndex) and a frame of it is saved beside the clips (ANCHOR_FILE): no clip is made that
 * was not asked for. That is the default for two or more such clips (o.anchor undefined), off with o.anchor false,
 * and on for a single clip too with o.anchor true (a later run then finds the picture).
 *
 * A clip that continues another starts from that clip's last frame (lastFrameOf), so it is made after it. A clip
 * with frames takes no anchor: a model starts from a frame or follows references, never both.
 *
 * While a clip another one needs is not there (the anchor clip, the clip it continues), the one that needs it is
 * not made: without it, it would be paid for and not match. When the needed clip failed it is not sent at all; when
 * the needed clip's price waits for the user it is sent for its price only (GenerateRequest.priceOnly, without the
 * frames or the anchor, which do not change a price), so that the user is shown the total of the whole list at once.
 *
 * Every file is sent with its project (POPOST_GEN_PROJECT: its charges join the project's task) and every clip with its
 * file and request hash (POPOST_GEN_FILE, _REQUEST), so that the built-in generator holds it to the clips the user agreed
 * to (approved.ts). o.plan (materials --confirm): the clips of
 * this list become the agreed clips when the project has none yet.
 */
export declare const makeMaterials: (rt: Runtime, o: MaterialsRun) => Promise<MaterialsReport>;
type MaterialsRun = Parameters<typeof makeMaterialsIn>[1] & {
    lang?: string; /** How the model in use takes prompts (prompt-lang.ts); default "user". */
    policy?: PromptPolicy;
};
declare const makeMaterialsIn: (rt: Runtime, o: {
    requests: MaterialRequest[];
    dir: string;
    generator: Generator;
    anchor?: boolean;
    picture?: AnchorPicture;
    plan?: boolean; /** The product rules' view of the run: the model's reference limits, and whether files are paid for now (product/requests.ts). */
    product?: {
        limits?: ReferenceLimits;
        unread?: string;
        paying?: boolean;
    };
    times?: BeatTimes;
    music?: boolean;
    modes?: ModeContext;
    frames?: boolean;
    provider?: MaterialProvider;
    submitOnly?: boolean;
    onStep?: (file: string, done: number, total: number) => void; /** The first clips of sittings that came in during this command (one set across its runs): the rest of their sittings wait for the next command. */
    fresh?: Set<string>;
}) => Promise<MaterialsReport>;
