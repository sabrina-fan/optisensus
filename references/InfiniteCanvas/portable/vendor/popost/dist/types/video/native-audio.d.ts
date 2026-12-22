/** Audio ownership follows generated clips, not reference speech roles or project-wide narration requests. */
import type { Runtime } from '../runtime';
import type { RetargetPlan } from './retarget/index';
/** The generated clips of a project, in the order they were first asked for (made or still being made). */
export declare const generatedClipFiles: (rt: Runtime, dir: string) => Promise<string[]>;
/** Persist generation intent before submission, including pending jobs that have no material receipt yet. */
export declare const recordNativeClips: (rt: Runtime, dir: string, files: readonly string[]) => Promise<void>;
export declare const generatedClip: (rt: Runtime, dir: string, file: string) => Promise<boolean>;
/** Unique paths (as written in the fill) of all generated video clips used in a fill. */
export declare const nativeClipFiles: (rt: Runtime, dir: string, fill: RetargetPlan) => Promise<string[]>;
/** The generated parts of a fill. Non-generated shots retain their existing narration workflow. */
export declare const nativeShots: (rt: Runtime, dir: string, fill: RetargetPlan) => Promise<Set<number>>;
export interface NativeBeats {
    /** The beats a separate narration leaves alone: the generated clips say them, or generated pictures hold most of them. */
    native: number[];
    /** Those of them that fall on generated clips made without speech (or muted in the fill): their lines are shown and nobody says them. */
    silent: number[];
}
/**
 * The beats that belong to the generated clips, which a separate narration never reads. A clip whose receipt names the
 * beat of each of its lines owns exactly those beats: a line beside them in its shot (before a picture-in-picture
 * speaks, after it has finished) is left to the narration. Any other generated clip owns the beats that lie mostly in
 * its shots: a beat that only touches such a shot at a cut is not its line.
 */
export declare const nativeBeatFacts: (rt: Runtime, dir: string, fill: RetargetPlan, starts: readonly number[], frames: number, beats: readonly {
    start: number;
    end: number;
}[]) => Promise<NativeBeats>;
export declare const nativeBeats: (rt: Runtime, dir: string, fill: RetargetPlan, starts: readonly number[], frames: number, beats: readonly {
    start: number;
    end: number;
}[]) => Promise<number[]>;
/** An upload receipt binds the exception to actual bytes; a music plan or a text request is insufficient. */
export declare const uploadedSound: (rt: Runtime, file: string) => Promise<boolean>;
export declare const uploadedMusic: (rt: Runtime, dir: string) => Promise<boolean>;
/** Unscoped independent services are refused for a wholly generated project, including before clips return. */
export declare const nativeOnly: (rt: Runtime, dir: string) => Promise<boolean>;
/** Internal scope for already filtered non-AI narration lines; no CLI option bypasses ownership. */
export declare const withNonAiSpeech: <T>(rt: Runtime, run: () => Promise<T>) => Promise<T>;
export declare const assertSeparateAudio: (rt: Runtime, dir: string | undefined, service?: "speech" | "music") => Promise<void>;
