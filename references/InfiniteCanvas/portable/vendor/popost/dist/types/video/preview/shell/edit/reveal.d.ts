import type { PreviewState } from '../../protocol';
import type { Selection } from '../model';
/** Keep an already visible item in place; otherwise reveal it past its entrance. */
export declare const selectionFrame: (state: PreviewState | null, selection: Selection, frame: number) => number;
