import { type Problem } from '../types';
import { type Elements } from './types';
export declare const boxProblems: (box: unknown, at: string) => Problem[];
export interface ReadElements {
    /** The well-formed part. */
    elements: Elements;
    /** The shot numbers that have an entry, well formed or not. */
    present: number[];
    /** Where each shot number's entry is in the file's list, for the places problems name. */
    where: Record<number, number>;
    problems: Problem[];
}
/** The shape of a parsed elements.json. */
export declare const readElements: (raw: unknown) => ReadElements;
