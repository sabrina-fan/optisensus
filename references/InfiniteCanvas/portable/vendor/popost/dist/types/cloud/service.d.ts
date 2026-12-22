import type { DeckSession } from '../deck/types';
import { PopostClient } from '../providers/api';
import type { Runtime } from '../runtime';
import type { CloudRecord } from './state';
export type CloudMode = 'keyed' | 'paused' | 'anonymous' | 'off';
export type CloudPhase = 'idle' | 'waiting' | 'uploading' | 'saved' | 'failed' | 'conflict';
export type CloudLang = 'en' | 'zh';
export interface CloudStatus {
    readonly ok: boolean;
    readonly mode: CloudMode;
    readonly state: CloudPhase;
    readonly dirty: boolean;
    readonly deckId?: string;
    readonly webUrl?: string;
    readonly syncedAt?: string;
    /** Keyed and paused: the page on popost.ai where the account's cloud-sync switch is. */
    readonly manageUrl?: string;
    /** Waiting: the account connection the user has to approve on popost.ai. Never a credential. */
    readonly connect?: CloudConnect;
    /** This process can open the approval page in the system browser (`start` with `open`). */
    readonly canOpenExternal?: boolean;
    readonly error?: {
        readonly code: string;
        readonly message: string;
    };
}
export interface CloudConnect {
    /** The approval page with the code filled in. */
    readonly authorizeUrl: string;
    /** The code the page shows, for the user to compare. */
    readonly userCode: string;
    readonly expiresAt: string;
}
/** What `start` answers: the connection to approve, or that an approval given earlier was found and the account is connected. */
export type CloudStart = ({
    readonly connected: false; /** Asked to open the approval page: whether the system browser was launched. */
    readonly opened?: boolean;
} & CloudConnect) | {
    readonly connected: true;
};
export interface CloudProjectAdapter {
    info(): Promise<{
        projectId: string;
        title: string;
        pages: number;
    }>;
    record(): Promise<CloudRecord | null>;
    revision(): Promise<string>;
    push(client: PopostClient, force: boolean, lang: CloudLang): Promise<void>;
}
export interface CloudOptions {
    readonly project?: CloudProjectAdapter;
    /** `--cloud off` passes false. */
    readonly enabled?: boolean;
    /** Allow browser login only, even when the CLI has a key. */
    readonly loginOnly?: boolean;
    readonly session?: DeckSession;
    /** Quiet time after the last local save before a keyed push. */
    readonly debounceMs?: number;
}
export declare const AUTO_PUSH_DELAY_MS = 3000;
/** How long an answer of `GET /me` about the account's switch is trusted. */
export declare const SWITCH_TTL_MS = 30000;
/** The mode a runtime is in: keyed when a popost key is configured, anonymous otherwise, off when disabled or unusable. */
export declare const resolveCloudMode: (rt: Runtime, enabled?: boolean, loginOnly?: boolean) => CloudMode;
export declare class CloudService {
    private readonly rt;
    private readonly rootOf;
    private readonly options;
    /** The project last served; read lazily, the state that owns `rootOf` is still being built when this is constructed. */
    private known;
    private phase;
    private error;
    private connecting;
    /** An account was connected from this service: `--cloud login` no longer holds the service in anonymous mode. */
    private connectedHere;
    private tail;
    private timer;
    private lastMode?;
    private get runtime();
    private lang;
    /** The account's cloud-sync switch as last read; on until the platform says otherwise. */
    private switchOn;
    private switchAt;
    private switchScope;
    private switchRead;
    constructor(rt: Runtime, rootOf: () => string, options?: CloudOptions);
    private get root();
    /** The mode by the credential alone: the account's switch is not looked at. */
    private credentialMode;
    /** Synchronous: `paused` comes from the switch as last read (`refreshSwitch` reads it). */
    mode: () => CloudMode;
    private pausedError;
    /**
     * Read the account's switch when the last answer is older than 30 s or belongs to another credential. A failure keeps
     * the last known value (on, when there is none) and is not asked again before the 30 s are over.
     */
    private refreshSwitch;
    /** For a status poll: the switch when it answers quickly, the last known value otherwise (the read goes on). */
    private switchSoon;
    /** The platform refused a sync because the switch is off: the cache learns it without another request. */
    private switchRefused;
    /** A different project is being served (`import-project`): nothing of the old one carries over. */
    private sync;
    private now;
    status(): Promise<CloudStatus>;
    private connectOf;
    private pause;
    /** The account is connected: the service is keyed from here on, and the project is synced once. */
    private connected;
    /**
     * Anonymous mode: start the device authorization of `popost auth login`, or resume the request that command or another
     * editor left in the same `.pending` file, and poll for the user's approval in the background. Returns the approval page
     * and the code; when an earlier request turns out to be approved already, the account is connected at once. Refused
     * (`CONNECT_UNAVAILABLE`) where no connection can be kept: a host without persistent user storage, or an explicit
     * `POPOST_API_KEY`, which selects the account. With `open`, this process opens the approval page in the system browser
     * (as `popost auth login` does), so an editor shown in an agent's side panel does not open it there; `opened` says whether
     * a browser was launched.
     */
    start(lang: CloudLang, open?: boolean): Promise<CloudStart>;
    /** Poll at the site's interval until the request is approved, declined or expired, or another request replaced it. */
    private awaitApproval;
    private enqueue;
    private clientFor;
    private runPush;
    /**
     * Push now and wait for the outcome. Paused answers `ok: false` with `CLOUD_SYNC_OFF` and sends nothing. Anonymous mode
     * answers `LOGIN_REQUIRED`: the account must be connected first (`start`).
     */
    push(options: {
        force?: boolean;
        lang?: CloudLang;
    }): Promise<CloudStatus>;
    /**
     * For a command that has just finished the project's output: wait for the account's switch, then sync unless the web
     * copy already has this very state. Answers like `push`.
     */
    deliver(lang?: CloudLang): Promise<CloudStatus>;
    /** After a local save (keyed only): push once the project has been quiet for a moment. Never throws, never waits. */
    scheduleAutoPush(): void;
    /** Once at service start (keyed only): bring the web copy up to date when the project changed since the last sync. */
    autoStart(): void;
    private autoPush;
    /** Stops the pending debounce and the wait for an approval (the service is closing); the request stays resumable. */
    dispose(): void;
}
