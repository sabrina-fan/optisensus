import type { Runtime } from '../runtime';
import type { CloudLang, CloudService } from './service';
export type CloudDelivery = {
    readonly state: 'saved';
    readonly webUrl: string;
} | {
    readonly state: 'failed';
    readonly error: {
        readonly code: string;
        readonly message: string;
    };
}
/** The account's switch is off: nothing was sent. `manageUrl` is the page on popost.ai where the user turns it on. */
 | {
    readonly state: 'paused';
    readonly manageUrl?: string;
}
/**
 * The web copy was edited on popost.ai since the last sync, so nothing was overwritten. Which copy to keep is the
 * user's choice: `next` says how to ask and what to run once they chose the local one; `webUrl` is the web copy.
 */
 | {
    readonly state: 'conflict';
    readonly webUrl?: string;
    readonly next: string;
};
/** What an agent does with a conflict: ask, and overwrite only with the user's yes. */
export declare const conflictNext: (dir: string) => string;
/**
 * Whether a command syncs its finished output itself. Not under a host that shows projects in its own editor (the
 * popost.ai workbench runs the Skill for its own Agent): the host keeps the project, and the credential it passes is its
 * own, so a sync from here would at best add a second copy of the project to the account and at worst report a failure
 * that is none. `present` leaves such a host alone in the same way.
 */
export declare const commandSyncs: (rt: Runtime) => boolean;
/**
 * The service's project, synced once. `undefined` when no account is connected or cloud sync is disabled for the command:
 * nothing was sent and the JSON says nothing about the cloud.
 */
export declare const deliverToCloud: (service: CloudService, lang: CloudLang | undefined, dir: string) => Promise<CloudDelivery | undefined>;
