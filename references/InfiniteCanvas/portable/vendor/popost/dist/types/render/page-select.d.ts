/** `--page` of `render` / `page check`: `all`, one page id or a comma-separated list. */
import type { Project } from '../core/project';
/**
 * The pages `spec` names, each once, in the order given (`all`: the manifest order). An unknown id fails like
 * `Project.page` does, so a typo in a list names the page that is wrong.
 */
export declare const selectPages: (project: Project, spec: string) => string[];
