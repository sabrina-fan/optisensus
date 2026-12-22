import type { PreviewState } from '../../protocol';
import { type Obj, type Target } from './source';
/** Assign explicit stacking ranks so moving a layer also works for sources that already use z values. */
export declare const reorderLayer: (state: PreviewState, target: Target, delta: number) => Obj | undefined;
