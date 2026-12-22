/**
 * Transport: first / -10 / -1 / play / +1 / +10 / last, a frame slider, frame number and time, speed (0.25x to 2x), a box to jump
 * to a frame, and the keyboard (Space, Left / Right, Shift+Left / Shift+Right, Home / End).
 */
import { type Actions, type Store } from './app';
export declare const mountTransport: (root: HTMLElement, store: Store, actions: Actions) => void;
