/**
 * Progress of a command that runs for minutes: its parts say what they are doing (onStage), and one line about all of
 * them goes to stderr every so often, so that a person or an agent watching sees which part is working and how far it
 * is, while stdout keeps the one JSON document. Nothing is written when the command ends before the first interval.
 */
/** What a part is doing now; done and total when it can count (shot 3 of 6). */
export type OnStage = (what: string, done?: number, total?: number) => void;
export interface Progress {
    /** The reporter a part calls with what it is doing; the part counts as started now. */
    part(name: string): OnStage;
    /** The part has finished. */
    end(name: string): void;
    /** The part will start later, after the ones before it (a small CPU budget runs them one at a time). */
    wait(name: string): void;
    /** The line the timer writes, as it would be now. */
    line(): string;
    /** Stops the timer; call it when the command ends, also when it fails. */
    stop(): void;
}
/**
 * label: the command, at the start of every line. everyMs: how often a line is written. now: the clock, for tests
 * (Date.now: it measures how long something took).
 */
export declare const watchProgress: (write: (line: string) => void, o: {
    label: string;
    everyMs: number;
    now?: () => number;
}) => Progress;
