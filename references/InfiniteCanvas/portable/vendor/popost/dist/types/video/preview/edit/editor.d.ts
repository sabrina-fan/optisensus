/**
 * The edit session of one project directory: applies operations to video.json after check passes, keeps undo and
 * redo in memory, and keeps the file as it was when the session started as video.json.bak (written once, on the
 * first edit). It writes exactly two files, video.json and video.json.bak, each through a temporary file in the same
 * directory that is renamed over it, so a reader never sees half a file. Requests are applied one at a time.
 */
import type { Runtime } from '../../../runtime';
import type { Problem } from '../../types';
import type { EditInfo, StepKind } from '../protocol';
import { type EditOp } from './ops';
export declare const PROJECT_FILE = "video.json";
export declare const BACKUP_FILE = "video.json.bak";
/** Steps kept for undo; the oldest is dropped beyond it. */
export declare const HISTORY_LIMIT = 100;
export type { EditInfo, StepKind };
/** What a request did: ok with what changed, or the HTTP status and the problems (nothing was written then). */
export type Outcome = {
    ok: true;
    op: StepKind | 'undo' | 'redo';
    step: StepKind;
    label: string;
    info: EditInfo;
} | {
    ok: false;
    status: number;
    problems: Problem[];
    info: EditInfo;
};
export interface Editor {
    replace(source: unknown, base?: unknown): Promise<Outcome>;
    snapshot(): Promise<string>;
    apply(op: EditOp): Promise<Outcome>;
    undo(): Promise<Outcome>;
    redo(): Promise<Outcome>;
    /** Reads video.json; a change that is not ours becomes a step of its own and clears redo. True when there was one. */
    sync(): Promise<boolean>;
    info(): EditInfo;
}
export declare const formatJson: (value: unknown, like: string) => string;
/**
 * An operation applied to the text of video.json: the new text and what it touched, or the status and the problems
 * that refuse it (a text that is not JSON, a path that does not fit, a field the format does not know, a check error).
 */
export declare const editText: (rt: Runtime, text: string, op: EditOp, dir: string) => Promise<{
    text: string;
    label: string;
} | {
    status: number;
    problems: Problem[];
}>;
/** dir: the project directory, absolute. */
export declare const createEditor: (rt: Runtime, dir: string) => Promise<Editor>;
