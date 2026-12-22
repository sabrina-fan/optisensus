import type { Store } from '../app';
/**
 * The paid export options of the Studio (the resolutions above 1080p), with the image editor's flow: the same state
 * machine (`cloud/paid-gate.ts`), drawn here without a framework. A paid option that is clicked
 * while it is locked is remembered and a prompt appears in place: connect the account (no account yet), or see the plans
 * (free plan). The local Studio asks its own service to open those pages in the system browser, since it may be shown in
 * an agent's side panel; the hosted Studio, where the user is signed in, links to the plans in a new tab. Once the account
 * is paid the remembered option is applied by itself, without a reload.
 */
export interface StudioPaid {
    /** Paid options are locked for now. */
    locked(): boolean;
    /** A paid option was clicked: `apply` runs now when the account is paid, otherwise once it is. */
    request(id: string, apply: () => void): boolean;
    /** Another option was chosen: nothing is remembered. */
    dismiss(): void;
    /** The prompt, to be placed right under the paid options; empty (and not shown) while there is nothing to say. */
    readonly element: HTMLElement;
    dispose(): void;
}
/** The mark of a paid option while it is locked. */
export declare const paidMark: (store: Store) => HTMLElement;
export declare const mountPaid: (store: Store, changed: (unlocked?: string) => void) => StudioPaid;
