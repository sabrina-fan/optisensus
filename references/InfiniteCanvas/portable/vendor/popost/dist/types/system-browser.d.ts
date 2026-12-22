interface BrowserCommand {
    command: string;
    args: string[];
    wait?: boolean;
}
export interface BrowserHost {
    os: string;
    env: NodeJS.ProcessEnv;
    preferred: () => Promise<string>;
    available: (command: string) => Promise<boolean>;
    launch: (command: BrowserCommand) => Promise<boolean>;
}
export declare const macDefaultBrowser: (handlers: string) => string;
/** Explicit browser apps bypass IDE URL handlers, BROWSER wrappers and embedded webviews. */
export declare const browserCommands: (os: string, env: NodeJS.ProcessEnv, preferred: string, url: string) => BrowserCommand[];
export declare const openSystemBrowser: (url: string, host: BrowserHost) => Promise<boolean>;
export {};
