import type { Runtime } from '../../runtime';
import { SOUND_MODES, type Problem, type SoundMode } from '../types';
export { SOUND_MODES, type SoundMode };
/**
 * Why a clip may carry music of its own (R4): each a stated exception, recorded in the project with the reading or
 * the user's words it rests on, and shown to the user with the plan.
 */
export declare const CLIP_MUSIC_BASES: readonly ["single-clip", "per-segment", "in-scene", "sung", "brand-sting", "own-footage", "user-wish", "model-native"];
export type ClipMusicBasis = (typeof CLIP_MUSIC_BASES)[number];
export declare const BASIS_MEANS: Readonly<Record<ClipMusicBasis, string>>;
export declare const isSoundMode: (v: unknown) => v is SoundMode;
export declare const isClipMusicBasis: (v: unknown) => v is ClipMusicBasis;
/** What the reading of the reference says about the clips of a re-make: whether a narrator speaks over them, and whether the places are heard. */
export interface ModeContext {
    narrated?: boolean;
    ambience?: 'yes' | 'no' | 'unknown';
}
/** The context of a template: narrated when its confirmed speech kinds include narration; the ambience its sound reading heard. */
export declare const modeContextOf: (t: {
    speech?: {
        kinds: readonly string[];
    };
    sound?: {
        ambience: "yes" | "no" | "unknown";
    };
}) => ModeContext;
/**
 * The mode of a request: an explicit legacy mode wins. Generated materials omit narration context so
 * an AI clip never loses its soundtrack merely because the reference contains narration.
 */
export declare const inferMode: (r: {
    sound?: unknown;
    speech?: unknown;
}, _ctx?: ModeContext) => SoundMode;
/** The video model owns its soundtrack unless an explicit external audio route is selected. */
export declare const soundTail: (mode: SoundMode, o?: {
    music?: ClipMusicBasis;
    externalMusic?: boolean;
}) => string;
/** An exception recorded in the project's music plan (music/provenance.ts): its basis and the clip it is for ("all": every clip). */
export interface RecordedException {
    basis: ClipMusicBasis;
    clip: string;
}
/** The basis under which a clip may carry music: the one its request names, else the one the plan records for it or for all. */
export declare const musicBasisOf: (r: {
    clipMusic?: unknown;
    file?: unknown;
}, recorded: readonly RecordedException[]) => ClipMusicBasis | undefined;
/** What is wrong with the sound fields of one request ("sound", "clipMusic"), before anything is paid. recorded: the exceptions of the project's music plan. */
export declare const modeProblems: (r: {
    sound?: unknown;
    clipMusic?: unknown;
    speech?: unknown;
    file?: unknown;
}, at: string, recorded: readonly RecordedException[], isVideo: boolean) => Problem[];
/** What is kept beside a clip about its sound. stripped: its sound track was taken out here (a model that always makes one). */
export interface ModeReceipt {
    version: 1;
    sound: SoundMode;
    clipMusic?: ClipMusicBasis;
    stripped?: true;
}
export declare const writeModeReceipt: (rt: Runtime, clip: string, r: Omit<ModeReceipt, "version">) => Promise<void>;
export declare const readModeReceipt: (rt: Runtime, clip: string) => Promise<ModeReceipt | undefined>;
