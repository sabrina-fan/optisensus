import type { Store } from '../app';
import type { EditActions } from './controller';
/** Inline editing writes the source, so the exported video and the inspector share the same text. */
export declare const mountInlineEdit: (frameBox: HTMLElement, iframe: HTMLIFrameElement, store: Store, edit: EditActions) => void;
