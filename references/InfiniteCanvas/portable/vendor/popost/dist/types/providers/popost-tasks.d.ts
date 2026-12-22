import type { Runtime } from '../runtime';
import { type JsonRecord } from './base';
import type { ImageTask } from './popost-async';
export interface StoredImage extends JsonRecord {
    index: number;
    file?: string;
    url?: string;
    mimeType?: string | null;
    sha256?: string;
    width?: number;
    height?: number;
}
export interface TaskRecord extends JsonRecord {
    taskId: string;
    status: string;
    model?: string;
    images: StoredImage[];
}
export declare class TaskStore {
    private readonly rt;
    private readonly dir;
    constructor(rt: Runtime, dir: () => string);
    recordPath: (taskId: string) => string;
    taskRoot: (taskId: string) => string;
    /** Creates the task folder before the paid request goes out, so a result that cannot be saved is known in advance. */
    prepare(taskId: string): Promise<string>;
    /**
     * Saves the platform's answer. A usable image list is required; without one the outcome is unknown, not "free".
     * `extra` keeps what an earlier record of the same task said (the platform's task id, when it was sent).
     */
    store(taskId: string, root: string, data: unknown, model: string | null, aspect: string, count: number, idem: string, extra?: JsonRecord): Promise<TaskRecord>;
    /** A generation sent without waiting that is still being made: what is needed to read it again, and what it charged. */
    storePending(taskId: string, task: ImageTask, model: string | null, aspect: string, count: number, idem: string): Promise<TaskRecord>;
    /** A task the platform says failed: its reason and what it still charged (0 once refunded). */
    storeFailed(record: TaskRecord, task: ImageTask): Promise<TaskRecord>;
    private storeImage;
    load(taskId: string): Promise<TaskRecord>;
    status(taskId: string): Promise<JsonRecord>;
    result(taskId: string): Promise<string[]>;
    /** Copies the saved images to `outDir` (inline ones) or downloads them (url ones). Never regenerates. */
    materialize(taskId: string, outDir: string, filename?: string): Promise<JsonRecord[]>;
    private place;
}
/**
 * The offline mock of the popost channel: a model list from the fixtures, fake tasks, no network or charge. A task sent
 * without waiting is `running` until its status is first read, and done from then on.
 */
export declare class PopostMock {
    private readonly rt;
    private readonly mockDir;
    private readonly staticDir;
    private readonly modelsPath;
    constructor(rt: Runtime, mockDir: string | null, staticDir: string, modelsPath: unknown);
    /** Mutable state goes to `--mock-dir`, else `.sps-mock` in the working directory; never into the package. */
    private stateDir;
    private tasksFile;
    catalog(): Promise<JsonRecord>;
    private tasks;
    submit(prompt: string, aspect: string, model: string | null, count: number, idem: string, credits: number | null | undefined, noWait?: boolean): Promise<JsonRecord>;
    status(taskId: string): Promise<JsonRecord>;
    materialize(taskId: string, outDir: string, filename?: string): Promise<JsonRecord[]>;
    private resultImage;
}
