/**
 * The paid export options of an editor, as one small state machine with no DOM, no framework and no import: the image
 * editor's export panel (`packages/canvas-editor/src/ui/PaidPrompt.tsx`, which imports this file into its bundle) and the
 * video Studio's export dialog (`video/preview/shell/studio/paid.ts`) both drive it, so a paid option behaves the same in
 * both. The service side of it is `entitlement.ts`.
 *
 * The account's access is `paid`, `free` or `unknown` (no account connected, or the plan could not be read). A click on
 * a paid option goes through `request`:
 * - paid: the option is applied at once.
 * - free: the option is remembered and a prompt leads to the pricing page. A local editor asks its own service to open
 *   the page in the system browser (the editor may be shown in an agent's side panel, where the user is not signed in);
 *   when that cannot be done the address is shown to copy. A hosted editor links to the page in a new tab.
 * - unknown: the prompt connects the account first (the device authorization of the cloud button); when the connection
 *   is approved the flow goes on by itself to "paid" or "free".
 * While an option is remembered the access is read again every few seconds and whenever the window gets the focus
 * back, so the option is applied without a reload once the user has paid.
 */
export type PaidState = 'unknown' | 'free' | 'paid';
export interface PaidAccess {
    readonly state: PaidState;
    readonly connected: boolean;
    readonly pricingUrl: string;
    /** The local service can open a page in the system browser. */
    readonly canOpenExternal: boolean;
    /** No account yet, and one can be connected from this editor. */
    readonly canConnect: boolean;
}
export interface PaidConnect {
    /** The approval page with the code filled in. */
    readonly authorizeUrl: string;
    /** The code that page shows, for the user to compare. */
    readonly userCode: string;
    /** The service opened the page in the system browser; false shows the address instead. */
    readonly opened: boolean;
}
/** What an editor gives the machine. A hosted editor has `access` only. */
export interface PaidGateApi {
    /** `fresh`: ask the platform again instead of trusting a recent answer. */
    access(fresh: boolean): Promise<PaidAccess>;
    /** Start connecting the account, or learn that it is connected already. */
    connect?(): Promise<{
        readonly connected: true;
    } | ({
        readonly connected: false;
    } & PaidConnect)>;
    /** A connection that was started (here, or by the cloud button): still waiting, or how it failed. */
    connection?(): Promise<{
        readonly waiting: boolean;
        readonly connect?: Omit<PaidConnect, 'opened'>;
        readonly error?: string;
    }>;
    /** Ask the local service to open the pricing page in the system browser. */
    openPricing?(): Promise<{
        readonly opened: boolean;
        readonly url: string;
    }>;
}
export type PaidPrompt<Id> = {
    readonly kind: 'checking';
    readonly id: Id;
}
/** No account: `canConnect` false means it cannot be connected from here (the pricing page is still offered). */
 | {
    readonly kind: 'connect';
    readonly id: Id;
    readonly canConnect: boolean;
    readonly busy: boolean;
    readonly error?: string;
    readonly pricingUrl: string;
} | ({
    readonly kind: 'waiting';
    readonly id: Id;
} & PaidConnect)
/**
 * `via`: `service` asks the local service to open the page, `link` shows the address (the service cannot open a
 * browser), `tab` is a plain link in a new tab (hosted). `opened`: undefined until asked, then whether a browser opened.
 */
 | {
    readonly kind: 'pricing';
    readonly id: Id;
    readonly url: string;
    readonly via: 'service' | 'link' | 'tab';
    readonly busy: boolean;
    readonly opened?: boolean;
}
/** Connected, but the plan could not be read. */
 | {
    readonly kind: 'retry';
    readonly id: Id;
    readonly busy: boolean;
};
export interface PaidSnapshot<Id> {
    readonly access: PaidAccess | null;
    readonly prompt: PaidPrompt<Id> | null;
}
export interface PaidGateOptions<Id> {
    /** A remembered option was applied because the account turned out to be, or became, paid. */
    readonly onUnlock?: (id: Id) => void;
    readonly setTimer?: (run: () => void, ms: number) => unknown;
    readonly clearTimer?: (timer: unknown) => void;
    readonly now?: () => number;
}
/** Between two reads of the access while a prompt waits for the user to pay. */
export declare const PAID_POLL_MS = 5000;
/** Between two reads while the account connection waits for approval. */
export declare const PAID_CONNECT_POLL_MS = 2000;
/** After the window got the focus back (the user may have just paid): one more read this soon, then the usual pace. */
export declare const PAID_FOCUS_POLL_MS = 2500;
/** The reads stop this long after the user's last action on the prompt; the window's focus still triggers one. */
export declare const PAID_POLL_LIMIT_MS: number;
export declare class PaidGate<Id> {
    private readonly api;
    private readonly options;
    private access;
    private pending;
    private connecting;
    private error;
    private busy;
    private opened;
    private timer;
    private pollUntil;
    private loading;
    private disposed;
    private current;
    private readonly listeners;
    private readonly setTimer;
    private readonly clearTimer;
    private readonly now;
    constructor(api: PaidGateApi, options?: PaidGateOptions<Id>);
    snapshot: () => PaidSnapshot<Id>;
    subscribe: (listener: () => void) => (() => void);
    /** Whether paid options are locked for now (also while the access is not known yet). */
    locked: () => boolean;
    private promptOf;
    private emit;
    private schedule;
    /** The user acted on the prompt: the reads go on for another while. */
    private touch;
    private tick;
    /** A connection being approved: learn that it was declined or expired, or (started elsewhere) show its code. */
    private checkConnection;
    /** Read the access. A failure keeps the last answer. Applies the remembered option when the account is paid. */
    load(fresh?: boolean): Promise<void>;
    private unlock;
    /**
     * A paid option was clicked. Paid: `apply` runs now and the answer is true. Otherwise the option is remembered, the
     * prompt for it appears, and `apply` runs once the account is paid.
     */
    request(id: Id, apply: () => void): boolean;
    /** The user chose something else: nothing is remembered. */
    dismiss(): void;
    /** Connect the account (the prompt's button while no account is connected). */
    connect(): Promise<void>;
    /** Open the pricing page through the local service (the prompt's button while the account is free). */
    openPricing(): Promise<void>;
    /** The window got the focus back, or the user asked to try again: read the access now. */
    recheck(): Promise<void>;
    dispose(): void;
}
