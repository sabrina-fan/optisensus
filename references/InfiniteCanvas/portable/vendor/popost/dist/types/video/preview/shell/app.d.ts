/**
 * The shell's state and the actions that change it. Playback advances the frame by wall-clock time with
 * requestAnimationFrame here, in the shell; the page itself only ever receives applyFrame(n).
 */
import type { Problem } from '../../types';
import type { PreviewState, RenderInfo, StepKind } from '../protocol';
import type { Schemas } from './edit/schema';
import type { Lang } from './i18n';
import { type Selection } from './model';
export interface Overlays {
    boxes: boolean;
    events: boolean;
    safe: boolean;
}
export interface View {
    compare?: boolean;
    timeline?: {
        layers: boolean;
        snapping: boolean;
    };
    slots?: import('../studio-data').SceneSlot[];
    muted?: boolean;
    state: PreviewState | null;
    frame: number;
    playing: boolean;
    /** Playback speed: one of SPEEDS. */
    speed: number;
    /** Playing, but the frames wait for the sound under the playhead to arrive (the Studio's player). */
    waiting?: boolean;
    lang: Lang;
    /** What was clicked; null = show what is under the playhead. */
    pinned: Selection | null;
    overlays: Overlays;
    connected: boolean;
    /** Set when the page's prepare() rejected (a picture that did not load). */
    pageError: string | null;
    /** Edit mode only (all null / false in the read-only preview). */
    edit: EditView;
}
/** What the status line of edit mode says: the last step, or why an edit was not saved. */
export type EditStatus = {
    kind: 'done';
    op: StepKind | 'undo' | 'redo';
    step: StepKind;
    label: string;
} | {
    kind: 'refused';
    problem: Problem;
} | {
    kind: 'note';
    key: 'phraseSpan' | 'offline';
};
export interface EditView {
    saving?: boolean;
    /** The schemas of GET /api/schema; null until loaded, and always in the read-only preview. */
    schema: Schemas | null;
    status: EditStatus | null;
    /** The problems of the last edit that was refused, shown next to their fields. */
    problems: Problem[];
    render: RenderInfo | null;
    /** The reference player shows the last render instead of the reference. */
    playRender: boolean;
}
export declare const NO_EDIT: EditView;
export type Listener = (view: View, previous: View) => void;
export interface Store {
    get(): View;
    set(patch: Partial<View>): void;
    subscribe(fn: Listener): () => void;
}
export declare const createStore: (initial: View) => Store;
export interface Actions {
    seek(n: number): void;
    step(delta: number): void;
    togglePlay(): void;
    pause(): void;
    setSpeed(speed: number): void;
    pin(sel: Selection | null): void;
    toggleOverlay(name: keyof Overlays): void;
    setLang(lang: Lang): void;
}
export declare const SPEEDS: readonly [0.25, 0.5, 1, 1.5, 2];
/**
 * What the frames wait for (the Studio's sound). ready: a promise to wait for before the frames advance, or undefined
 * to go on at once; pressed: asked by a press of play. behind: asked on every frame while playing: whether to wait now.
 */
export interface PlayGate {
    ready(pressed: boolean): Promise<void> | undefined;
    behind(): boolean;
}
export declare const createActions: (store: Store, gate?: PlayGate) => Actions;
