import type { Problem } from '../types';
/** A run of at least this many numbered pictures is a clip's frames (a second of a 24 fps clip), not a sprite or a gallery. */
export declare const FRAME_RUN = 24;
/** One run: the folder (from the project directory), its first and last picture, and how many follow one another. */
export interface FrameRun {
    dir: string;
    first: string;
    last: string;
    count: number;
}
/** The longest runs of consecutively numbered pictures, per folder and name, of at least FRAME_RUN; the engine's own frames (.cache) left out. */
export declare const frameRuns: (files: readonly string[]) => FrameRun[];
/** The warning of one run, at the scene that names its folder (at, src), or at the scenes in general when none does. */
export declare const framePlayerProblem: (run: FrameRun, scene: {
    at: string;
    src: string;
} | undefined) => Problem;
