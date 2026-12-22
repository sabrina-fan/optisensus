import type { Store } from '../app';
/**
 * The Studio's cloud control, with the image editor's CloudButton lifecycle: "Save to Cloud" connects the user's popost.ai
 * account (the device code and a copyable link while it waits), "Cloud sync is on" once it is connected and synced, and
 * "Cloud sync is off", a link to the page with the switch, when the account has it off. The mode shown is the service's
 * current one: it changes while the page is open.
 */
export declare const mountCloud: (root: HTMLElement, store: Store, saveLocal: () => Promise<boolean>) => void;
