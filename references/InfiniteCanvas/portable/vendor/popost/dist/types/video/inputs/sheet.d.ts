import type { Runtime } from '../../runtime';
import type { Summary, SummaryItem } from './summary';
/** How many clips or pictures one sheet holds; the first sheet also holds the product, the cast and the voice. */
export declare const ROWS_A_SHEET = 6;
/** The page of one sheet. data: the bytes of every picture it shows, by its path in the project. */
export declare const sheetHtml: (s: Summary, rows: readonly SummaryItem[], first: boolean, page: string, data: ReadonlyMap<string, Uint8Array>) => string;
/** Writes the sheets of a summary into `outDir` (in the project) and returns their paths in the project. Needs the local browser. */
export declare const writeSheets: (rt: Runtime, dir: string, outDir: string, s: Summary) => Promise<string[]>;
