/**
 * Checks of tracks: spans, boxes, entrance and exit lengths, text, look, material references; caption tracks in
 * check-caption.ts.
 */
import type { Problem } from '../types';
import { type CheckContext } from './check-common';
export { MIN_TEXT_SIZE } from './check-look';
export declare const checkTracks: (ctx: CheckContext) => Problem[];
