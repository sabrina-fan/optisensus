import type { Runtime } from '../../runtime';
import type { PreviewState } from './protocol';
export interface SceneSlot {
    segment: string;
    name: string;
    kind: 'text' | 'image';
    value: string;
}
export interface StudioVersion {
    id: string;
    name: string;
    created: number;
    hash: string;
}
export interface StudioComment {
    id: string;
    frame: number;
    text: string;
    resolved: boolean;
    created: number;
}
export declare const sourceHash: (v: unknown) => string;
export declare const sceneSlots: (rt: Runtime, dir: string, source: unknown) => Promise<SceneSlot[]>;
export declare const studioMetadata: (rt: Runtime, dir: string, state: PreviewState) => Promise<{
    hash: string;
    slots: SceneSlot[];
    versions: StudioVersion[];
    comments: StudioComment[];
}>;
export declare const saveVersion: (rt: Runtime, dir: string, source: unknown, name: string) => Promise<StudioVersion>;
export declare const readVersion: (rt: Runtime, dir: string, id: string) => Promise<unknown>;
/**
 * Removes a saved version: its entry in the list and its snapshot. The draft is not touched, nor any other version. A
 * project synced to an account holds a limited number of files and every version is one of them, so this is also how a
 * full project makes room.
 */
export declare const deleteVersion: (rt: Runtime, dir: string, id: string) => Promise<void>;
export declare const saveComment: (rt: Runtime, dir: string, input: Record<string, unknown>, frames: number) => Promise<void>;
