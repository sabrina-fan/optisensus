import type { PreviewState } from '../../protocol';
import { type EditOp } from './source';
/** Measure with the loaded project font, then persist the fitted size in the same undo step as the text. */
export declare const fitTextEdit: (state: PreviewState | null, op: EditOp) => EditOp;
