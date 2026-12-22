import type { ReferenceFacts } from '../template/facts';
import type { DroppedShot } from '../template/types';
import type { Measure } from '../types';
export declare const comparisonScope: (reference: Measure, facts?: ReferenceFacts) => {
    measure: Measure;
    omitted?: DroppedShot[];
};
