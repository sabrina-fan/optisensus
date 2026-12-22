/**
 * The change curve: how much of the picture changes between frames sampled every 'step' frames (share of pixels
 * whose colour moves by more than 12 levels in some channel), about ten values per second.
 */
import type { Measure } from '../types';
export declare const rhythmStep: (fps: number) => number;
export declare const measureRhythm: (rgb: readonly Uint8Array[], fps: number) => Measure["rhythm"];
