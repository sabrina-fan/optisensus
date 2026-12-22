import { type ApiResponse, type Ctx } from './http-types';
export declare const cloudStatus: (ctx: Ctx) => Promise<ApiResponse>;
export declare const cloudStart: (ctx: Ctx) => Promise<ApiResponse>;
export declare const cloudPush: (ctx: Ctx) => Promise<ApiResponse>;
/** `GET /api/export-options?lang=&fresh=1`: what the account may export, and where the pricing page is. */
export declare const exportOptions: (ctx: Ctx) => Promise<ApiResponse>;
/** `POST /api/open-pricing`: this process opens the pricing page of the configured site; the request chooses the language only. */
export declare const openPricing: (ctx: Ctx) => Promise<ApiResponse>;
