/**
 * Hard cut candidates: frames that differ from the one before far more than the shot around them usually changes,
 * over most of the picture. Thresholds follow the local activity, so fast motion and flicker do not fire; an element
 * popping in changes too few cells of the grid to count.
 */
import type { Signals } from './signals';
export interface CutCandidate {
    /** First frame of the new picture. */
    frame: number;
    /** 0..1: how far the jump stands out. */
    strength: number;
    /** The picture comes back to what it was within three frames (a flash, a flicker, one beat of a glitch). */
    returns: boolean;
    /** A cut between two still pictures of one layout, found by how widely the change spreads (see stillJump). */
    still?: boolean;
}
export declare const findCuts: (s: Signals) => CutCandidate[];
