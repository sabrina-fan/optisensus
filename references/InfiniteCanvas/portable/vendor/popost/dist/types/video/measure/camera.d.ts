/**
 * Camera movement inside a shot: the global similarity between frames a third of a second apart (align.ts), chained
 * from the shot's first clean frame to its last, then fitted with the conventions of CameraSpec: the scale grows as
 * 1 + zoom x seconds (a pull-out ends at scale 1), and the picture travels pan x canvas per second.
 */
import type { CameraMeasure } from '../types';
import { median } from './pixels';
/**
 * Gray frames of one shot's clean interior with the time of each, seconds from the first. With frames (the native
 * frame of each) and seconds (the whole shot's length), a keyframed move is looked for first (moves.ts).
 */
export interface CameraInput {
    width: number;
    height: number;
    gray: readonly Uint8Array[];
    times: readonly number[];
    frames?: readonly number[];
    seconds?: number;
}
export declare const measureCamera: (c: CameraInput) => CameraMeasure;
export { median };
