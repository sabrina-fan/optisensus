/**
 * The pictures describe wrote of a reference (describe/frames.ts), made again of another video at the matching moments:
 * a render put beside its reference sheet by sheet, the same names in another directory. The other video is placed by
 * share of length (its frame n of N against the reference's frame m of M), as look --against places its frames, so a
 * render of the same length is read at the same frames, and one that is longer or shorter at the same share of it. Its
 * frames are drawn as wide as the reference's, each with its own time.
 */
import type { Runtime } from '../../runtime';
import type { Measure } from '../types';
import { type SheetResult } from './sheets';
export interface LikeResult {
    sheets: SheetResult[];
    /** Frames of the other video per frame of the reference. */
    scale: number;
    notes: string[];
}
/** Writes opening.jpg, shots/NN-frames.jpg and transitions/NN.jpg of video into outDir, at the moments of the reference's. */
export declare const sheetsLike: (rt: Runtime, video: string, reference: Measure, outDir: string) => Promise<LikeResult>;
