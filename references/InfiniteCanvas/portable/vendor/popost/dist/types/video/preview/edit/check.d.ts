/**
 * The check an edit must pass before video.json is written: the same steps "popost video check" runs through buildPage
 * (parse, read the video materials and the words files, checkProject, resolve), on the edited JSON in memory, so that
 * nothing is written to find out. And the one rule of the editor itself: an edit may not add a field the format does
 * not know (the schema only warns about those, the editor refuses them).
 */
import type { Runtime } from '../../../runtime';
import type { Problem } from '../../types';
/** Everything check finds in the JSON of a project, errors and warnings, as "popost video check" reports them. */
export declare const checkJson: (rt: Runtime, json: unknown, dir: string) => Promise<Problem[]>;
/**
 * Fields the edit added that the format does not know (the schema's unknown-field warnings that were not there
 * before), as errors: such a path leaves the shape of video.json.
 */
export declare const newUnknownFields: (before: unknown, after: unknown) => Problem[];
