/**
 * Edit mode's buttons (in the header), its status line (at the top of the side panel) and its keys: Ctrl+Z undo,
 * Shift+Ctrl+Z (or Ctrl+Y) redo, Delete removes the selection, Escape clears it, arrows nudge a selected item by one
 * pixel of the canvas (Shift: ten). Keys typed into a field belong to the field.
 */
import type { Store, View } from '../app';
import type { EditActions } from './controller';
export declare const mountToolbar: (root: HTMLElement, store: Store, edit: EditActions) => void;
/** The status line's text: what the last step did, or why it was not saved. */
export declare const statusText: (v: View) => string;
/** The status line at the top of the panel: the last step, and the render. */
export declare const mountStatus: (panel: HTMLElement, store: Store, edit: EditActions) => void;
/** Edit keys, before the transport's (capture phase): a handled key is not seen by the transport. */
export declare const editKeys: (store: Store, edit: EditActions, nudge: (dx: number, dy: number) => boolean) => void;
