import type { Store, Actions } from '../app';
import type { EditActions } from '../edit/controller';
import type { SceneSlot, StudioVersion, StudioComment } from '../../studio-data';
import type { RenderInfo } from '../../protocol';
export interface StudioMeta {
    hash: string;
    slots: SceneSlot[];
    versions: StudioVersion[];
    comments: StudioComment[];
    lastExport?: RenderInfo;
}
export type Panel = 'shots' | 'media' | 'script' | 'elements' | 'code' | 'checks' | 'versions';
export interface Sidebar {
    store: Store;
    actions: Actions;
    edit: EditActions;
    meta: StudioMeta;
    mediaView?: 'shots' | 'files';
    refresh(): void;
}
export declare const shotPanel: (ctx: Sidebar) => HTMLElement;
export declare const mediaPanel: (ctx: Sidebar) => HTMLElement;
export declare const scriptPanel: (ctx: Sidebar) => HTMLElement;
export declare const elementsPanel: (ctx: Sidebar) => HTMLElement;
export declare const checksPanel: (ctx: Sidebar) => HTMLElement;
export declare const versionsPanel: (ctx: Sidebar) => HTMLElement;
export declare const loadMetadata: () => Promise<StudioMeta>;
