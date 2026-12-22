/**
 * Checks of keyframed camera moves: lengths, order, scales of at least 1, inside the segment, and edges that a shift
 * would show.
 */
import type { CameraSpec, Problem } from '../types';
import { type CheckContext } from './check-common';
/** Problems of a base's camera at the JSON path at (the base's path + ".camera"); k: the segment's index. */
export declare const checkCamera: (ctx: CheckContext, camera: CameraSpec | undefined, k: number, at: string) => Problem[];
