/**
 * What a perfect measurement of a project's render would say, worked out from the resolved timeline alone.
 * Used as the reference side of the synthetic round trip.
 */
import type { Boundary, Measure, Resolved } from '../types';
export declare const truthBoundaries: (resolved: Resolved) => Boundary[];
/** The shots, boundaries and motion events a render of this timeline contains. Rhythm and signature are left empty. */
export declare const truthMeasure: (resolved: Resolved) => Measure;
