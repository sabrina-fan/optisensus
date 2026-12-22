import type { Actions, Store } from './app';
import type { EditActions } from './edit/controller';
export declare const mountPanel: (root: HTMLElement, store: Store, actions: Actions, edit?: EditActions) => void;
