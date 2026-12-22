/**
 * The inputs of the edit form. Each field is bound to a path in video.json; a change is committed when the input
 * reports it (Enter or leaving the field), as one operation. An emptied optional field is removed, so the default
 * applies again. The resolved value (what the timeline plays) is shown beside the field where it differs, and the
 * problems of a refused edit under the field they name.
 */
import type { Problem } from '../../../types';
import { type Key, type Lang } from '../i18n';
import type { Range } from './schema';
import type { Path } from './source';
export type Commit = (value: unknown) => void;
interface Common {
    label: Key | string;
    path: Path;
    value: unknown;
    /** What the timeline plays, when the source leaves it to a default or it differs. */
    resolved?: unknown;
    /** Replaces the default commit (one "set" or "remove" at path). */
    commit?: Commit;
    disabled?: boolean;
    /** Wider than the others in its row. */
    wide?: boolean;
}
export type Field = (Common & {
    kind: 'number';
    range?: Range;
    step?: number;
}) | (Common & {
    kind: 'text' | 'textarea' | 'color';
}) | (Common & {
    kind: 'select';
    options: readonly string[];
    labels?: Readonly<Record<string, string>>;
    empty?: string | null;
});
export interface FieldCtx {
    lang: Lang;
    /** The problems of the last refused edit. */
    problems: readonly Problem[];
    commit: (path: Path, value: unknown) => void;
}
/** "tracks[2].box" from ["tracks", 2, "box"]: the form of Problem.at. */
export declare const pathText: (path: readonly (string | number)[]) => string;
/** The problems that name this path or a field under it. */
export declare const problemsAt: (problems: readonly Problem[], path: Path) => Problem[];
export declare const fieldEl: (f: Field, ctx: FieldCtx) => HTMLElement;
/** A titled group of fields in rows. */
export declare const section: (title: string, rows: readonly (readonly (Field | HTMLElement | null)[])[], ctx: FieldCtx, extra?: readonly HTMLElement[]) => HTMLElement;
export {};
