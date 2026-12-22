/**
 * Checks of a window's moves (types.ts WindowMove): each ends after it starts, they run one after another inside the
 * item's time on screen, a segment they count from exists, and every box a move ends in shows something: on the
 * canvas, and not collapsed to nothing. A box under way lies between two boxes at rest, so those are all there is to
 * hold.
 */
import type { ImageTrack, Problem, VideoTrack } from '../types';
import type { SpanFrames } from '../timeline/spans';
import { type CheckContext } from './check-common';
/** A window narrower or lower than this share of the canvas shows nothing one can make out. */
export declare const MIN_WINDOW = 0.02;
/** Problems of the moves of a picture or video item at tracks[i] (at); frames: its span, when it has a valid one. */
export declare const checkMoves: (ctx: CheckContext, t: ImageTrack | VideoTrack, at: string, frames: SpanFrames | undefined) => Problem[];
