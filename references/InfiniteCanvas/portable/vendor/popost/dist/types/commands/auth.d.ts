import type { CommandMain } from '../runtime';
/** The trimmed key, or why it cannot be one. The message never contains the input. */
export declare const checkKey: (raw: string) => {
    key: string;
} | {
    error: string;
};
export declare const main: CommandMain;
