import type { Runtime } from '../runtime';
export declare const INSTALLS_FILE = "installs.json";
export interface InstallRecord {
    /** The skills directory; the Skill is in `<skillsDir>/popost`. */
    readonly skillsDir: string;
    /** The agent the copy was installed for (`custom` for a directory given with --dir, `shared` for the shared one). */
    readonly agent: string;
    readonly at: string;
}
/** True when `<skillsDir>/popost` holds a Skill. */
export declare const hasSkill: (rt: Runtime, skillsDir: string) => Promise<boolean>;
/** The recorded installs, as written; empty when there is no list or it cannot be read. */
export declare const readInstalls: (rt: Runtime) => Promise<InstallRecord[]>;
/** Adds the targets of an install to the list and drops the entries whose directory no longer holds the Skill. */
export declare const rememberInstalls: (rt: Runtime, added: readonly Pick<InstallRecord, "skillsDir" | "agent">[]) => Promise<void>;
