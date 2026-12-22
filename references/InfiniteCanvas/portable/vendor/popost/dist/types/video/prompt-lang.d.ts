import type { Runtime } from '../runtime';
export declare const LANGUAGE_FILE = "production/language.json";
/** How a model wants its prompts: in the user's language, or in English. */
export type PromptPolicy = 'user' | 'en';
/** Whether a language code is Chinese (zh, zh-CN, zh-Hant). */
export declare const isChinese: (lang: string | undefined) => boolean;
/** Runs body with the program's prompt sentences in the language of `lang` under `policy`: Chinese only for zh and "user". */
export declare const withPromptLang: <T>(lang: string | undefined, policy: PromptPolicy, body: () => T) => T;
/** A sentence the program adds to a prompt: English unless the scope is Chinese. */
export declare const pl: (en: string, zh: string) => string;
/** The language the project's user writes in, or undefined when none was stored. */
export declare const readProjectLang: (rt: Runtime, dir: string) => Promise<string | undefined>;
/** Stores --lang for the project; undefined leaves what is there. Returns the language in force. */
export declare const keepProjectLang: (rt: Runtime, dir: string, given: string | undefined) => Promise<string | undefined>;
/** The policy of a model of the platform's list: `promptLanguage: "en"`, else "user". */
export declare const policyOf: (model: unknown) => PromptPolicy;
