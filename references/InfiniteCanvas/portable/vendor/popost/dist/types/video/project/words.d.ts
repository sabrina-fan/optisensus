import type { WordsFile, WordsInfo } from '../types';
import { type Alignment } from '../align/index';
/** A words file's content, or the first reason it cannot be used. name: the file, for messages. */
export declare const parseWordsFile: (json: unknown, name: string) => WordsInfo;
/** A words file from an alignment (src/align): the tokens as they are, frames at fps. What retarget --speak writes. */
export declare const wordsFileOf: (alignment: Alignment, fps: number) => WordsFile;
