import type { PreviewState } from '../../protocol';
import type { Selection } from '../model';
import { type Obj } from './source';
export interface SplitResult {
    source: Obj;
    select: Selection;
}
export declare const splitSource: (state: PreviewState, selection: Selection | null, frame: number) => SplitResult | undefined;
