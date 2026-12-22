import type { Store } from '../app';
import type { Resolved, ResolvedAudio } from '../../../types';
import { type BufferState, type Piece } from './audio-buffers';
/** The files of the sounds starting within this long after the playhead are fetched and decoded ahead. */
export declare const AHEAD_SECONDS = 20;
/** The frames wait at most this long for the sound under the playhead. */
export declare const HOLD_MS = 10000;
/**
 * A sound is read and decoded in pieces of this many seconds of its file. Short, so that little has to arrive before the
 * frames go on after a jump: 3 s of a WAV file at 48 kHz in stereo is 0.6 MB.
 */
export declare const WINDOW_SECONDS = 3;
/** Whether a sound is played decoded at this preview speed: only at its own speed, and only a file that could be decoded. */
export declare const decodedFits: (a: ResolvedAudio, previewSpeed: number, state: BufferState | undefined) => boolean;
/**
 * The piece of a sound that holds this place of its file (its first piece without one): the seconds the timeline uses
 * of the file, cut every WINDOW_SECONDS from where they begin. A file that is not read in parts is one piece.
 */
export declare const pieceFor: (a: ResolvedAudio, r: Resolved, place?: number) => Piece;
/** The sounds that are fetched ahead at this frame, the farthest first: decoded ones that start within AHEAD_SECONDS. */
export declare const aheadOf: (audio: readonly ResolvedAudio[], frame: number, fps: number, previewSpeed: number, stateOf: (a: ResolvedAudio) => BufferState | undefined) => ResolvedAudio[];
export interface ProjectAudio {
    /**
     * Undefined when the sound under the playhead is ready, else a promise that settles when it is (or after HOLD_MS).
     * pressed: play was pressed, so sound may start from here on, and what was given up on is waited for again.
     */
    ready(pressed: boolean): Promise<void> | undefined;
    /** Whether a sound under the playhead has not arrived: the frames should wait. */
    behind(): boolean;
}
export declare const mountProjectAudio: (store: Store) => ProjectAudio;
