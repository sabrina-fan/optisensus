/**
 * What `popost video elements questions` prints: the fixed instructions for the model that reads the frames (the part
 * of references/video-elements.md from "For the reader" on, read from the Skill, so that the page and the command
 * never say different things), then this video's own part: the pictures in the order to open them and every measured
 * shot with its time and the change into it as the measurement labelled it. Any harness can send the text and the
 * pictures to a model and write what it answers to elements.json.
 */
import type { Runtime } from '../../runtime';
import type { TextTrack } from '../text/types';
import type { Measure } from '../types';
/** The page that holds the instructions, in the Skill, and the heading they start at. */
export declare const GUIDE_FILE = "references/video-elements.md";
export declare const GUIDE_HEADING = "## For the reader";
/** The instructions for the reader, or undefined when the Skill's page is not there. */
export declare const readerGuide: (rt: Runtime) => Promise<string | undefined>;
export interface QuestionShot {
    shot: number;
    time: [number, number];
    /** The shot's sheet, and the sheet of the change into it when it is not a plain cut. */
    frames: string;
    transition?: string;
    /** The change into it as the measurement labelled it, and what the measurement doubted. */
    in: string;
}
/** The shots as the reader is to number them, with the measured change into each. */
export declare const questionShots: (m: Measure) => QuestionShot[];
/**
 * This video's part of the questions: its size, the pictures in the order to open them (those of the list that
 * exist), the shots, and what the text reader found. exists: whether a picture was written.
 */
export declare const videoQuestions: (m: Measure, text: TextTrack | undefined, exists: (file: string) => boolean) => {
    pictures: string[];
    shots: QuestionShot[];
    text: string;
};
