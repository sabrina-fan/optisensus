import type { PreviewState, RenderInfo } from '../../protocol';
import type { Actions, EditStatus, Store } from '../app';
import { type Selection } from '../model';
import { type EditOp, type Target } from './source';
export interface EditActions {
    /** Sends one operation; resolves true when it was saved. */
    replace(source: unknown, base?: unknown): Promise<boolean>;
    send(op: EditOp, select?: Selection | null): Promise<boolean>;
    undo(): Promise<void>;
    redo(): Promise<void>;
    remove(): Promise<void>;
    duplicate(): Promise<void>;
    addText(): Promise<void>;
    split(): Promise<void>;
    canSplit(): boolean;
    render(): Promise<void>;
    select(sel: Selection | null): void;
    reveal(sel: Selection, frame?: number): void;
    flush(): Promise<boolean>;
    note(key: Extract<EditStatus, {
        kind: 'note';
    }>['key']): void;
    /** The source the selection points at, or undefined. */
    target(): Target | undefined;
    setRender(info: RenderInfo): void;
    togglePlayRender(): void;
}
/** The selection kept for this project in sessionStorage (a reload of the page keeps it). */
export declare const storedSelection: (s: PreviewState) => Selection | null;
/** Keeps the selection in sessionStorage whenever it changes. */
export declare const keepSelection: (store: Store) => void;
export declare const createEditActions: (store: Store, actions: Actions) => EditActions;
