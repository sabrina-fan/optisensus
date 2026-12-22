import type { Runtime } from '../../runtime';
export interface DraftOpenResult {
    ok: boolean;
    restarted: boolean;
    quitPending?: boolean;
    message?: string;
}
/** Called only by the post-export Open/Restart button. Never force-kill an editor that does not finish quitting. */
export declare const openNativeDraft: (rt: Runtime, dir: string, receiptId: string) => Promise<DraftOpenResult>;
