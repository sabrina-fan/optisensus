/** Read a key only from a real terminal, with echo disabled for the complete input lifetime. */
import type { ReadStream } from 'node:tty';
export declare const readTerminalSecret: (input: ReadStream, write: (text: string) => void) => Promise<string>;
