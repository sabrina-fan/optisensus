import type { Actions, Store } from './app';
/** The parts edit mode draws on: the box of the render's picture and the page in it. */
export interface StageParts {
    frameBox: HTMLElement;
    iframe: HTMLIFrameElement;
}
export declare const mountStage: (root: HTMLElement, store: Store, actions: Actions) => StageParts;
