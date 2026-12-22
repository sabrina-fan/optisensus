export type Lang = 'en' | 'zh';
/** Read in this order; the first one that is set decides. `POPOST_LANG` (`en` or `zh`) overrides the locale. */
export declare const LANG_ENV: readonly ["POPOST_LANG", "LC_ALL", "LC_MESSAGES", "LANG"];
/** `zh…` (`zh`, `zh_CN.UTF-8`, `zh-Hant`) means Chinese; anything else, or nothing, means English. */
export declare const resolveLang: (env: Readonly<Record<string, string | undefined>>) => Lang;
/** Runs `body` with `lang` as the message language of everything it calls, including what it starts asynchronously. */
export declare const withLang: <T>(lang: Lang, body: () => T) => T;
/** The message language of the current invocation; English outside `run()`. */
export declare const currentLang: () => Lang;
/** The text for the current language. Both versions carry the same facts: numbers, ids, file names, commands. */
export declare const msg: (en: string, zh: string) => string;
