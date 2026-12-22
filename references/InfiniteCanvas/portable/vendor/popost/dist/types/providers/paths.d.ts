/** Default locations of the CLI's quotes, tasks and config, from the runtime's environment (never from `process`). */
import type { Runtime } from '../runtime';
/** `~`: `$HOME` (or `%USERPROFILE%`); a host without one (the web sandbox) falls back to the working directory. */
export declare const homeDir: (rt: Runtime) => string;
export declare const resolvePath: (rt: Runtime, path: string) => string;
export declare const defaultQuoteDir: (rt: Runtime) => string;
export declare const defaultTaskDir: (rt: Runtime) => string;
export declare const defaultConfigPath: (rt: Runtime) => string;
/** The package's read-only mock fixtures (`mock_models.json`, `mock_result.png`); runtime state never goes here. */
export declare const staticMockDir: (rt: Runtime) => string;
