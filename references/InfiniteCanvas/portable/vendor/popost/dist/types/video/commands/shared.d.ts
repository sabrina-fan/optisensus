import type { OptionSpec, ParsedArgs, PositionalSpec } from '../../args';
import type { Runtime } from '../../runtime';
import type { Subcommand } from '../../workflow/subcommands';
/** A command's body: prints its JSON itself and returns the exit code (nothing returned means 0). */
export type Body = (args: ParsedArgs, rt: Runtime) => Promise<number | void>;
/** A named set of commands, e.g. the `check` and `write` of `popost video scene`. */
export type Commands = Readonly<Record<string, Subcommand>>;
/** A failure with a message for the user, raised from anywhere in a command: reported with exit code 2. */
export declare class VideoCommandError extends Error {
    name: string;
}
/** A title for the task of a video project that has none yet, from what a command reads (titleOf). */
export type TitleOf = (args: ParsedArgs, rt: Runtime) => Promise<string | undefined> | string | undefined;
/**
 * A command. projectOf: the video project it works in, from its arguments; its popost.ai requests then carry the
 * project's task, so that the charges of the video are grouped on the account page (providers/task.ts). titleOf: what
 * the command is about, the task's title while the project has none.
 */
export declare const command: (description: string, spec: {
    positionals?: readonly PositionalSpec[];
    options?: readonly OptionSpec[];
}, body: Body, projectOf?: (args: ParsedArgs) => string | undefined, titleOf?: TitleOf) => Subcommand;
/** --project of the commands that may pay before the project has files of its own (describe, transcript, voice create). */
export declare const PROJECT_OPTION: OptionSpec;
/** The first line of a text, cut to its first 60 characters at a space where there is one. */
export declare const firstWords: (text: unknown) => string | undefined;
/** A video's name as a title: its file name without the extension, but not "reference", which says nothing. */
export declare const videoTitle: TitleOf;
/** The first words of a brief: the text of the option, or of the file it names. */
export declare const briefTitle: (option: string) => TitleOf;
/** The first words of a fill or a plan: its first caption. */
export declare const captionTitle: (option: string) => TitleOf;
/** A path the user typed, against the working directory. */
export declare const userPath: (rt: Runtime, p: string) => string;
