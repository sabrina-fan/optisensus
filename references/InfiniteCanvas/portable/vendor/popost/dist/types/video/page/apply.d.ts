/**
 * applyFrame: sets the inline style of every segment layer, the overlay and every item from the frame number alone.
 * Each call writes every dynamic property (cssText is replaced whole), so no state of an earlier call survives. A video
 * layer's picture is the file of the source frame that frame n shows (timeline/footage.ts); a hidden one has none.
 */
import type { Resolved } from '../types';
import type { StageNodes } from './dom';
/** Puts the whole picture in the state of frame n. Returns the video pictures it shows, for settle(). */
export declare const applyFrame: (nodes: StageNodes, r: Resolved, frame: number, pictures?: boolean, scenes?: boolean) => HTMLImageElement[];
