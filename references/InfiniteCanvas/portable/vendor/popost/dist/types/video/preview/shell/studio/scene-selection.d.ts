import type { Store } from '../app';
import { type Selection } from '../model';
import type { EditActions } from '../edit/controller';
export interface SlotBox {
    selection: Extract<Selection, {
        kind: 'slot';
    }>;
    box: [number, number, number, number];
    value: string;
    image: boolean;
}
/** Read the same-origin scene DOM after applyFrame; hidden phases never become selectable. */
export declare const visibleSlots: (iframe: HTMLIFrameElement, store: Store, frame?: number) => SlotBox[];
/** Ignore dormant markup: shared scene files can contain phases that never run in this shot. */
export declare const sceneSlotFrames: (iframe: HTMLIFrameElement | null, store: Store, id: string) => Map<string, number> | undefined;
export declare const slotFrame: (iframe: HTMLIFrameElement | null, store: Store, selection: Extract<Selection, {
    kind: "slot";
}>) => number | undefined;
export declare const slotInspector: (store: Store, edit: EditActions) => HTMLElement;
