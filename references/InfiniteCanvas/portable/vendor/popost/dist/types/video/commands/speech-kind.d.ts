import type { Runtime } from '../../runtime';
import { type SpeechFile } from '../describe/speech-kind';
import { type Commands } from './shared';
/** The record in a describe directory, or undefined when describe wrote none (an older describe). */
export declare const speechIn: (rt: Runtime, dir: string) => Promise<SpeechFile | undefined>;
export declare const speechKindCommands: Commands;
