/**
 * The floor: a reference video is measured, the draft is built from the measurement with no model, the draft is
 * rendered, the render is measured the same way, and the two measurements are compared. The score says how far
 * measurement alone gets; any model step has to beat it.
 */
import type { Runtime } from '../../runtime';
import { type DraftNote } from '../draft/build';
import type { Measure, Score } from '../types';
export interface FloorOptions {
    video: string;
    workDir: string;
    scale?: number;
    footage?: 'still' | 'video';
}
export interface FloorResult {
    reference: Measure;
    replica: Measure;
    score: Score;
    notes: DraftNote[];
    seconds: {
        measure: number;
        draft: number;
        render: number;
        measureReplica: number;
    };
}
export declare const runFloor: (rt: Runtime, o: FloorOptions) => Promise<FloorResult>;
