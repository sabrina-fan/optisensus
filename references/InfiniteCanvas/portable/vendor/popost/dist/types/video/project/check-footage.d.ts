/**
 * Checks of video footage: in / speed / audio only on a video material, and, with what the build step read from the
 * file (CheckContext.footage), "in" inside the source, the source running out before the use ends, and a gain set on
 * a file that has no sound.
 */
import type { FootageSpec, Problem } from '../types';
import { type CheckContext } from './check-common';
/** Frames start .. end-1 on which a use (a segment's base or a video item) plays, i = 0 at start. */
export interface PlaySpan {
    start: number;
    end: number;
}
/** A bed whose clip has no audio stream (made without sound) plays nothing: a warning, the mix treats it as silence. */
export declare const silentBedProblems: (ctx: CheckContext, id: string, at: string, track: string) => Problem[];
/** Footage slower than this plays visibly slowed down. */
export declare const SLOWED = 0.9;
/** A use slowed down: its motion is slower than the footage's own, which a shot that should move as its reference does not want. */
export declare const slowProblems: (spec: Pick<FootageSpec, "speed">, at: string, what: string) => Problem[];
/** in / speed / audio of one use of material id at the JSON path at. what names the use for messages. */
export declare const checkPlay: (ctx: CheckContext, spec: FootageSpec, id: string, at: string, what: string, span: PlaySpan | undefined) => Problem[];
/** One error per video material whose file the build step could not read as a video. */
export declare const checkFootageFiles: (ctx: CheckContext) => Problem[];
