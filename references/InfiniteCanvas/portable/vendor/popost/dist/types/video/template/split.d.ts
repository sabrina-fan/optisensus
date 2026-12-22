/**
 * A shot longer than a material can be is cut into parts of equal length, with hard cuts between them. A template
 * whose shots are filled by generated clips needs this: a generator makes clips of a few seconds, and one of them
 * cannot cover a shot of thirteen. The cuts are ours, not the reference's: they are written with confidence 0.
 */
import type { Measure } from '../types';
export declare const splitLongShots: (m: Measure, maxSeconds: number) => {
    measure: Measure;
    added: number;
};
