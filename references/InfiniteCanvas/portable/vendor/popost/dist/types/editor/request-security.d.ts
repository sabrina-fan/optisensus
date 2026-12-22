/** Local services must reject foreign Host headers, including after DNS rebinding. */
export declare const hostAllowed: (host: string | undefined, port: number) => boolean;
export declare const originAllowed: (headers: Readonly<Record<string, string>>, port: number) => boolean;
