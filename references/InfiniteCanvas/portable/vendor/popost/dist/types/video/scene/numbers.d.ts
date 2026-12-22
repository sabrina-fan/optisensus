/**
 * Numbers a video shows that no file of the project holds: a figure on a dashboard or in a caption that a model made
 * up. The figures are read from the text a scene shows and from the captions, and looked for in the text files the
 * project keeps outside its scenes (sources the agent saved, the request, an outline). Matching is lenient about how
 * a number is written (12,000 = 12000 = 12K = 1.2万, a currency sign before or after, a percent sign) and about
 * rounding (59K and 59,213; 35% and 35.4%), so a warning means the value itself is nowhere. Pure, except
 * projectTexts, which reads the files.
 */
import type { Runtime } from '../../runtime';
/** A number as shown: as written, its value, and how far a source's value may be from it (a rounding to it). */
export interface Figure {
    shown: string;
    value: number;
    tolerance: number;
}
/**
 * The figures of a text, each once, in order: numbers with their unit or sign (59K, $59K, 3.5%, 12,000, 2万, x3) and
 * plain numbers of two digits or more (isFigure says what is left out). The tolerance is half a unit of the last digit
 * written: 59K stands for 58,500 to 59,500, 3.5% for 3.45% to 3.55%, 12,000 for itself.
 */
export declare const figuresIn: (text: string) => Figure[];
/**
 * Every value the texts hold, sorted: each number as written, and multiplied too when a multiplier follows it (a
 * source is read generously: "59 thousand" and "5.9万" give 59000, "5 m" gives 5 and 5000000).
 */
export declare const valuesIn: (texts: readonly string[]) => Float64Array;
/** Whether a value of the sources rounds to the figure (a hair more, for decimals written in binary). */
export declare const traced: (f: Figure, values: Float64Array) => boolean;
/** The figures of the texts that no value of the sources accounts for, each once, in the order shown. */
export declare const untraced: (shown: readonly string[], values: Float64Array) => Figure[];
/**
 * The text of every text file of the project outside scenes/ (and hidden directories), with its path from the
 * project directory; the files the programs write, and directories written from the reference, are left out. root:
 * the project directory (absolute).
 */
export declare const projectTexts: (rt: Runtime, root: string) => Promise<{
    file: string;
    text: string;
}[]>;
