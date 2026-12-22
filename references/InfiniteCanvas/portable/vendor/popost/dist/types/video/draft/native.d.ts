import type { Runtime } from '../../runtime';
import type { Project } from '../types';
import { type DraftTarget } from './schema';
import { type PreparedDraft } from './export';
import { type DraftApplication } from './targets';
export interface NativeDraftReceipt {
    version: 1;
    receiptId: string;
    target: DraftTarget;
    directory: string;
    root: string;
    name: string;
    sourceHash: string;
    clips: number;
    audio: number;
    captions: number;
}
export interface NativeDraftResult extends NativeDraftReceipt {
    productLabel: string;
    productRunning: boolean;
    canOpen: boolean;
}
export declare const nativeReceiptFile: (rt: Runtime, dir: string, id: string) => string;
export declare const readNativeReceipt: (rt: Runtime, dir: string, id: string) => Promise<NativeDraftReceipt>;
/** Publish one complete, self-contained folder. The target application owns and refreshes its own draft index. */
export declare const installNativeDraft: (rt: Runtime, dir: string, prepared: PreparedDraft, app: DraftApplication, requestId: string) => Promise<NativeDraftResult>;
export declare const exportNativeDraft: (rt: Runtime, dir: string, source: Project, target: DraftTarget, requestId: string) => Promise<NativeDraftResult>;
