import type { Store, Actions } from '../app';
import type { EditActions } from '../edit/controller';
import { type Panel } from './sidebar';
/** Below this width the side panel is a drawer over the stage (the same number as the style's narrow layout). */
export declare const NARROW = "(max-width:820px)";
export declare const mountWorkspace: (root: HTMLElement, store: Store, actions: Actions, edit: EditActions) => {
    refresh: () => Promise<void>;
    choose: (panel: Panel) => void;
    content: HTMLElement;
    panel: () => Panel;
};
export declare const mountTimelineTools: (root: HTMLElement, store: Store, edit: EditActions) => void;
export declare const resizeHandle: (target: HTMLElement, axis: "left" | "right" | "timeline") => HTMLElement;
