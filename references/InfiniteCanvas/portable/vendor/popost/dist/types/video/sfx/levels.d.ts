/**
 * What the sound check holds effects to (role "sfx"), against the speech they lie under or beside: an effect never
 * covers a spoken line (heard, after the mix's own duck, close to the speech's level or above it: an error; less than
 * CLEAR_DB under it: a warning; one that keeps its level over a line with "lead" when its level is not known: a warning
 * unless it is an impact); away from speech no effect jumps out above the voice; and more than about one effect a
 * second over ten seconds is heard as clutter (a warning). Levels: a sound of the catalogue by its loudness there, any
 * other by its loudest 0.4 s measured here; the voice-over by its integrated loudness. The rules are pure
 * (effectLevelProblems); effectLevels gathers what they need from the project and its files.
 */
import type { Runtime } from '../../runtime';
import type { Problem, Project, Resolved } from '../types';
/** Over a spoken line an effect is heard at least this far under the speech, or it competes with the words. */
export declare const CLEAR_DB = 10;
/** Closer than this to the speech's level (or above it), an effect covers the words. */
export declare const COVER_DB = 3;
/** Away from speech, an effect this far above the voice's level jumps out of the video. */
export declare const ABOVE_VOICE_DB = 3;
/** More than BUSY_COUNT effects starting within BUSY_SECONDS is heard as clutter. */
export declare const BUSY_SECONDS = 10;
export declare const BUSY_COUNT = 10;
/** An effect as the mix plays it: its frames, its level at its gain (dB, before the duck), whether it leads its moment. */
export interface HeardEffect {
    id: string;
    start: number;
    end: number;
    level?: number;
    gain: number;
    lead: boolean;
    cue?: string;
}
/** Spans of speech in frames, with the speech's level when it is known (the voice-over's; a clip's person is not measured). */
export interface HeardSpeech {
    spans: readonly (readonly [number, number])[];
    level?: number;
}
/** The rules on effects already gathered (pure). voiceLevel: the voice-over's level, for effects away from speech. */
export declare const effectLevelProblems: (effects: readonly HeardEffect[], speech: readonly HeardSpeech[], fps: number, voiceLevel?: number) => Problem[];
/** The sound check of a project's effects (role "sfx"); nothing without effects. dir: the project directory, absolute. */
export declare const effectLevels: (rt: Runtime, dir: string, project: Project, r: Resolved) => Promise<Problem[]>;
