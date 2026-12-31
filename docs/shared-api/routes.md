# 挂载路由反查

[手册与状态口径](README.md) · [功能地图](map.md) · [服务端](routes.md) · 由 tools/dev/api-docs.mts 生成

### r1

`DELETE /v1/admin/platform-admins/:userId` · [IdentityController.revokePlatformAdmin](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r2

`DELETE /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId` · [CanvasController.deleteCanvas](../../apps/api/src/canvas-http.controller.ts)

[op12](ic.md#op12) · request: expectedVersion.unknown

### r3

`DELETE /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId` · [AssetController.deleteAsset](../../apps/api/src/asset.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r4

`DELETE /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/references/:referenceId` · [AssetController.deleteReference](../../apps/api/src/asset.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r5

`DELETE /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/library/items/:itemId` · [LibraryController.deleteItem](../../apps/api/src/library-http.controller.ts)

[op447](cy.md#op447)、[op1114](shared.md#op1114) · 已绑定成功 DTO

### r6

`DELETE /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/:promptId` · [PromptController.deletePrompt](../../apps/api/src/prompt-http.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r7

`GET /api/auth/get-session` · [IdentityController.getSession](../../apps/api/src/identity.controller.ts)

[op17](ic.md#op17)、[op26](ic.md#op26)、[op84](ic.md#op84)、[op86](ic.md#op86)、[op127](ic.md#op127)、[op176](ic.md#op176)、[op324](ic.md#op324)、[op523](cy.md#op523)、[op524](cy.md#op524)、[op560](cy.md#op560)、[op572](cy.md#op572)、[op664](cy.md#op664)、[op756](cy.md#op756)、[op817](jm.md#op817)、[op999](shared.md#op999) · 已绑定成功 DTO

### r8

`GET /api/auth/session` · [IdentityController.session](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r9

`GET /health` · [AppController.health](../../apps/api/src/app.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r10

`GET /ready` · [AppController.ready](../../apps/api/src/app.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r11

`GET /v1/admin/bundles` · [BundleController.history](../../apps/api/src/bundle.controller.ts)

[op1169](shared.md#op1169) · BundleController.history 未定位静态成功体，检查动态返回或流式传输

### r12

`GET /v1/admin/bundles/:release` · [BundleController.report](../../apps/api/src/bundle.controller.ts)

[op1170](shared.md#op1170) · BundleController.report 未定位静态成功体，检查动态返回或流式传输

### r13

`GET /v1/admin/password-reset-requests` · [IdentityController.listResetRequests](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r14

`GET /v1/admin/role-spaces` · [RolesController.spaces](../../apps/api/src/access-roles.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r15

`GET /v1/platform/models/admin/credentials` · [ModelConfigController.listPlatformCredentials](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r16

`GET /v1/platform/models/admin/prices` · [ModelConfigController.prices](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r17

`GET /v1/platform/models/admin/profiles` · [ModelConfigController.listPlatformProfiles](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r18

`GET /v1/platform/models/admin/profiles/:profileKey` · [ModelConfigController.getPlatformProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r19

`GET /v1/platform/models/admin/profiles/:profileKey/versions` · [ModelConfigController.listPlatformVersions](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r20

`GET /v1/workbench` · [IdentityController.workbench](../../apps/api/src/identity.controller.ts)

[op102](ic.md#op102)、[op107](ic.md#op107)、[op112](ic.md#op112)、[op214](ic.md#op214)、[op216](ic.md#op216)、[op221](ic.md#op221)、[op808](jm.md#op808)、[op1000](shared.md#op1000)、[op1003](shared.md#op1003)、[op1007](shared.md#op1007)、[op1008](shared.md#op1008) · 已绑定成功 DTO

### r21

`GET /v1/workbench/admin/platform-probe` · [AccessController.probePlatform](../../apps/api/src/access.controller.ts)

[op1035](shared.md#op1035) · success: unknown

### r22

`GET /v1/workbench/me` · [IdentityController.workbenchMe](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r23

`GET /v1/workbench/platform-probe` · [AccessController.probeLegacy](../../apps/api/src/access.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r24

`GET /v1/workbench/workbenches` · [AccessController.listWorkbenches](../../apps/api/src/access.controller.ts)

[op25](ic.md#op25)、[op128](ic.md#op128)、[op129](ic.md#op129)、[op302](ic.md#op302)、[op1001](shared.md#op1001)、[op1027](shared.md#op1027)、[op1029](shared.md#op1029) · 已绑定成功 DTO

### r25

`GET /v1/workbench/workspaces/:workspaceId/admin/settings` · [AdminConsoleController.getSettings](../../apps/api/src/admin-console.controller.ts)

[op290](ic.md#op290)、[op1022](shared.md#op1022) · 已绑定成功 DTO

### r26

`GET /v1/workbench/workspaces/:workspaceId/admin/users` · [AdminConsoleController.listUsers](../../apps/api/src/admin-console.controller.ts)

[op289](ic.md#op289)、[op1021](shared.md#op1021) · 已绑定成功 DTO

### r27

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog` · [AssetCatalogController.read](../../apps/api/src/asset-catalog/controller.ts)

[op1121](shared.md#op1121) · success: entries.unknown；success: preflight.unknown；success: entry.unknown；query: scope.unknown

### r28

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id` · [AssetCatalogController.read](../../apps/api/src/asset-catalog/controller.ts)

[op1122](shared.md#op1122) · success: entries.unknown；success: preflight.unknown；success: entry.unknown；query: scope.unknown

### r29

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id/reference` · [CatalogReferenceController.read](../../apps/api/src/asset-catalog/reference.controller.ts)

[op1119](shared.md#op1119) · 已绑定成功 DTO

### r30

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books` · [BookController.listBooks](../../apps/api/src/book-http.controller.ts)

[op656](cy.md#op656) · success: unknown

### r31

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId` · [BookController.openBook](../../apps/api/src/book-http.controller.ts)

[op659](cy.md#op659)、[op751](cy.md#op751)、[op752](cy.md#op752) · success: book.unknown

### r32

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/cover` · [BookController.getCoverImage](../../apps/api/src/book-http.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r33

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation` · [BookController.creationCatalog](../../apps/api/src/book-http.controller.ts)

[op702](cy.md#op702)、[op704](cy.md#op704) · success: creation.modes.unknown；success: creation.freeModels.unknown；success: creation.runs.unknown

### r34

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/batch/status` · [BookController.creationBatchStatus](../../apps/api/src/book-http.controller.ts)

[op743](cy.md#op743) · 已绑定成功 DTO

### r35

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/batches` · [BookController.creationBatchList](../../apps/api/src/book-http.controller.ts)

[op738](cy.md#op738) · success: batches.unknown

### r36

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/batches/:batchId` · [BookController.creationBatchGet](../../apps/api/src/book-http.controller.ts)

[op741](cy.md#op741) · success: book.unknown；success: creations.unknown；success: batch.unknown

### r37

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/pages/:page/image` · [BookController.getPageImage](../../apps/api/src/book-http.controller.ts)

[op661](cy.md#op661) · success: __@iterator@475.() => ArrayIterator<number>

### r38

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/bundles` · [BundleController.list](../../apps/api/src/bundle.controller.ts)

[op29](ic.md#op29)、[op141](ic.md#op141)、[op351](ic.md#op351)、[op381](ic.md#op381)、[op476](cy.md#op476)、[op691](cy.md#op691)、[op732](cy.md#op732)、[op865](jm.md#op865)、[op866](jm.md#op866)、[op1160](shared.md#op1160) · success: close.(callback?: ((err?: ErrnoException | null | undefined) => void) | undefined) => void；success: path.__@iterator@475.() => ArrayIterator<number>；success: addListener.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...args: a；success: emit.{ <E extends keyof ReadStreamEventMap>(eventName: E, ...args: ReadStreamEventMap[E]): boolean; (eventName: string | symbol, ...args: any[]): boolean; }；success: listenerCount.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener?: ((...args: ReadStreamEventMap[E]) => void) | undefined): number; (eventName: string | symbol, listener；success: listeners.{ <E extends keyof ReadStreamEventMap>(eventName: E): ((...args: ReadStreamEventMap[E]) => void)[]; (eventName: string | symbol): ((...args: any[]) => void)[]; }；success: off.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...args: any[]) =>；success: on.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...args: any[]) => ；success: once.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...args: any[]) =；success: prependListener.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...arg；success: prependOnceListener.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (..；success: rawListeners.{ <E extends keyof ReadStreamEventMap>(eventName: E): ((...args: ReadStreamEventMap[E]) => void)[]; (eventName: string | symbol): ((...args: any[]) => void)[]; }；success: removeAllListeners.{ <E extends keyof ReadStreamEventMap>(eventName?: E | undefined): ReadStream; (eventName?: string | symbol | undefined): ReadStream; }；success: removeListener.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...args；success: isPaused.() => boolean；success: unpipe.(destination?: WritableStream | undefined) => ReadStream；success: __@captureRejectionSymbol@904.(error: Error, event: string | symbol, ...args: any[]) => void；success: eventNames.() => (string | symbol)[]；success: getMaxListeners.() => number；success: setMaxListeners.(n: number) => ReadStream；success: pipe.<T extends NodeJS.WritableStream>(destination: T, options?: PipeOptions | undefined) => T；success: errored.cause.unknown；success: _construct.(callback: (error?: Error | null | undefined) => void) => void；success: _read.(size: number) => void；success: read.(size?: number | undefined) => any；success: setEncoding.(encoding: BufferEncoding) => ReadStream；success: pause.() => ReadStream；success: resume.() => ReadStream；success: unshift.(chunk: any, encoding?: BufferEncoding | undefined) => void；success: wrap.(stream: ReadableStream) => ReadStream；success: push.(chunk: any, encoding?: BufferEncoding | undefined) => boolean；success: compose.(stream: TransformStream<any, any> | NodeJS.WritableStream | WritableStream<...> | ((source: any) => void), options?: Abortable | undefined) => Duplex；success: iterator.(options?: ReadableIteratorOptions | undefined) => AsyncIterator<any, undefined, any>；success: map.(fn: (data: any, options?: Abortable | undefined) => any, options?: ReadableOperatorOptions | undefined) => Readable；success: filter.(fn: (data: any, options?: Abortable | undefined) => boolean | Promise<boolean>, options?: ReadableOperatorOptions | undefined) => Readable；success: forEach.(fn: (data: any, options?: Abortable | undefined) => void | Promise<void>, options?: Pick<ReadableOperatorOptions, "concurrency" | "signal"> | undefined) => Promise<...>；success: toArray.(options?: Abortable | undefined) => Promise<any[]>；success: some.(fn: (data: any, options?: Abortable | undefined) => boolean | Promise<boolean>, options?: Pick<ReadableOperatorOptions, "concurrency" | "signal"> | undefined) => Promise<...>；success: find.{ <T>(fn: (data: any, options?: Abortable | undefined) => data is T, options?: Pick<ReadableOperatorOptions, "concurrency" | "signal"> | undefined): Promise<...>; (fn: (data: ；success: every.(fn: (data: any, options?: Abortable | undefined) => boolean | Promise<boolean>, options?: Pick<ReadableOperatorOptions, "concurrency" | "signal"> | undefined) => Promise<...；success: flatMap.(fn: (data: any, options?: Abortable | undefined) => any, options?: Pick<ReadableOperatorOptions, "concurrency" | "signal"> | undefined) => Readable；success: drop.(limit: number, options?: Abortable | undefined) => Readable；success: take.(limit: number, options?: Abortable | undefined) => Readable；success: reduce.{ <T>(fn: (previous: any, data: any, options?: Abortable | undefined) => T): Promise<T>; <T>(fn: (previous: T, data: any, options?: Abortable | undefined) => T, initial: T, ；success: _destroy.(error: Error | null, callback: (error?: Error | null | undefined) => void) => void；success: destroy.(error?: Error | undefined) => ReadStream；success: __@asyncIterator@1501.() => AsyncIterator<any, undefined, any>；success: __@toAsyncStreamable@1502.() => ByteReadableStream；success: __@asyncDispose@1498.() => Promise<void>

### r39

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/bundles/:id` · [BundleController.item](../../apps/api/src/bundle.controller.ts)

[op30](ic.md#op30)、[op142](ic.md#op142)、[op352](ic.md#op352)、[op382](ic.md#op382)、[op477](cy.md#op477)、[op525](cy.md#op525)、[op692](cy.md#op692)、[op733](cy.md#op733)、[op867](jm.md#op867)、[op874](jm.md#op874)、[op1161](shared.md#op1161) · success: close.(callback?: ((err?: ErrnoException | null | undefined) => void) | undefined) => void；success: path.__@iterator@475.() => ArrayIterator<number>；success: addListener.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...args: a；success: emit.{ <E extends keyof ReadStreamEventMap>(eventName: E, ...args: ReadStreamEventMap[E]): boolean; (eventName: string | symbol, ...args: any[]): boolean; }；success: listenerCount.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener?: ((...args: ReadStreamEventMap[E]) => void) | undefined): number; (eventName: string | symbol, listener；success: listeners.{ <E extends keyof ReadStreamEventMap>(eventName: E): ((...args: ReadStreamEventMap[E]) => void)[]; (eventName: string | symbol): ((...args: any[]) => void)[]; }；success: off.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...args: any[]) =>；success: on.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...args: any[]) => ；success: once.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...args: any[]) =；success: prependListener.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...arg；success: prependOnceListener.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (..；success: rawListeners.{ <E extends keyof ReadStreamEventMap>(eventName: E): ((...args: ReadStreamEventMap[E]) => void)[]; (eventName: string | symbol): ((...args: any[]) => void)[]; }；success: removeAllListeners.{ <E extends keyof ReadStreamEventMap>(eventName?: E | undefined): ReadStream; (eventName?: string | symbol | undefined): ReadStream; }；success: removeListener.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...args；success: isPaused.() => boolean；success: unpipe.(destination?: WritableStream | undefined) => ReadStream；success: __@captureRejectionSymbol@904.(error: Error, event: string | symbol, ...args: any[]) => void；success: eventNames.() => (string | symbol)[]；success: getMaxListeners.() => number；success: setMaxListeners.(n: number) => ReadStream；success: pipe.<T extends NodeJS.WritableStream>(destination: T, options?: PipeOptions | undefined) => T；success: errored.cause.unknown；success: _construct.(callback: (error?: Error | null | undefined) => void) => void；success: _read.(size: number) => void；success: read.(size?: number | undefined) => any；success: setEncoding.(encoding: BufferEncoding) => ReadStream；success: pause.() => ReadStream；success: resume.() => ReadStream；success: unshift.(chunk: any, encoding?: BufferEncoding | undefined) => void；success: wrap.(stream: ReadableStream) => ReadStream；success: push.(chunk: any, encoding?: BufferEncoding | undefined) => boolean；success: compose.(stream: TransformStream<any, any> | NodeJS.WritableStream | WritableStream<...> | ((source: any) => void), options?: Abortable | undefined) => Duplex；success: iterator.(options?: ReadableIteratorOptions | undefined) => AsyncIterator<any, undefined, any>；success: map.(fn: (data: any, options?: Abortable | undefined) => any, options?: ReadableOperatorOptions | undefined) => Readable；success: filter.(fn: (data: any, options?: Abortable | undefined) => boolean | Promise<boolean>, options?: ReadableOperatorOptions | undefined) => Readable；success: forEach.(fn: (data: any, options?: Abortable | undefined) => void | Promise<void>, options?: Pick<ReadableOperatorOptions, "concurrency" | "signal"> | undefined) => Promise<...>；success: toArray.(options?: Abortable | undefined) => Promise<any[]>；success: some.(fn: (data: any, options?: Abortable | undefined) => boolean | Promise<boolean>, options?: Pick<ReadableOperatorOptions, "concurrency" | "signal"> | undefined) => Promise<...>；success: find.{ <T>(fn: (data: any, options?: Abortable | undefined) => data is T, options?: Pick<ReadableOperatorOptions, "concurrency" | "signal"> | undefined): Promise<...>; (fn: (data: ；success: every.(fn: (data: any, options?: Abortable | undefined) => boolean | Promise<boolean>, options?: Pick<ReadableOperatorOptions, "concurrency" | "signal"> | undefined) => Promise<...；success: flatMap.(fn: (data: any, options?: Abortable | undefined) => any, options?: Pick<ReadableOperatorOptions, "concurrency" | "signal"> | undefined) => Readable；success: drop.(limit: number, options?: Abortable | undefined) => Readable；success: take.(limit: number, options?: Abortable | undefined) => Readable；success: reduce.{ <T>(fn: (previous: any, data: any, options?: Abortable | undefined) => T): Promise<T>; <T>(fn: (previous: T, data: any, options?: Abortable | undefined) => T, initial: T, ；success: _destroy.(error: Error | null, callback: (error?: Error | null | undefined) => void) => void；success: destroy.(error?: Error | undefined) => ReadStream；success: __@asyncIterator@1501.() => AsyncIterator<any, undefined, any>；success: __@toAsyncStreamable@1502.() => ByteReadableStream；success: __@asyncDispose@1498.() => Promise<void>

### r40

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/bundles/:id/media/:media` · [BundleController.media](../../apps/api/src/bundle.controller.ts)

[op27](ic.md#op27)、[op31](ic.md#op31)、[op143](ic.md#op143)、[op353](ic.md#op353)、[op383](ic.md#op383)、[op478](cy.md#op478)、[op479](cy.md#op479)、[op526](cy.md#op526)、[op654](cy.md#op654)、[op693](cy.md#op693)、[op694](cy.md#op694)、[op734](cy.md#op734)、[op869](jm.md#op869)、[op1166](shared.md#op1166) · success: close.(callback?: ((err?: ErrnoException | null | undefined) => void) | undefined) => void；success: path.__@iterator@475.() => ArrayIterator<number>；success: addListener.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...args: a；success: emit.{ <E extends keyof ReadStreamEventMap>(eventName: E, ...args: ReadStreamEventMap[E]): boolean; (eventName: string | symbol, ...args: any[]): boolean; }；success: listenerCount.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener?: ((...args: ReadStreamEventMap[E]) => void) | undefined): number; (eventName: string | symbol, listener；success: listeners.{ <E extends keyof ReadStreamEventMap>(eventName: E): ((...args: ReadStreamEventMap[E]) => void)[]; (eventName: string | symbol): ((...args: any[]) => void)[]; }；success: off.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...args: any[]) =>；success: on.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...args: any[]) => ；success: once.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...args: any[]) =；success: prependListener.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...arg；success: prependOnceListener.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (..；success: rawListeners.{ <E extends keyof ReadStreamEventMap>(eventName: E): ((...args: ReadStreamEventMap[E]) => void)[]; (eventName: string | symbol): ((...args: any[]) => void)[]; }；success: removeAllListeners.{ <E extends keyof ReadStreamEventMap>(eventName?: E | undefined): ReadStream; (eventName?: string | symbol | undefined): ReadStream; }；success: removeListener.{ <E extends keyof ReadStreamEventMap>(eventName: E, listener: (...args: ReadStreamEventMap[E]) => void): ReadStream; (eventName: string | symbol, listener: (...args；success: isPaused.() => boolean；success: unpipe.(destination?: WritableStream | undefined) => ReadStream；success: __@captureRejectionSymbol@904.(error: Error, event: string | symbol, ...args: any[]) => void；success: eventNames.() => (string | symbol)[]；success: getMaxListeners.() => number；success: setMaxListeners.(n: number) => ReadStream；success: pipe.<T extends NodeJS.WritableStream>(destination: T, options?: PipeOptions | undefined) => T；success: errored.cause.unknown；success: _construct.(callback: (error?: Error | null | undefined) => void) => void；success: _read.(size: number) => void；success: read.(size?: number | undefined) => any；success: setEncoding.(encoding: BufferEncoding) => ReadStream；success: pause.() => ReadStream；success: resume.() => ReadStream；success: unshift.(chunk: any, encoding?: BufferEncoding | undefined) => void；success: wrap.(stream: ReadableStream) => ReadStream；success: push.(chunk: any, encoding?: BufferEncoding | undefined) => boolean；success: compose.(stream: TransformStream<any, any> | NodeJS.WritableStream | WritableStream<...> | ((source: any) => void), options?: Abortable | undefined) => Duplex；success: iterator.(options?: ReadableIteratorOptions | undefined) => AsyncIterator<any, undefined, any>；success: map.(fn: (data: any, options?: Abortable | undefined) => any, options?: ReadableOperatorOptions | undefined) => Readable；success: filter.(fn: (data: any, options?: Abortable | undefined) => boolean | Promise<boolean>, options?: ReadableOperatorOptions | undefined) => Readable；success: forEach.(fn: (data: any, options?: Abortable | undefined) => void | Promise<void>, options?: Pick<ReadableOperatorOptions, "concurrency" | "signal"> | undefined) => Promise<...>；success: toArray.(options?: Abortable | undefined) => Promise<any[]>；success: some.(fn: (data: any, options?: Abortable | undefined) => boolean | Promise<boolean>, options?: Pick<ReadableOperatorOptions, "concurrency" | "signal"> | undefined) => Promise<...>；success: find.{ <T>(fn: (data: any, options?: Abortable | undefined) => data is T, options?: Pick<ReadableOperatorOptions, "concurrency" | "signal"> | undefined): Promise<...>; (fn: (data: ；success: every.(fn: (data: any, options?: Abortable | undefined) => boolean | Promise<boolean>, options?: Pick<ReadableOperatorOptions, "concurrency" | "signal"> | undefined) => Promise<...；success: flatMap.(fn: (data: any, options?: Abortable | undefined) => any, options?: Pick<ReadableOperatorOptions, "concurrency" | "signal"> | undefined) => Readable；success: drop.(limit: number, options?: Abortable | undefined) => Readable；success: take.(limit: number, options?: Abortable | undefined) => Readable；success: reduce.{ <T>(fn: (previous: any, data: any, options?: Abortable | undefined) => T): Promise<T>; <T>(fn: (previous: T, data: any, options?: Abortable | undefined) => T, initial: T, ；success: _destroy.(error: Error | null, callback: (error?: Error | null | undefined) => void) => void；success: destroy.(error?: Error | undefined) => ReadStream；success: __@asyncIterator@1501.() => AsyncIterator<any, undefined, any>；success: __@toAsyncStreamable@1502.() => ByteReadableStream；success: __@asyncDispose@1498.() => Promise<void>

### r41

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases` · [CanvasController.listCanvases](../../apps/api/src/canvas-http.controller.ts)

[op7](ic.md#op7)、[op19](ic.md#op19)、[op148](ic.md#op148)、[op238](ic.md#op238)、[op311](ic.md#op311) · 已绑定成功 DTO

### r42

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId` · [CanvasController.openCanvas](../../apps/api/src/canvas-http.controller.ts)

[op2](ic.md#op2)、[op8](ic.md#op8)、[op52](ic.md#op52)、[op85](ic.md#op85)、[op136](ic.md#op136)、[op149](ic.md#op149)、[op239](ic.md#op239) · 已绑定成功 DTO

### r43

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/archive` · [CanvasController.exportCanvasArchive](../../apps/api/src/canvas-http.controller.ts)

[op18](ic.md#op18)、[op21](ic.md#op21) · success: __@iterator@475.() => ArrayIterator<number>

### r44

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/audit` · [CanvasAssistantController.listAudit](../../apps/api/src/canvas-assistant-http.controller.ts)

[op252](ic.md#op252) · success: audit.details.unknown

### r45

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/changes` · [CanvasAssistantController.listChanges](../../apps/api/src/canvas-assistant-http.controller.ts)

[op247](ic.md#op247) · 已绑定成功 DTO

### r46

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/changes/:changeId` · [CanvasAssistantController.getChange](../../apps/api/src/canvas-assistant-http.controller.ts)

[op248](ic.md#op248) · 已绑定成功 DTO

### r47

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/grants` · [CanvasAssistantController.listGrants](../../apps/api/src/canvas-assistant-http.controller.ts)

[op242](ic.md#op242) · 已绑定成功 DTO

### r48

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/media/preview` · [CanvasController.previewMedia](../../apps/api/src/canvas-http.controller.ts)

[op44](ic.md#op44)、[op45](ic.md#op45)、[op46](ic.md#op46)、[op47](ic.md#op47)、[op53](ic.md#op53)、[op96](ic.md#op96)、[op133](ic.md#op133)、[op134](ic.md#op134)、[op135](ic.md#op135) · success: __@iterator@475.() => ArrayIterator<number>

### r49

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/evaluations/batches` · [AgentEvaluationController.listBatches](../../apps/api/src/agent-evaluation/controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r50

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/evaluations/batches/:batchId` · [AgentEvaluationController.getBatch](../../apps/api/src/agent-evaluation/controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r51

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/extensions` · [ExtensionsController.discover](../../apps/api/src/extensions/extensions.controller.ts)

[op292](ic.md#op292)、[op1024](shared.md#op1024) · success: extensions.input.schema.pattern.exec.(string: string) => RegExpExecArray | null；success: extensions.output.schema.pattern.exec.(string: string) => RegExpExecArray | null

### r52

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/extensions/outputs` · [ExtensionsController.listOutputs](../../apps/api/src/extensions/extensions.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r53

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/entries` · [GalleryController.listEntries](../../apps/api/src/gallery.controller.ts)

[op642](cy.md#op642)、[op667](cy.md#op667)、[op1099](shared.md#op1099) · 已绑定成功 DTO

### r54

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/entries/:entryId` · [GalleryController.readEntry](../../apps/api/src/gallery.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r55

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/entries/:entryId/media/:field` · [GalleryController.entryMedia](../../apps/api/src/gallery.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r56

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/projects/:projectId/history-clips` · [GalleryController.listClips](../../apps/api/src/gallery.controller.ts)

[op647](cy.md#op647)、[op669](cy.md#op669)、[op1104](shared.md#op1104) · 已绑定成功 DTO

### r57

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/projects/:projectId/tasks` · [GalleryController.listTasks](../../apps/api/src/gallery.controller.ts)

[op650](cy.md#op650)、[op670](cy.md#op670)、[op1107](shared.md#op1107) · 已绑定成功 DTO

### r58

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/projects/:projectId/tasks/:taskId` · [GalleryController.readTask](../../apps/api/src/gallery.controller.ts)

[op652](cy.md#op652)、[op671](cy.md#op671)、[op1109](shared.md#op1109) · 已绑定成功 DTO

### r59

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/templates` · [GalleryController.listTemplates](../../apps/api/src/gallery.controller.ts)

[op643](cy.md#op643)、[op668](cy.md#op668)、[op1100](shared.md#op1100) · 已绑定成功 DTO

### r60

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/templates/:templateId` · [GalleryController.readTemplate](../../apps/api/src/gallery.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r61

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/imports/:importId` · [ImportsController.getImport](../../apps/api/src/imports.controller.ts)

[op1236](shared.md#op1236) · success: import.unknown

### r62

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library` · [JmController.listLibraries](../../apps/api/src/jm.controller.ts)

[op761](jm.md#op761)、[op783](jm.md#op783) · 已绑定成功 DTO

### r63

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/:libraryId` · [JmController.getLibrary](../../apps/api/src/jm.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r64

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/trash` · [JmController.listTrash](../../apps/api/src/jm.controller.ts)

[op784](jm.md#op784)、[op806](jm.md#op806) · 已绑定成功 DTO

### r65

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/models` · [JmController.listModels](../../apps/api/src/jm.controller.ts)

[op760](jm.md#op760)、[op807](jm.md#op807) · success: models.parameters.default.unknown

### r66

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/credentials` · [ModelConfigController.listCredentials](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r67

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles` · [ModelConfigController.listProfiles](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r68

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles/:profileKey` · [ModelConfigController.getProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r69

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles/:profileKey/versions` · [ModelConfigController.listVersions](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r70

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/capabilities` · [ProjectGenerationController.capabilities](../../apps/api/src/model-gateway.controller.ts)

[op1](ic.md#op1)、[op55](ic.md#op55)、[op72](ic.md#op72)、[op80](ic.md#op80)、[op87](ic.md#op87)、[op106](ic.md#op106)、[op111](ic.md#op111)、[op116](ic.md#op116)、[op171](ic.md#op171)、[op174](ic.md#op174)、[op175](ic.md#op175)、[op190](ic.md#op190)、[op241](ic.md#op241)、[op254](ic.md#op254)、[op268](ic.md#op268)、[op296](ic.md#op296)、[op309](ic.md#op309)、[op310](ic.md#op310)、[op313](ic.md#op313)、[op355](ic.md#op355)、[op392](ic.md#op392)、[op499](cy.md#op499)、[op508](cy.md#op508)、[op509](cy.md#op509)、[op816](jm.md#op816)、[op941](jm.md#op941)、[op942](jm.md#op942)、[op1036](shared.md#op1036)、[op1037](shared.md#op1037)、[op1038](shared.md#op1038) · success: profiles.parameters.default.unknown

### r71

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/invocations/:invocationId` · [ProjectGenerationController.getInvocation](../../apps/api/src/model-gateway.controller.ts)

[op60](ic.md#op60)、[op1041](shared.md#op1041) · success: invocation.parameters.unknown；success: invocation.output.unknown

### r72

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/selections` · [ModelSelectionController.listSelections](../../apps/api/src/model-selection.controller.ts)

[op297](ic.md#op297)、[op663](cy.md#op663)、[op1042](shared.md#op1042)、[op1043](shared.md#op1043) · success: selections.defaultParameters.unknown

### r73

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/system-prompts` · [ModelSelectionController.readSystemPrompts](../../apps/api/src/model-selection.controller.ts)

[op82](ic.md#op82)、[op83](ic.md#op83)、[op267](ic.md#op267)、[op300](ic.md#op300)、[op1048](shared.md#op1048)、[op1049](shared.md#op1049)、[op1051](shared.md#op1051) · 已绑定成功 DTO

### r74

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/observability/audit` · [ObservabilityController.listAudit](../../apps/api/src/observability.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r75

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/observability/audit/export` · [ObservabilityController.exportAudit](../../apps/api/src/observability.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r76

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/observability/metrics` · [ObservabilityController.metrics](../../apps/api/src/observability.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r77

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/observability/records` · [ObservabilityController.listRecords](../../apps/api/src/observability.controller.ts)

[op293](ic.md#op293)、[op1025](shared.md#op1025) · 动态查询参数，未定位解析 DTO；success: records.resultSummary.unknown

### r78

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/observability/traces/:traceId` · [ObservabilityController.getTrace](../../apps/api/src/observability.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r79

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets` · [PersonalAssetsController.list](../../apps/api/src/personal-assets/controller.ts)

[op138](ic.md#op138)、[op271](ic.md#op271)、[op312](ic.md#op312)、[op1135](shared.md#op1135) · success: entries.metadata.unknown

### r80

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/entries/:entryId/model` · [PersonalAssetsController.model](../../apps/api/src/personal-assets/controller.ts)

[op132](ic.md#op132) · 已绑定成功 DTO

### r81

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/platform-probe` · [AccessController.probeWorkbench](../../apps/api/src/access.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r82

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects` · [AccessController.listProjects](../../apps/api/src/access.controller.ts)

[op16](ic.md#op16)、[op23](ic.md#op23)、[op24](ic.md#op24)、[op103](ic.md#op103)、[op108](ic.md#op108)、[op113](ic.md#op113)、[op166](ic.md#op166)、[op184](ic.md#op184)、[op186](ic.md#op186)、[op202](ic.md#op202)、[op269](ic.md#op269)、[op360](ic.md#op360)、[op1009](shared.md#op1009)、[op1010](shared.md#op1010)、[op1011](shared.md#op1011) · 已绑定成功 DTO

### r83

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId` · [AccessController.getProject](../../apps/api/src/access.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r84

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/recipes` · [AnimationController.recipes](../../apps/api/src/animation-http.controller.ts)

[op459](cy.md#op459) · 已绑定成功 DTO

### r85

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/renders/:renderId` · [AnimationController.getRender](../../apps/api/src/animation-http.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r86

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/snapshots` · [AnimationController.listSnapshots](../../apps/api/src/animation-http.controller.ts)

[op461](cy.md#op461)、[op462](cy.md#op462)、[op534](cy.md#op534) · success: snapshots.unknown

### r87

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/snapshots/:snapshotId` · [AnimationController.getSnapshot](../../apps/api/src/animation-http.controller.ts)

[op464](cy.md#op464) · success: snapshot.unknown；success: renders.unknown

### r88

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/snapshots/:snapshotId/consistency` · [AnimationController.consistency](../../apps/api/src/animation-http.controller.ts)

[op469](cy.md#op469) · 已绑定成功 DTO

### r89

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets` · [AssetController.listAssets](../../apps/api/src/asset.controller.ts)

[op73](ic.md#op73)、[op104](ic.md#op104)、[op109](ic.md#op109)、[op114](ic.md#op114)、[op162](ic.md#op162)、[op167](ic.md#op167)、[op185](ic.md#op185)、[op187](ic.md#op187)、[op191](ic.md#op191)、[op308](ic.md#op308)、[op325](ic.md#op325)、[op350](ic.md#op350)、[op393](ic.md#op393)、[op433](cy.md#op433)、[op451](cy.md#op451)、[op458](cy.md#op458)、[op506](cy.md#op506)、[op507](cy.md#op507)、[op549](cy.md#op549)、[op584](cy.md#op584)、[op665](cy.md#op665)、[op666](cy.md#op666)、[op715](cy.md#op715)、[op1065](shared.md#op1065)、[op1076](shared.md#op1076)、[op1178](shared.md#op1178) · success: assets.unknown

### r90

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId` · [AssetController.getAsset](../../apps/api/src/asset.controller.ts)

[op105](ic.md#op105)、[op110](ic.md#op110)、[op115](ic.md#op115)、[op550](cy.md#op550)、[op1179](shared.md#op1179) · success: asset.versions.unknown

### r91

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/uploads/:uploadId` · [AssetController.getUpload](../../apps/api/src/asset.controller.ts)

[op586](cy.md#op586)、[op587](cy.md#op587)、[op1127](shared.md#op1127) · success: upload.unknown

### r92

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries` · [DeliveryController.listArchives](../../apps/api/src/delivery.controller.ts)

[op1086](shared.md#op1086) · 已绑定成功 DTO

### r93

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries/:archiveId` · [DeliveryController.getArchive](../../apps/api/src/delivery.controller.ts)

[op1087](shared.md#op1087) · 已绑定成功 DTO

### r94

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries/:archiveId/manifest` · [DeliveryController.getManifest](../../apps/api/src/delivery.controller.ts)

[op1096](shared.md#op1096)、[op1097](shared.md#op1097)、[op1098](shared.md#op1098) · 已绑定成功 DTO

### r95

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries/cover` · [DeliveryController.projectCover](../../apps/api/src/delivery.controller.ts)

[op1013](shared.md#op1013)、[op1015](shared.md#op1015) · 已绑定成功 DTO

### r96

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/depth-jobs` · [DepthController.list](../../apps/api/src/depth.controller.ts)

[op388](ic.md#op388) · success: jobs.parameters.unknown；success: jobs.writeback.unknown

### r97

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/depth-jobs/:jobId` · [DepthController.get](../../apps/api/src/depth.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r98

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/depth-jobs/:jobId/video` · [DepthController.video](../../apps/api/src/depth.controller.ts)

[op391](ic.md#op391) · DepthController.video 未定位静态成功体，检查动态返回或流式传输

### r99

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts` · [DraftController.listDrafts](../../apps/api/src/draft.controller.ts)

[op1075](shared.md#op1075) · success: drafts.unknown

### r100

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts/:draftId` · [DraftController.getDraft](../../apps/api/src/draft.controller.ts)

[op1077](shared.md#op1077) · success: draft.unknown

### r101

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor` · [EditorController.getEditor](../../apps/api/src/editor-http.controller.ts)

[op423](cy.md#op423)、[op471](cy.md#op471)、[op533](cy.md#op533)、[op714](cy.md#op714) · 已绑定成功 DTO

### r102

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/exports` · [EditorDeliveryController.listExports](../../apps/api/src/editor-delivery.controller.ts)

[op441](cy.md#op441) · 已绑定成功 DTO

### r103

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/exports/:exportId` · [EditorDeliveryController.getExport](../../apps/api/src/editor-delivery.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r104

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/exports/:exportId/items/:itemId/download` · [EditorDeliveryController.downloadExportItem](../../apps/api/src/editor-delivery.controller.ts)

[op750](cy.md#op750) · success: __@iterator@475.() => ArrayIterator<number>

### r105

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/handoffs` · [EditorDeliveryController.listHandoffs](../../apps/api/src/editor-delivery.controller.ts)

[op748](cy.md#op748) · 已绑定成功 DTO

### r106

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/pause-trim/analyses/:analysisId` · [EditorController.getPauseTrimAnalysis](../../apps/api/src/editor-http.controller.ts)

[op429](cy.md#op429) · success: analysis.evidence.speechRate.unknown

### r107

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/revisions/:revision` · [EditorController.getRevision](../../apps/api/src/editor-http.controller.ts)

[op424](cy.md#op424) · 已绑定成功 DTO

### r108

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/sound` · [SoundController.state](../../apps/api/src/sound-http.controller.ts)

[op723](cy.md#op723)、[op724](cy.md#op724) · 已绑定成功 DTO

### r109

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/sound/compare` · [SoundController.compare](../../apps/api/src/sound-http.controller.ts)

[op731](cy.md#op731) · 已绑定成功 DTO

### r110

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/sound/exports/:exportId` · [SoundController.getExport](../../apps/api/src/sound-http.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r111

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/sound/revisions/:revision` · [SoundController.revision](../../apps/api/src/sound-http.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r112

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits` · [EditApprovalController.list](../../apps/api/src/edit-approval.controller.ts)

[op536](cy.md#op536) · success: edits.unknown

### r113

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId` · [EditApprovalController.detail](../../apps/api/src/edit-approval.controller.ts)

[op537](cy.md#op537) · success: unknown

### r114

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/revisions` · [EditRevisionController.workspace](../../apps/api/src/edit-revision.controller.ts)

[op561](cy.md#op561)、[op573](cy.md#op573) · success: unknown

### r115

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/options` · [EditApprovalController.options](../../apps/api/src/edit-approval.controller.ts)

[op535](cy.md#op535) · 已绑定成功 DTO

### r116

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/executor/jobs/:jobId` · [ExecutorController.getJob](../../apps/api/src/executor.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r117

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/executor/queues` · [ExecutorController.listQueues](../../apps/api/src/executor.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r118

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs` · [FrameJobController.listFrameJobs](../../apps/api/src/frame-job.controller.ts)

[op576](cy.md#op576)、[op600](cy.md#op600)、[op601](cy.md#op601) · success: jobs.output.unknown；success: jobs.error.unknown

### r119

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId` · [FrameJobController.getFrameJob](../../apps/api/src/frame-job.controller.ts)

[op577](cy.md#op577)、[op578](cy.md#op578)、[op599](cy.md#op599) · success: job.output.unknown；success: job.error.unknown

### r120

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/events` · [FrameJobController.listFrameJobEvents](../../apps/api/src/frame-job.controller.ts)

[op582](cy.md#op582)、[op605](cy.md#op605)、[op606](cy.md#op606) · success: job.errorJson.unknown；success: events.unknown

### r121

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/events/stream` · [FrameJobController.streamFrameJobEvents](../../apps/api/src/frame-job.controller.ts)

[op583](cy.md#op583) · FrameJobController.streamFrameJobEvents 未定位静态成功体，检查动态返回或流式传输；动态查询参数，未定位解析 DTO

### r122

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/preview/:token` · [FrameStudioController.readPreview](../../apps/api/src/frame-studio.controller.ts)

[op610](cy.md#op610) · 动态 HTTP 状态 apps/api/src/frame-studio-preview.ts:356；FrameStudioController.readPreview 未定位静态成功体，检查动态返回或流式传输

### r123

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/sources/:versionId/video` · [FrameStudioController.readSourceVideo](../../apps/api/src/frame-studio.controller.ts)

[op452](cy.md#op452)、[op596](cy.md#op596) · 动态 HTTP 状态 apps/api/src/frame-studio-source.ts:117；FrameStudioController.readSourceVideo 未定位静态成功体，检查动态返回或流式传输

### r124

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history` · [ProjectHistoryController.list](../../apps/api/src/project-history.controller.ts)

[op630](cy.md#op630) · 动态查询参数，未定位解析 DTO；success: history.entries.unknown

### r125

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/:historyId` · [ProjectHistoryController.detail](../../apps/api/src/project-history.controller.ts)

[op631](cy.md#op631) · success: unknown

### r126

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/:historyId/fulltext/:version` · [ProjectHistoryController.fullText](../../apps/api/src/project-history.controller.ts)

[op629](cy.md#op629) · 动态查询参数，未定位解析 DTO

### r127

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/access/:grantId` · [ProjectHistoryController.access](../../apps/api/src/project-history.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r128

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/tasks` · [ProjectHistoryController.recent](../../apps/api/src/project-history.controller.ts)

[op622](cy.md#op622) · success: tasks.updatedAt.toString.() => string

### r129

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/builds` · [HypitRunsController.list](../../apps/api/src/hypit-runs/controller.ts)

[op259](ic.md#op259) · 动态查询参数，未定位解析 DTO

### r130

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/builds/:runId` · [HypitRunsController.get](../../apps/api/src/hypit-runs/controller.ts)

[op260](ic.md#op260) · 已绑定成功 DTO

### r131

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/bindings` · [ImageWorkflowController.listBindings](../../apps/api/src/image-workflow.controller.ts)

[op150](ic.md#op150) · success: bindings.config.parameters.unknown

### r132

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/runs` · [ImageWorkflowController.listRuns](../../apps/api/src/image-workflow.controller.ts)

[op152](ic.md#op152) · success: runs.config.parameters.unknown；success: runs.items.parameters.unknown

### r133

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/runs/:runId` · [ImageWorkflowController.getRun](../../apps/api/src/image-workflow.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r134

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks` · [JmController.listTasks](../../apps/api/src/jm.controller.ts)

[op762](jm.md#op762)、[op763](jm.md#op763)、[op764](jm.md#op764)、[op811](jm.md#op811)、[op814](jm.md#op814) · 已绑定成功 DTO

### r135

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId` · [JmController.getTask](../../apps/api/src/jm.controller.ts)

[op765](jm.md#op765)、[op766](jm.md#op766)、[op801](jm.md#op801)、[op815](jm.md#op815)、[op901](jm.md#op901)、[op924](jm.md#op924)、[op963](jm.md#op963) · 已绑定成功 DTO

### r136

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/benchmark` · [JmController.getBenchmark](../../apps/api/src/jm.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r137

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/budget` · [JmBudgetController.getTaskBudget](../../apps/api/src/jm-budget.controller.ts)

[op902](jm.md#op902) · 已绑定成功 DTO

### r138

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/draft` · [JmRoundController.readDraft](../../apps/api/src/jm-round.controller.ts)

[op976](jm.md#op976) · 已绑定成功 DTO

### r139

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/edit-script` · [JmRoundController.exportEditScript](../../apps/api/src/jm-round.controller.ts)

[op985](jm.md#op985)、[op991](jm.md#op991) · success: export.unknown

### r140

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/final-compositions` · [JmFinalCompositionController.listFinalCompositions](../../apps/api/src/jm-final-composition.controller.ts)

[op964](jm.md#op964) · 已绑定成功 DTO

### r141

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/generation` · [JmGenerationController.readGeneration](../../apps/api/src/jm-generation.controller.ts)

[op916](jm.md#op916)、[op928](jm.md#op928)、[op929](jm.md#op929)、[op930](jm.md#op930) · 已绑定成功 DTO

### r142

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/generation/remake-preview` · [JmGenerationController.previewRemake](../../apps/api/src/jm-generation.controller.ts)

[op936](jm.md#op936) · 已绑定成功 DTO

### r143

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/pace-measurements` · [JmController.listPaceMeasurements](../../apps/api/src/jm.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r144

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/prompts` · [JmController.getPrompts](../../apps/api/src/jm.controller.ts)

[op840](jm.md#op840)、[op855](jm.md#op855)、[op856](jm.md#op856) · success: task.unknown；success: segments.unknown；success: shooting_mode.unknown；success: wardrobe.unknown；success: effective_wardrobe.unknown；success: limits.unknown；success: tail_frame.unknown；success: prompt_history.unknown

### r145

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/references` · [JmReferenceController.readReferences](../../apps/api/src/jm-reference.controller.ts)

[op877](jm.md#op877) · 已绑定成功 DTO

### r146

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/rounds` · [JmRoundController.listRounds](../../apps/api/src/jm-round.controller.ts)

[op980](jm.md#op980) · 已绑定成功 DTO

### r147

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/rounds/:roundKey/record` · [JmRoundController.readRoundRecord](../../apps/api/src/jm-round.controller.ts)

[op981](jm.md#op981) · success: record.unknown

### r148

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segment-reviews` · [JmSegmentReviewController.readSegmentReviews](../../apps/api/src/jm-segment-review.controller.ts)

[op943](jm.md#op943)、[op944](jm.md#op944) · 已绑定成功 DTO

### r149

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/tour` · [JmController.readTour](../../apps/api/src/jm.controller.ts)

[op859](jm.md#op859)、[op863](jm.md#op863) · 已绑定成功 DTO

### r150

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/tour/history` · [JmController.readTourHistory](../../apps/api/src/jm.controller.ts)

[op864](jm.md#op864) · 已绑定成功 DTO

### r151

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/transcription` · [JmController.getTranscription](../../apps/api/src/jm.controller.ts)

[op821](jm.md#op821)、[op822](jm.md#op822) · 已绑定成功 DTO

### r152

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/trash` · [JmController.listTaskTrash](../../apps/api/src/jm.controller.ts)

[op992](jm.md#op992)、[op998](jm.md#op998) · 已绑定成功 DTO

### r153

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tour/catalog` · [JmController.tourCatalog](../../apps/api/src/jm.controller.ts)

[op857](jm.md#op857) · 已绑定成功 DTO

### r154

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/library/items` · [LibraryController.listItems](../../apps/api/src/library-http.controller.ts)

[op444](cy.md#op444)、[op1111](shared.md#op1111) · 已绑定成功 DTO

### r155

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/manuscripts` · [ManuscriptController.getManuscript](../../apps/api/src/manuscript-http.controller.ts)

[op716](cy.md#op716) · 已绑定成功 DTO

### r156

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/manuscripts/revisions/:revision` · [ManuscriptController.getRevision](../../apps/api/src/manuscript-http.controller.ts)

[op717](cy.md#op717) · 已绑定成功 DTO

### r157

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate/:invocationId` · [ProjectGenerationController.collectGeneratedArtifacts](../../apps/api/src/model-gateway.controller.ts)

[op6](ic.md#op6)、[op65](ic.md#op65)、[op67](ic.md#op67)、[op92](ic.md#op92)、[op169](ic.md#op169)、[op197](ic.md#op197) · success: invocation.parameters.unknown；success: invocation.output.unknown；success: registered.version.unknown

### r158

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate/video/orders` · [ProjectGenerationController.ordersOf](../../apps/api/src/video-order.controller.ts)

[op198](ic.md#op198) · success: invocation.unknown

### r159

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/engines` · [PopostController.engines](../../apps/api/src/popost/controller.ts)

[op340](ic.md#op340) · 已绑定成功 DTO

### r160

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects` · [PopostController.listProjects](../../apps/api/src/popost/controller.ts)

[op341](ic.md#op341) · 已绑定成功 DTO

### r161

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects/:popostId` · [PopostController.getProject](../../apps/api/src/popost/controller.ts)

[op342](ic.md#op342) · success: version.spec.voice.parameters.unknown；success: renders.manifest.unknown

### r162

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects/:popostId/renders` · [PopostController.listRenders](../../apps/api/src/popost/controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r163

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects/:popostId/renders/:renderId` · [PopostController.getRender](../../apps/api/src/popost/controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r164

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals` · [ReferenceController.overview](../../apps/api/src/reference.controller.ts)

[op510](cy.md#op510)、[op511](cy.md#op511)、[op551](cy.md#op551) · success: overview.unknown

### r165

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/analyses/:analysisId` · [ReferenceController.getAnalysis](../../apps/api/src/reference.controller.ts)

[op512](cy.md#op512) · success: analysis.unknown

### r166

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/proposals/:proposalId` · [ReferenceController.getProposal](../../apps/api/src/reference.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r167

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/vision` · [ReferenceController.visionHistory](../../apps/api/src/reference.controller.ts)

[op519](cy.md#op519) · 已绑定成功 DTO

### r168

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/vision/:id/frames` · [ReferenceController.visionFrames](../../apps/api/src/reference.controller.ts)

[op520](cy.md#op520) · 已绑定成功 DTO

### r169

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans` · [RemakePlanController.listPlans](../../apps/api/src/remake-plan/controller.ts)

[op368](ic.md#op368) · 已绑定成功 DTO

### r170

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId` · [RemakePlanController.getPlan](../../apps/api/src/remake-plan/controller.ts)

[op369](ic.md#op369)、[op370](ic.md#op370) · success: version.snapshot.audio.voice.parameters.unknown；success: runs.manifest.unknown；success: runs.review.dubbing.scenes.unknown

### r171

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/runs` · [RemakePlanController.listRuns](../../apps/api/src/remake-plan/controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r172

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/runs/:runId` · [RemakePlanController.getRun](../../apps/api/src/remake-plan/controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r173

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/engines` · [RemakePlanController.engines](../../apps/api/src/remake-plan/controller.ts)

[op367](ic.md#op367) · 已绑定成功 DTO

### r174

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-references` · [RemakeController.listReferences](../../apps/api/src/remake.controller.ts)

[op361](ic.md#op361) · success: references.unknown

### r175

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-references/:referenceId` · [RemakeController.getReference](../../apps/api/src/remake.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r176

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-references/:referenceId/frames` · [RemakeController.listFrames](../../apps/api/src/remake.controller.ts)

[op363](ic.md#op363) · success: frames.unknown

### r177

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-references/:referenceId/frames/:frameId` · [RemakeController.getFrame](../../apps/api/src/remake.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r178

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/render-sandbox/engines` · [RenderSandboxController.listEngines](../../apps/api/src/render-sandbox.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r179

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings` · [ScriptPairingController.board](../../apps/api/src/script-pairing-http.controller.ts)

[op472](cy.md#op472)、[op489](cy.md#op489) · success: board.unknown

### r180

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos` · [ScriptVideoController.list](../../apps/api/src/script-video/controller.ts)

[op403](ic.md#op403) · 已绑定成功 DTO

### r181

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId` · [ScriptVideoController.getCopy](../../apps/api/src/script-video/controller.ts)

[op405](ic.md#op405) · success: preview.nodes.metadata.unknown；success: renders.manifest.unknown

### r182

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/renders` · [ScriptVideoController.listRenders](../../apps/api/src/script-video/controller.ts)

[op412](ic.md#op412) · success: renders.manifest.unknown

### r183

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/renders/:renderId` · [ScriptVideoController.getRender](../../apps/api/src/script-video/controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r184

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/renders/:renderId/archive` · [ScriptVideoController.getArchive](../../apps/api/src/script-video/controller.ts)

[op416](ic.md#op416) · success: render.manifest.unknown

### r185

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/examples` · [ScriptVideoController.examples](../../apps/api/src/script-video/controller.ts)

[op399](ic.md#op399) · 已绑定成功 DTO

### r186

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/examples/:exampleId` · [ScriptVideoController.example](../../apps/api/src/script-video/controller.ts)

[op400](ic.md#op400) · success: example.preview.nodes.metadata.unknown

### r187

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/model-profiles` · [ScriptVideoController.modelProfiles](../../apps/api/src/script-video/controller.ts)

[op402](ic.md#op402)、[op409](ic.md#op409) · success: profiles.parameters.default.unknown

### r188

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks` · [TaskController.listTasks](../../apps/api/src/task.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r189

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks/:taskId` · [TaskController.getTask](../../apps/api/src/task.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r190

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks/:taskId/events` · [TaskController.listEvents](../../apps/api/src/task.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r191

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows` · [WorkflowController.listWorkflows](../../apps/api/src/workflows/workflow.controller.ts)

[op1061](shared.md#op1061) · 动态查询参数，未定位解析 DTO

### r192

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/:workflowId` · [WorkflowController.getWorkflow](../../apps/api/src/workflows/workflow.controller.ts)

[op1062](shared.md#op1062) · success: workflow.unknown

### r193

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/runs` · [WorkflowController.listRuns](../../apps/api/src/workflows/workflow.controller.ts)

[op1054](shared.md#op1054) · success: runs.unknown

### r194

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/runs/:runId` · [WorkflowController.getRun](../../apps/api/src/workflows/workflow.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r195

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/samples` · [WorkflowController.samples](../../apps/api/src/workflows/workflow.controller.ts)

[op1052](shared.md#op1052)、[op1053](shared.md#op1053) · success: sample.inputs.unknown

### r196

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts` · [PromptController.listPrompts](../../apps/api/src/prompt-http.controller.ts)

[op228](ic.md#op228)、[op235](ic.md#op235)、[op307](ic.md#op307)、[op1153](shared.md#op1153) · 已绑定成功 DTO

### r197

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/:promptId` · [PromptController.getPrompt](../../apps/api/src/prompt-http.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r198

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/categories` · [PromptController.listCategories](../../apps/api/src/prompt-http.controller.ts)

[op225](ic.md#op225)、[op306](ic.md#op306)、[op1150](shared.md#op1150) · 已绑定成功 DTO

### r199

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/references` · [PromptController.listReferences](../../apps/api/src/prompt-http.controller.ts)

[op233](ic.md#op233)、[op1158](shared.md#op1158) · 已绑定成功 DTO

### r200

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/references/:referenceId` · [PromptController.readReference](../../apps/api/src/prompt-http.controller.ts)

[op234](ic.md#op234)、[op1159](shared.md#op1159) · 已绑定成功 DTO

### r201

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/analyses/:analysisId` · [SpeechGatewayController.getAnalysis](../../apps/api/src/speech-gateway.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r202

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/syntheses/:synthesisId` · [SpeechGatewayController.getSynthesis](../../apps/api/src/speech-gateway.controller.ts)

[op62](ic.md#op62) · success: synthesis.parameters.unknown

### r203

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/transcriptions/:transcriptionId` · [SpeechGatewayController.getTranscription](../../apps/api/src/speech-gateway.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r204

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/templates` · [TemplateController.listTemplates](../../apps/api/src/template.controller.ts)

[op146](ic.md#op146)、[op460](cy.md#op460) · 已绑定成功 DTO

### r205

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/templates/:templateId` · [TemplateController.readTemplate](../../apps/api/src/template.controller.ts)

[op147](ic.md#op147) · 已绑定成功 DTO

### r206

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/usage/reviews` · [UsageController.listReviews](../../apps/api/src/usage.controller.ts)

[op303](ic.md#op303)、[op1028](shared.md#op1028)、[op1030](shared.md#op1030)、[op1031](shared.md#op1031) · 动态查询参数，未定位解析 DTO；success: reviews.unknown

### r207

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/usage/reviews/:reviewId` · [UsageController.getReview](../../apps/api/src/usage.controller.ts)

[op304](ic.md#op304)、[op1032](shared.md#op1032) · success: review.unknown；success: actions.unknown；success: accounts.unknown；success: totals.unknown；success: totalsByUnit.unknown；success: ledgerEntries.unknown；success: reconciliation.unknown

### r208

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/usage/summary` · [UsageController.summary](../../apps/api/src/usage.controller.ts)

[op294](ic.md#op294)、[op295](ic.md#op295)、[op1026](shared.md#op1026)、[op1183](shared.md#op1183)、[op1184](shared.md#op1184)、[op1188](shared.md#op1188) · 动态查询参数，未定位解析 DTO；success: unknown

### r209

`GET /v1/workbench/workspaces/:workspaceId/workbenches/ic/projects/:projectId/generation-history` · [GenerationHistoryController.list](../../apps/api/src/generation-history.controller.ts)

[op211](ic.md#op211)、[op212](ic.md#op212)、[op213](ic.md#op213) · 已绑定成功 DTO

### r210

`GET /v1/workspaces/:workspaceId/roles` · [RolesController.list](../../apps/api/src/access-roles.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r211

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId` · [BookController.configureBook](../../apps/api/src/book-http.controller.ts)

[op658](cy.md#op658) · success: book.unknown

### r212

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId` · [BookController.updateDraft](../../apps/api/src/book-http.controller.ts)

[op672](cy.md#op672)、[op678](cy.md#op678)、[op679](cy.md#op679) · success: book.unknown；request: fields.unknown

### r213

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId` · [CanvasController.renameCanvas](../../apps/api/src/canvas-http.controller.ts)

[op13](ic.md#op13) · request: expectedVersion.unknown

### r214

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId` · [AccessController.updateProject](../../apps/api/src/access.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r215

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId` · [AssetController.updateAsset](../../apps/api/src/asset.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r216

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects/:popostId` · [PopostController.updateProject](../../apps/api/src/popost/controller.ts)

[op344](ic.md#op344) · success: version.spec.voice.parameters.unknown；success: renders.manifest.unknown；request: spec.voice.parameters.unknown

### r217

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/proposals/:proposalId` · [ReferenceController.editProposal](../../apps/api/src/reference.controller.ts)

[op517](cy.md#op517) · success: proposal.unknown；request: changes.unknown

### r218

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId` · [RemakePlanController.updatePlan](../../apps/api/src/remake-plan/controller.ts)

[op372](ic.md#op372) · success: version.snapshot.audio.voice.parameters.unknown；success: runs.manifest.unknown；success: runs.review.dubbing.scenes.unknown；request: audio.voice.parameters.unknown

### r219

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId` · [ScriptVideoController.update](../../apps/api/src/script-video/controller.ts)

[op406](ic.md#op406) · success: preview.nodes.metadata.unknown；success: renders.manifest.unknown

### r220

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/:promptId` · [PromptController.updatePrompt](../../apps/api/src/prompt-http.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r221

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/categories/:categoryCode` · [PromptController.updateCategory](../../apps/api/src/prompt-http.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r222

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/templates/:templateId` · [TemplateController.updateTemplate](../../apps/api/src/template.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r223

`POST /api/auth/change-password` · [IdentityController.changePassword](../../apps/api/src/identity.controller.ts)

[op1019](shared.md#op1019) · 读取原始 body，未定位具名解析器

### r224

`POST /api/auth/forgot-password` · [IdentityController.forgotPassword](../../apps/api/src/identity.controller.ts)

[op1017](shared.md#op1017) · 读取原始 body，未定位具名解析器

### r225

`POST /api/auth/request-password-reset` · [IdentityController.requestPasswordReset](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r226

`POST /api/auth/reset-password` · [IdentityController.resetPassword](../../apps/api/src/identity.controller.ts)

[op1018](shared.md#op1018) · 读取原始 body，未定位具名解析器

### r227

`POST /api/auth/sign-in/email` · [IdentityController.signIn](../../apps/api/src/identity.controller.ts)

[op287](ic.md#op287)、[op1016](shared.md#op1016) · 读取原始 body，未定位具名解析器

### r228

`POST /api/auth/sign-out` · [IdentityController.signOut](../../apps/api/src/identity.controller.ts)

[op288](ic.md#op288)、[op1020](shared.md#op1020) · 已绑定成功 DTO

### r229

`POST /api/auth/sign-up` · [IdentityController.signUp](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r230

`POST /api/auth/sign-up/email` · [IdentityController.signUpEmail](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r231

`POST /v1/admin/bootstrap` · [IdentityController.bootstrapPlatformAdmin](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r232

`POST /v1/admin/bundles/:release/withdraw` · [BundleController.withdraw](../../apps/api/src/bundle.controller.ts)

[op1173](shared.md#op1173) · BundleController.withdraw 未定位静态成功体，检查动态返回或流式传输

### r233

`POST /v1/admin/bundles/preflight` · [BundleController.preflight](../../apps/api/src/bundle.controller.ts)

[op1171](shared.md#op1171) · BundleController.preflight 未定位静态成功体，检查动态返回或流式传输；读取原始 body，未定位具名解析器

### r234

`POST /v1/admin/bundles/publish` · [BundleController.publish](../../apps/api/src/bundle.controller.ts)

[op1172](shared.md#op1172) · BundleController.publish 未定位静态成功体，检查动态返回或流式传输；读取原始 body，未定位具名解析器

### r235

`POST /v1/admin/password-reset-requests/:id/approve` · [IdentityController.approveReset](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r236

`POST /v1/admin/password-reset-requests/:id/reject` · [IdentityController.rejectReset](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r237

`POST /v1/admin/platform-admins` · [IdentityController.grantPlatformAdmin](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r238

`POST /v1/admin/role-spaces` · [RolesController.create](../../apps/api/src/access-roles.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r239

`POST /v1/admin/role-spaces/lookup` · [RolesController.lookup](../../apps/api/src/access-roles.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r240

`POST /v1/admin/users` · [IdentityController.createUser](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r241

`POST /v1/mcp/canvas` · [McpCanvasController.call](../../apps/api/src/mcp-canvas.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r242

`POST /v1/platform/models/admin/credentials` · [ModelConfigController.createPlatformCredential](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r243

`POST /v1/platform/models/admin/credentials/:alias/revoke` · [ModelConfigController.revokePlatformCredential](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r244

`POST /v1/platform/models/admin/credentials/:alias/rotate` · [ModelConfigController.rotatePlatformCredential](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r245

`POST /v1/platform/models/admin/prices` · [ModelConfigController.publishEstimate](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r246

`POST /v1/platform/models/admin/profiles` · [ModelConfigController.createPlatformProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r247

`POST /v1/platform/models/admin/profiles/:profileKey/authorization` · [ModelConfigController.setPlatformAuthorization](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r248

`POST /v1/platform/models/admin/profiles/:profileKey/disable` · [ModelConfigController.disablePlatformProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r249

`POST /v1/platform/models/admin/profiles/:profileKey/enable` · [ModelConfigController.enablePlatformProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r250

`POST /v1/platform/models/admin/profiles/:profileKey/publish` · [ModelConfigController.publishPlatformProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r251

`POST /v1/platform/models/admin/profiles/:profileKey/rollback` · [ModelConfigController.rollbackPlatformProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r252

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id/analysis` · [CatalogReferenceController.analyze](../../apps/api/src/asset-catalog/reference.controller.ts)

[op1120](shared.md#op1120) · 已绑定成功 DTO

### r253

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id/collect` · [AssetCatalogController.write](../../apps/api/src/asset-catalog/controller.ts)

[op1132](shared.md#op1132) · 读取原始 body，未定位具名解析器；success: entry.id.unknown；success: entry.title.unknown；success: entry.kind.unknown；success: entry.source.unknown；success: entry.category.unknown；success: entry.content.unknown；success: entry.version.unknown；success: entry.tags.never；success: entry.sourceLabel.unknown；success: entry.contentType.{}；success: entry.description.unknown；success: entry.contentType.unknown

### r254

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id/publish` · [AssetCatalogController.write](../../apps/api/src/asset-catalog/controller.ts)

[op1130](shared.md#op1130) · 读取原始 body，未定位具名解析器；success: entry.id.unknown；success: entry.title.unknown；success: entry.kind.unknown；success: entry.source.unknown；success: entry.category.unknown；success: entry.content.unknown；success: entry.version.unknown；success: entry.tags.never；success: entry.sourceLabel.unknown；success: entry.contentType.{}；success: entry.description.unknown；success: entry.contentType.unknown

### r255

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id/read-grants` · [AssetCatalogController.write](../../apps/api/src/asset-catalog/controller.ts)

[op1133](shared.md#op1133) · 读取原始 body，未定位具名解析器；success: entry.id.unknown；success: entry.title.unknown；success: entry.kind.unknown；success: entry.source.unknown；success: entry.category.unknown；success: entry.content.unknown；success: entry.version.unknown；success: entry.tags.never；success: entry.sourceLabel.unknown；success: entry.contentType.{}；success: entry.description.unknown；success: entry.contentType.unknown

### r256

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id/remove` · [AssetCatalogController.write](../../apps/api/src/asset-catalog/controller.ts)

[op1124](shared.md#op1124) · 读取原始 body，未定位具名解析器；success: entry.id.unknown；success: entry.title.unknown；success: entry.kind.unknown；success: entry.source.unknown；success: entry.category.unknown；success: entry.content.unknown；success: entry.version.unknown；success: entry.tags.never；success: entry.sourceLabel.unknown；success: entry.contentType.{}；success: entry.description.unknown；success: entry.contentType.unknown

### r257

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id/select` · [AssetCatalogController.write](../../apps/api/src/asset-catalog/controller.ts)

[op1125](shared.md#op1125) · 读取原始 body，未定位具名解析器；success: entry.id.unknown；success: entry.title.unknown；success: entry.kind.unknown；success: entry.source.unknown；success: entry.category.unknown；success: entry.content.unknown；success: entry.version.unknown；success: entry.tags.never；success: entry.sourceLabel.unknown；success: entry.contentType.{}；success: entry.description.unknown；success: entry.contentType.unknown

### r258

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id/withdraw` · [AssetCatalogController.write](../../apps/api/src/asset-catalog/controller.ts)

[op1131](shared.md#op1131) · 读取原始 body，未定位具名解析器；success: entry.id.unknown；success: entry.title.unknown；success: entry.kind.unknown；success: entry.source.unknown；success: entry.category.unknown；success: entry.content.unknown；success: entry.version.unknown；success: entry.tags.never；success: entry.sourceLabel.unknown；success: entry.contentType.{}；success: entry.description.unknown；success: entry.contentType.unknown

### r259

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/entries` · [AssetCatalogController.write](../../apps/api/src/asset-catalog/controller.ts)

[op1123](shared.md#op1123) · 读取原始 body，未定位具名解析器；success: entry.id.unknown；success: entry.title.unknown；success: entry.kind.unknown；success: entry.source.unknown；success: entry.category.unknown；success: entry.content.unknown；success: entry.version.unknown；success: entry.tags.never；success: entry.sourceLabel.unknown；success: entry.contentType.{}；success: entry.description.unknown；success: entry.contentType.unknown

### r260

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/references` · [CatalogReferenceController.create](../../apps/api/src/asset-catalog/reference.controller.ts)

[op1118](shared.md#op1118) · 读取原始 body，未定位具名解析器

### r261

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books` · [BookController.importBook](../../apps/api/src/book-http.controller.ts)

[op657](cy.md#op657) · 读取原始 body，未定位具名解析器；success: book.unknown

### r262

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/batch` · [BookController.creationBatch](../../apps/api/src/book-http.controller.ts)

[op710](cy.md#op710)、[op711](cy.md#op711) · success: book.unknown；success: creations.unknown；success: batch.unknown；request: items.request.original.unknown

### r263

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/batch/pair` · [BookController.creationBatchPair](../../apps/api/src/book-http.controller.ts)

[op744](cy.md#op744) · 已绑定成功 DTO

### r264

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/batches/:batchId/cancel-pending` · [BookController.creationBatchCancel](../../apps/api/src/book-http.controller.ts)

[op739](cy.md#op739) · 读取原始 body，未定位具名解析器；success: batch.unknown

### r265

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/batches/:batchId/retry` · [BookController.creationBatchRetry](../../apps/api/src/book-http.controller.ts)

[op742](cy.md#op742) · 读取原始 body，未定位具名解析器；success: book.unknown；success: creations.unknown；success: batch.unknown

### r266

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/runs/:runId/confirm` · [BookController.creationConfirm](../../apps/api/src/book-http.controller.ts)

[op709](cy.md#op709) · success: book.unknown；success: creation.unknown

### r267

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/runs/:runId/remove` · [BookController.creationRemove](../../apps/api/src/book-http.controller.ts)

[op638](cy.md#op638) · 读取原始 body，未定位具名解析器

### r268

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/runs/:runId/stop` · [BookController.creationStop](../../apps/api/src/book-http.controller.ts)

[op740](cy.md#op740) · 读取原始 body，未定位具名解析器

### r269

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/sound-catalog/refresh` · [BookController.creationSoundCatalogRefresh](../../apps/api/src/book-http.controller.ts)

[op703](cy.md#op703) · 已绑定成功 DTO

### r270

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId/approve` · [BookController.approveDraft](../../apps/api/src/book-http.controller.ts)

[op686](cy.md#op686) · success: book.unknown；request: option.unknown

### r271

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId/audio` · [BookController.uploadAudio](../../apps/api/src/book-http.controller.ts)

[op680](cy.md#op680) · 读取原始 body，未定位具名解析器；success: book.unknown

### r272

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId/creation` · [BookController.creationCreate](../../apps/api/src/book-http.controller.ts)

[op707](cy.md#op707)、[op708](cy.md#op708) · 读取原始 body，未定位具名解析器；success: book.unknown；success: creation.unknown

### r273

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId/creation/plan` · [BookController.creationPlan](../../apps/api/src/book-http.controller.ts)

[op705](cy.md#op705)、[op706](cy.md#op706) · 读取原始 body，未定位具名解析器；success: plan.unknown

### r274

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId/final` · [BookController.finalizeDraft](../../apps/api/src/book-http.controller.ts)

[op687](cy.md#op687) · BookController.finalizeDraft 未定位静态成功体，检查动态返回或流式传输；读取原始 body，未定位具名解析器

### r275

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId/layouts` · [BookController.generateLayouts](../../apps/api/src/book-http.controller.ts)

[op682](cy.md#op682) · BookController.generateLayouts 未定位静态成功体，检查动态返回或流式传输；读取原始 body，未定位具名解析器

### r276

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId/lock` · [BookController.lockDraft](../../apps/api/src/book-http.controller.ts)

[op681](cy.md#op681) · BookController.lockDraft 未定位静态成功体，检查动态返回或流式传输；读取原始 body，未定位具名解析器

### r277

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId/one-click` · [BookController.oneClickDraft](../../apps/api/src/book-http.controller.ts)

[op690](cy.md#op690) · success: book.unknown

### r278

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/ideas` · [BookController.generateIdeas](../../apps/api/src/book-http.controller.ts)

[op675](cy.md#op675)、[op676](cy.md#op676) · success: book.unknown

### r279

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/ideas/:ideaId/select` · [BookController.selectIdea](../../apps/api/src/book-http.controller.ts)

[op677](cy.md#op677) · success: book.unknown

### r280

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/references` · [BookController.registerReference](../../apps/api/src/book-http.controller.ts)

[op674](cy.md#op674) · success: book.unknown

### r281

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/settings` · [BookController.updateBookSettings](../../apps/api/src/book-http.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r282

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/bundles/:id/copy` · [BundleController.copy](../../apps/api/src/bundle.controller.ts)

[op283](ic.md#op283)、[op868](jm.md#op868)、[op1162](shared.md#op1162)、[op1163](shared.md#op1163) · BundleController.copy 未定位静态成功体，检查动态返回或流式传输；读取原始 body，未定位具名解析器

### r283

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/bundles/:id/save` · [BundleController.save](../../apps/api/src/bundle.controller.ts)

[op284](ic.md#op284)、[op1164](shared.md#op1164)、[op1165](shared.md#op1165) · BundleController.save 未定位静态成功体，检查动态返回或流式传输；读取原始 body，未定位具名解析器

### r284

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases` · [CanvasController.createCanvas](../../apps/api/src/canvas-http.controller.ts)

[op9](ic.md#op9)、[op10](ic.md#op10)、[op240](ic.md#op240) · request: name.unknown；request: document.unknown

### r285

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/changes/:changeId/confirm` · [CanvasAssistantController.confirmChange](../../apps/api/src/canvas-assistant-http.controller.ts)

[op249](ic.md#op249) · 已绑定成功 DTO

### r286

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/changes/:changeId/reject` · [CanvasAssistantController.rejectChange](../../apps/api/src/canvas-assistant-http.controller.ts)

[op250](ic.md#op250) · 已绑定成功 DTO

### r287

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/changes/:changeId/undo` · [CanvasAssistantController.undoChange](../../apps/api/src/canvas-assistant-http.controller.ts)

[op251](ic.md#op251) · 已绑定成功 DTO

### r288

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/grants` · [CanvasAssistantController.createGrant](../../apps/api/src/canvas-assistant-http.controller.ts)

[op243](ic.md#op243) · 已绑定成功 DTO

### r289

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/grants/:grantId/revoke` · [CanvasAssistantController.revokeGrant](../../apps/api/src/canvas-assistant-http.controller.ts)

[op244](ic.md#op244) · 已绑定成功 DTO

### r290

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/history` · [CanvasAssistantController.history](../../apps/api/src/canvas-assistant-http.controller.ts)

[op253](ic.md#op253) · 读取原始 body，未定位具名解析器

### r291

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/media/confirm` · [CanvasAssistantController.confirmMedia](../../apps/api/src/canvas-assistant-http.controller.ts)

[op256](ic.md#op256) · success: __@iterator@475.() => ArrayIterator<number>；success: result.unknown；success: turns.question.unknown；success: turns.tool.result.unknown；request: options.unknown

### r292

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/media/file` · [CanvasAssistantController.fileMedia](../../apps/api/src/canvas-assistant-http.controller.ts)

[op266](ic.md#op266) · success: __@iterator@475.() => ArrayIterator<number>；success: result.unknown；success: turns.question.unknown；success: turns.tool.result.unknown；request: options.unknown

### r293

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/media/history` · [CanvasAssistantController.historyMedia](../../apps/api/src/canvas-assistant-http.controller.ts)

[op255](ic.md#op255) · success: __@iterator@475.() => ArrayIterator<number>；success: result.unknown；success: turns.question.unknown；success: turns.tool.result.unknown；request: options.unknown

### r294

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/media/reject` · [CanvasAssistantController.rejectMedia](../../apps/api/src/canvas-assistant-http.controller.ts)

[op257](ic.md#op257) · success: __@iterator@475.() => ArrayIterator<number>；success: result.unknown；success: turns.question.unknown；success: turns.tool.result.unknown；request: options.unknown

### r295

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/media/result` · [CanvasAssistantController.resultMedia](../../apps/api/src/canvas-assistant-http.controller.ts)

[op265](ic.md#op265) · success: __@iterator@475.() => ArrayIterator<number>；success: result.unknown；success: turns.question.unknown；success: turns.tool.result.unknown；request: options.unknown

### r296

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/run` · [CanvasAssistantController.run](../../apps/api/src/canvas-assistant-http.controller.ts)

[op245](ic.md#op245)、[op246](ic.md#op246) · CanvasAssistantController.run 未定位静态成功体，检查动态返回或流式传输；request: parameters.unknown

### r297

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/copy` · [CanvasController.copyCanvas](../../apps/api/src/canvas-http.controller.ts)

[op11](ic.md#op11) · request: expectedVersion.unknown

### r298

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/media/derive` · [CanvasController.deriveCanvasMedia](../../apps/api/src/canvas-http.controller.ts)

[op42](ic.md#op42)、[op43](ic.md#op43) · 已绑定成功 DTO

### r299

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/media/frame` · [CanvasController.captureCanvasFrame](../../apps/api/src/canvas-http.controller.ts)

[op41](ic.md#op41) · request: expectedVersion.unknown

### r300

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/media/png` · [CanvasController.savePng](../../apps/api/src/canvas-http.controller.ts)

[op50](ic.md#op50)、[op51](ic.md#op51) · 读取原始 body，未定位具名解析器；query: then.<TResult1 = { expectedVersion: number; source: string | undefined; items: { width: number; height: number; pixels: number; stride: number; bytes: Buffer<ArrayBufferLike>; sha2；query: catch.<TResult = never>(onrejected?: ((reason: any) => TResult | PromiseLike<TResult>) | null | undefined) => Promise<TResult | { expectedVersion: number; source: string | undefine；query: finally.(onfinally?: (() => void) | null | undefined) => Promise<{ expectedVersion: number; source: string | undefined; items: { width: number; height: number; pixels: number; stri

### r301

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/node-media` · [CanvasController.editNodeMedia](../../apps/api/src/canvas-http.controller.ts)

[op58](ic.md#op58) · 读取原始 body，未定位具名解析器

### r302

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/node-orders` · [CanvasController.nodeOrders](../../apps/api/src/canvas-http.controller.ts)

[op57](ic.md#op57) · 读取原始 body，未定位具名解析器

### r303

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/archive/import` · [CanvasController.importCanvasArchive](../../apps/api/src/canvas-http.controller.ts)

[op20](ic.md#op20) · request: archive.__@iterator@475.() => ArrayIterator<number>

### r304

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/clipboard/copy` · [CanvasController.copyCanvasClipboard](../../apps/api/src/canvas-http.controller.ts)

[op38](ic.md#op38) · success: clipboard.expiresAt.toString.() => string

### r305

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/clipboard/paste` · [CanvasController.pasteCanvasClipboard](../../apps/api/src/canvas-http.controller.ts)

[op39](ic.md#op39) · 已绑定成功 DTO

### r306

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/export` · [CanvasController.exportCanvasPackage](../../apps/api/src/canvas-http.controller.ts)

[op14](ic.md#op14) · request: projectIds.unknown

### r307

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/import` · [CanvasController.importCanvasPackage](../../apps/api/src/canvas-http.controller.ts)

[op15](ic.md#op15) · request: package.unknown

### r308

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/evaluations/batches` · [AgentEvaluationController.createBatch](../../apps/api/src/agent-evaluation/controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r309

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/evaluations/batches/:batchId/export` · [AgentEvaluationController.exportBatch](../../apps/api/src/agent-evaluation/controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r310

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/evaluations/batches/:batchId/records/:recordId/review` · [AgentEvaluationController.reviewRecord](../../apps/api/src/agent-evaluation/controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r311

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/evaluations/batches/:batchId/run` · [AgentEvaluationController.runBatch](../../apps/api/src/agent-evaluation/controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r312

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/extensions/invoke` · [ExtensionsController.invoke](../../apps/api/src/extensions/extensions.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r313

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/extensions/locks/upgrade` · [ExtensionsController.upgradeLock](../../apps/api/src/extensions/extensions.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r314

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/entries` · [GalleryController.createEntry](../../apps/api/src/gallery.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r315

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/projects/:projectId/history-clips` · [GalleryController.createClip](../../apps/api/src/gallery.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r316

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/projects/:projectId/history-clips/:clipId/delete` · [GalleryController.deleteClip](../../apps/api/src/gallery.controller.ts)

[op648](cy.md#op648)、[op1105](shared.md#op1105) · 已绑定成功 DTO

### r317

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/projects/:projectId/history-clips/:clipId/restore` · [GalleryController.restoreClip](../../apps/api/src/gallery.controller.ts)

[op649](cy.md#op649)、[op1106](shared.md#op1106) · 已绑定成功 DTO

### r318

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/projects/:projectId/tasks` · [GalleryController.createTask](../../apps/api/src/gallery.controller.ts)

[op651](cy.md#op651)、[op1108](shared.md#op1108) · 已绑定成功 DTO

### r319

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/templates` · [GalleryController.createTemplate](../../apps/api/src/gallery.controller.ts)

[op644](cy.md#op644)、[op653](cy.md#op653)、[op673](cy.md#op673)、[op1101](shared.md#op1101) · 读取原始 body，未定位具名解析器

### r320

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/templates/:templateId/retire` · [GalleryController.retireTemplate](../../apps/api/src/gallery.controller.ts)

[op646](cy.md#op646)、[op1103](shared.md#op1103) · 已绑定成功 DTO

### r321

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/templates/:templateId/update` · [GalleryController.updateTemplate](../../apps/api/src/gallery.controller.ts)

[op645](cy.md#op645)、[op1102](shared.md#op1102) · 已绑定成功 DTO

### r322

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/imports/confirm` · [ImportsController.confirm](../../apps/api/src/imports.controller.ts)

[op1235](shared.md#op1235) · success: imports.unknown；request: archive.__@iterator@475.() => ArrayIterator<number>

### r323

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/imports/preflight` · [ImportsController.preflight](../../apps/api/src/imports.controller.ts)

[op1234](shared.md#op1234) · request: archive.__@iterator@475.() => ArrayIterator<number>

### r324

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library` · [JmController.createLibrary](../../apps/api/src/jm.controller.ts)

[op785](jm.md#op785) · 已绑定成功 DTO

### r325

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/:libraryId/delete` · [JmController.deleteLibrary](../../apps/api/src/jm.controller.ts)

[op789](jm.md#op789) · 已绑定成功 DTO

### r326

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/:libraryId/media/:role/read-grants` · [JmController.issueLibraryReadGrant](../../apps/api/src/jm.controller.ts)

[op791](jm.md#op791) · 已绑定成功 DTO

### r327

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/:libraryId/rename` · [JmController.renameLibrary](../../apps/api/src/jm.controller.ts)

[op786](jm.md#op786) · 已绑定成功 DTO

### r328

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/:libraryId/restore` · [JmController.restoreLibrary](../../apps/api/src/jm.controller.ts)

[op790](jm.md#op790) · 已绑定成功 DTO

### r329

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/:libraryId/uploads` · [JmController.createUpload](../../apps/api/src/jm.controller.ts)

[op797](jm.md#op797) · 已绑定成功 DTO

### r330

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/:libraryId/uploads/:uploadId/complete` · [JmController.completeUpload](../../apps/api/src/jm.controller.ts)

[op799](jm.md#op799) · 已绑定成功 DTO

### r331

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/:libraryId/uploads/:uploadId/grant` · [JmController.renewUploadGrant](../../apps/api/src/jm.controller.ts)

[op798](jm.md#op798) · 已绑定成功 DTO

### r332

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/default` · [JmController.setDefaultLibrary](../../apps/api/src/jm.controller.ts)

[op787](jm.md#op787)、[op788](jm.md#op788) · 已绑定成功 DTO

### r333

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/credentials` · [ModelConfigController.createCredential](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r334

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/credentials/:alias/revoke` · [ModelConfigController.revokeCredential](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r335

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/credentials/:alias/rotate` · [ModelConfigController.rotateCredential](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r336

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles` · [ModelConfigController.createProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r337

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles/:profileKey/authorization` · [ModelConfigController.setAuthorization](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r338

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles/:profileKey/disable` · [ModelConfigController.disableProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r339

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles/:profileKey/enable` · [ModelConfigController.enableProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r340

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles/:profileKey/publish` · [ModelConfigController.publishProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r341

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles/:profileKey/rollback` · [ModelConfigController.rollbackProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r342

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/invocations` · [ProjectGenerationController.submitInvocation](../../apps/api/src/model-gateway.controller.ts)

[op59](ic.md#op59)、[op1039](shared.md#op1039)、[op1040](shared.md#op1040) · success: invocation.parameters.unknown；success: invocation.output.unknown；request: parameters.unknown；request: input.responseFormat.schema.unknown

### r343

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/invocations/:invocationId/cancel` · [ProjectGenerationController.cancelInvocation](../../apps/api/src/model-gateway.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r344

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/invocations/stream` · [ProjectGenerationController.streamInvocation](../../apps/api/src/model-gateway.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r345

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/selections/:purpose/reset` · [ModelSelectionController.resetSelection](../../apps/api/src/model-selection.controller.ts)

[op299](ic.md#op299)、[op1046](shared.md#op1046)、[op1047](shared.md#op1047) · 读取原始 body，未定位具名解析器

### r346

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/entries` · [PersonalAssetsController.createEntry](../../apps/api/src/personal-assets/controller.ts)

[op131](ic.md#op131)、[op236](ic.md#op236)、[op272](ic.md#op272)、[op1137](shared.md#op1137) · success: entry.metadata.unknown；request: metadata.unknown

### r347

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/entries/:entryId/delete` · [PersonalAssetsController.deleteEntry](../../apps/api/src/personal-assets/controller.ts)

[op140](ic.md#op140)、[op274](ic.md#op274)、[op1139](shared.md#op1139) · request: never

### r348

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/entries/:entryId/read-grants` · [PersonalAssetsController.readGrant](../../apps/api/src/personal-assets/controller.ts)

[op281](ic.md#op281)、[op282](ic.md#op282)、[op320](ic.md#op320)、[op1144](shared.md#op1144)、[op1146](shared.md#op1146) · 已绑定成功 DTO

### r349

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/entries/:entryId/references` · [PersonalAssetsController.createReference](../../apps/api/src/personal-assets/controller.ts)

[op277](ic.md#op277)、[op1142](shared.md#op1142) · 已绑定成功 DTO

### r350

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/entries/:entryId/references/:referenceId/delete` · [PersonalAssetsController.deleteReference](../../apps/api/src/personal-assets/controller.ts)

[op278](ic.md#op278)、[op1143](shared.md#op1143) · request: never

### r351

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/entries/:entryId/update` · [PersonalAssetsController.updateEntry](../../apps/api/src/personal-assets/controller.ts)

[op139](ic.md#op139)、[op273](ic.md#op273)、[op1138](shared.md#op1138) · success: entry.metadata.unknown；request: metadata.unknown

### r352

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/export` · [PersonalAssetsController.exportPackage](../../apps/api/src/personal-assets/controller.ts)

[op280](ic.md#op280)、[op1145](shared.md#op1145) · success: package.assets.unknown

### r353

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/import` · [PersonalAssetsController.importPackage](../../apps/api/src/personal-assets/controller.ts)

[op279](ic.md#op279)、[op1136](shared.md#op1136) · success: entries.metadata.unknown；request: archive.__@iterator@475.() => ArrayIterator<number>

### r354

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/reconcile` · [PersonalAssetsController.reconcile](../../apps/api/src/personal-assets/controller.ts)

[op276](ic.md#op276)、[op1141](shared.md#op1141) · request: never

### r355

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/sync` · [PersonalAssetsController.sync](../../apps/api/src/personal-assets/controller.ts)

[op275](ic.md#op275)、[op1140](shared.md#op1140) · success: entries.metadata.unknown；request: edits.patch.metadata.unknown

### r356

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects` · [AccessController.createProject](../../apps/api/src/access.controller.ts)

[op1002](shared.md#op1002)、[op1004](shared.md#op1004)、[op1005](shared.md#op1005) · 已绑定成功 DTO

### r357

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/renders/:renderId/verify` · [AnimationController.verifyRender](../../apps/api/src/animation-http.controller.ts)

[op468](cy.md#op468) · 已绑定成功 DTO

### r358

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/snapshots` · [AnimationController.createSnapshot](../../apps/api/src/animation-http.controller.ts)

[op463](cy.md#op463) · success: snapshot.unknown

### r359

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/snapshots/:snapshotId/preview` · [AnimationController.renderPreview](../../apps/api/src/animation-http.controller.ts)

[op465](cy.md#op465) · success: render.unknown

### r360

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/snapshots/:snapshotId/render` · [AnimationController.renderFinal](../../apps/api/src/animation-http.controller.ts)

[op466](cy.md#op466) · success: render.unknown

### r361

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/spoken/prepare` · [AnimationController.prepareSpoken](../../apps/api/src/animation-http.controller.ts)

[op473](cy.md#op473)、[op475](cy.md#op475) · success: analysis.unknown

### r362

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/references` · [AssetController.attachReference](../../apps/api/src/asset.controller.ts)

[op54](ic.md#op54) · success: reference.unknown

### r363

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/references/:referenceId/reconcile` · [AssetController.reconcileReference](../../apps/api/src/asset.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r364

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/replace` · [AssetController.replaceAsset](../../apps/api/src/asset.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r365

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/versions/:versionId/preview` · [AssetController.ensurePreviewProxy](../../apps/api/src/asset.controller.ts)

[op396](ic.md#op396)、[op434](cy.md#op434)、[op1066](shared.md#op1066) · success: unknown

### r366

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/versions/:versionId/preview/cleanup` · [AssetController.cleanupPreviewProxy](../../apps/api/src/asset.controller.ts)

[op1074](shared.md#op1074) · success: cleanup.unknown

### r367

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/versions/:versionId/preview/lease/release` · [AssetController.releasePreviewLease](../../apps/api/src/asset.controller.ts)

[op397](ic.md#op397)、[op1073](shared.md#op1073) · 已绑定成功 DTO

### r368

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/versions/:versionId/preview/map` · [AssetController.mapPreviewTime](../../apps/api/src/asset.controller.ts)

[op1072](shared.md#op1072) · 动态 HTTP 状态 apps/api/src/asset-preview.ops.ts:99；success: unknown

### r369

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/versions/:versionId/read-grants` · [AssetController.issueReadGrant](../../apps/api/src/asset.controller.ts)

[op172](ic.md#op172)、[op199](ic.md#op199)、[op201](ic.md#op201)、[op223](ic.md#op223)、[op317](ic.md#op317)、[op326](ic.md#op326)、[op330](ic.md#op330)、[op394](ic.md#op394)、[op430](cy.md#op430)、[op436](cy.md#op436)、[op456](cy.md#op456)、[op504](cy.md#op504)、[op530](cy.md#op530)、[op552](cy.md#op552)、[op1068](shared.md#op1068) · 已绑定成功 DTO

### r370

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/reconcile` · [AssetController.reconcileOutbox](../../apps/api/src/asset.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r371

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/uploads` · [AssetController.createUpload](../../apps/api/src/asset.controller.ts)

[op177](ic.md#op177)、[op188](ic.md#op188)、[op327](ic.md#op327)、[op332](ic.md#op332)、[op356](ic.md#op356)、[op480](cy.md#op480)、[op487](cy.md#op487)、[op500](cy.md#op500)、[op527](cy.md#op527)、[op585](cy.md#op585)、[op611](cy.md#op611)、[op613](cy.md#op613)、[op615](cy.md#op615)、[op695](cy.md#op695)、[op697](cy.md#op697)、[op735](cy.md#op735)、[op1126](shared.md#op1126) · success: upload.unknown

### r372

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/uploads/:uploadId/complete` · [AssetController.completeUpload](../../apps/api/src/asset.controller.ts)

[op179](ic.md#op179)、[op328](ic.md#op328)、[op333](ic.md#op333)、[op357](ic.md#op357)、[op481](cy.md#op481)、[op488](cy.md#op488)、[op501](cy.md#op501)、[op528](cy.md#op528)、[op592](cy.md#op592)、[op612](cy.md#op612)、[op614](cy.md#op614)、[op616](cy.md#op616)、[op696](cy.md#op696)、[op698](cy.md#op698)、[op736](cy.md#op736)、[op1129](shared.md#op1129) · success: asset.unknown；success: version.unknown；success: reference.unknown

### r373

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/uploads/:uploadId/grant` · [AssetController.renewUploadGrant](../../apps/api/src/asset.controller.ts)

[op178](ic.md#op178)、[op588](cy.md#op588)、[op1128](shared.md#op1128) · success: upload.unknown

### r374

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries` · [DeliveryController.createArchive](../../apps/api/src/delivery.controller.ts)

[op1088](shared.md#op1088) · request: items.content.__@iterator@475.() => ArrayIterator<number>

### r375

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries/:archiveId/items/:itemId/download-grants` · [DeliveryController.issueDownloadGrant](../../apps/api/src/delivery.controller.ts)

[op1090](shared.md#op1090)、[op1091](shared.md#op1091)、[op1092](shared.md#op1092) · 已绑定成功 DTO

### r376

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries/:archiveId/items/:itemId/download-grants/:grantId/renew` · [DeliveryController.renewDownloadGrant](../../apps/api/src/delivery.controller.ts)

[op1093](shared.md#op1093)、[op1094](shared.md#op1094) · 已绑定成功 DTO

### r377

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries/:archiveId/retry` · [DeliveryController.retryArchive](../../apps/api/src/delivery.controller.ts)

[op1089](shared.md#op1089) · 已绑定成功 DTO

### r378

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/depth-jobs` · [DepthController.submit](../../apps/api/src/depth.controller.ts)

[op387](ic.md#op387) · success: job.parameters.unknown；success: job.writeback.unknown；request: request.parameters.unknown；request: requestJson.unknown

### r379

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/depth-jobs/:jobId/cancel` · [DepthController.cancel](../../apps/api/src/depth.controller.ts)

[op390](ic.md#op390) · success: job.parameters.unknown；success: job.writeback.unknown

### r380

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/depth-jobs/:jobId/reconcile` · [DepthController.reconcile](../../apps/api/src/depth.controller.ts)

[op389](ic.md#op389) · success: job.parameters.unknown；success: job.writeback.unknown

### r381

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts` · [DraftController.createDraft](../../apps/api/src/draft.controller.ts)

[op1078](shared.md#op1078) · success: draft.unknown

### r382

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts/:draftId/authorization` · [DraftController.reauthorize](../../apps/api/src/draft.controller.ts)

[op1081](shared.md#op1081) · success: draft.unknown

### r383

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts/:draftId/download-grants` · [DraftController.downloadGrant](../../apps/api/src/draft.controller.ts)

[op1085](shared.md#op1085) · 已绑定成功 DTO

### r384

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts/:draftId/playback-grants` · [DraftController.playbackGrant](../../apps/api/src/draft.controller.ts)

[op1084](shared.md#op1084) · 已绑定成功 DTO

### r385

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts/:draftId/publish` · [DraftController.publish](../../apps/api/src/draft.controller.ts)

[op1082](shared.md#op1082) · success: draft.unknown

### r386

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts/:draftId/reconcile` · [DraftController.reconcile](../../apps/api/src/draft.controller.ts)

[op1080](shared.md#op1080) · success: draft.unknown

### r387

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts/:draftId/render-requests` · [DraftController.render](../../apps/api/src/draft.controller.ts)

[op1083](shared.md#op1083) · 已绑定成功 DTO

### r388

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts/:draftId/versions` · [DraftController.saveVersion](../../apps/api/src/draft.controller.ts)

[op1079](shared.md#op1079) · success: draft.unknown

### r389

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/exports` · [EditorDeliveryController.createExport](../../apps/api/src/editor-delivery.controller.ts)

[op439](cy.md#op439)、[op440](cy.md#op440) · 已绑定成功 DTO

### r390

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/exports/:exportId/items/:itemId/retry` · [EditorDeliveryController.retryExportItem](../../apps/api/src/editor-delivery.controller.ts)

[op749](cy.md#op749) · request: never

### r391

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/handoffs` · [EditorDeliveryController.createHandoff](../../apps/api/src/editor-delivery.controller.ts)

[op747](cy.md#op747) · 已绑定成功 DTO

### r392

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/init` · [EditorController.initEditor](../../apps/api/src/editor-http.controller.ts)

[op425](cy.md#op425) · 已绑定成功 DTO

### r393

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/pause-trim/analyses` · [EditorController.createPauseTrimAnalysis](../../apps/api/src/editor-http.controller.ts)

[op428](cy.md#op428) · 读取原始 body，未定位具名解析器；success: analysis.evidence.speechRate.unknown

### r394

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/revisions` · [EditorController.saveRevision](../../apps/api/src/editor-http.controller.ts)

[op426](cy.md#op426)、[op427](cy.md#op427)、[op474](cy.md#op474) · 已绑定成功 DTO

### r395

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/sound/exports/:exportId/verify` · [SoundController.verifyExport](../../apps/api/src/sound-http.controller.ts)

[op730](cy.md#op730) · 已绑定成功 DTO

### r396

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/sound/revisions` · [SoundController.save](../../apps/api/src/sound-http.controller.ts)

[op725](cy.md#op725)、[op726](cy.md#op726) · 读取原始 body，未定位具名解析器

### r397

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/sound/revisions/:revision/exports` · [SoundController.exportRevision](../../apps/api/src/sound-http.controller.ts)

[op727](cy.md#op727)、[op728](cy.md#op728) · 已绑定成功 DTO

### r398

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits` · [EditApprovalController.create](../../apps/api/src/edit-approval.controller.ts)

[op538](cy.md#op538) · success: unknown

### r399

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/annotations` · [EditRevisionController.createAnnotation](../../apps/api/src/edit-revision.controller.ts)

[op563](cy.md#op563) · 读取原始 body，未定位具名解析器；success: unknown

### r400

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/annotations/:annotationId/attachments/:attachmentId/remove` · [EditRevisionController.removeAttachment](../../apps/api/src/edit-revision.controller.ts)

[op564](cy.md#op564) · success: unknown

### r401

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/approvals` · [EditApprovalController.approvals](../../apps/api/src/edit-approval.controller.ts)

[op542](cy.md#op542)、[op543](cy.md#op543)、[op544](cy.md#op544) · success: unknown

### r402

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/layout-preview` · [EditRevisionController.layoutPreview](../../apps/api/src/edit-revision.controller.ts)

[op554](cy.md#op554)、[op557](cy.md#op557)、[op559](cy.md#op559)、[op569](cy.md#op569) · 读取原始 body，未定位具名解析器

### r403

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/patches/:patchId/apply` · [EditRevisionController.applyPatch](../../apps/api/src/edit-revision.controller.ts)

[op566](cy.md#op566) · 读取原始 body，未定位具名解析器；success: unknown

### r404

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/patches/:patchId/reject` · [EditRevisionController.rejectPatch](../../apps/api/src/edit-revision.controller.ts)

[op567](cy.md#op567) · 读取原始 body，未定位具名解析器；success: unknown

### r405

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/patches/generate` · [EditRevisionController.generatePatch](../../apps/api/src/edit-revision.controller.ts)

[op565](cy.md#op565)、[op574](cy.md#op574) · 读取原始 body，未定位具名解析器；success: unknown

### r406

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/pause` · [EditApprovalController.pause](../../apps/api/src/edit-approval.controller.ts)

[op620](cy.md#op620) · success: unknown

### r407

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/rechoose` · [EditApprovalController.rechoose](../../apps/api/src/edit-approval.controller.ts)

[op545](cy.md#op545) · success: unknown

### r408

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/remove` · [EditApprovalController.remove](../../apps/api/src/edit-approval.controller.ts)

[op548](cy.md#op548) · 读取原始 body，未定位具名解析器

### r409

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/resume` · [EditApprovalController.resume](../../apps/api/src/edit-approval.controller.ts)

[op621](cy.md#op621) · 已绑定成功 DTO

### r410

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/revise` · [EditApprovalController.revise](../../apps/api/src/edit-approval.controller.ts)

[op547](cy.md#op547) · success: unknown

### r411

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/revisions/undo` · [EditRevisionController.undoRevision](../../apps/api/src/edit-revision.controller.ts)

[op568](cy.md#op568) · 读取原始 body，未定位具名解析器；success: unknown

### r412

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/revoke` · [EditApprovalController.revoke](../../apps/api/src/edit-approval.controller.ts)

[op546](cy.md#op546) · success: unknown

### r413

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/executor/jobs` · [ExecutorController.createJob](../../apps/api/src/executor.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r414

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/executor/jobs/:jobId/cancel` · [ExecutorController.cancelJob](../../apps/api/src/executor.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r415

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/executor/jobs/:jobId/complete` · [ExecutorController.completeJob](../../apps/api/src/executor.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r416

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/executor/jobs/:jobId/start` · [ExecutorController.startJob](../../apps/api/src/executor.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r417

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs` · [FrameJobController.createFrameJob](../../apps/api/src/frame-job.controller.ts)

[op575](cy.md#op575)、[op597](cy.md#op597) · success: job.output.unknown；success: job.error.unknown

### r418

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/authorization` · [FrameJobController.renewFrameJob](../../apps/api/src/frame-job.controller.ts)

[op602](cy.md#op602) · 读取原始 body，未定位具名解析器；success: job.output.unknown；success: job.error.unknown

### r419

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/cancel` · [FrameJobController.cancelFrameJob](../../apps/api/src/frame-job.controller.ts)

[op603](cy.md#op603) · success: job.output.unknown；success: job.error.unknown

### r420

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/preview-links` · [FrameStudioController.issuePreviewLink](../../apps/api/src/frame-studio.controller.ts)

[op607](cy.md#op607) · 已绑定成功 DTO

### r421

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/preview-links/refresh` · [FrameStudioController.refreshPreviewLink](../../apps/api/src/frame-studio.controller.ts)

[op608](cy.md#op608) · 已绑定成功 DTO

### r422

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/preview-revoke` · [FrameStudioController.revokePreviewLink](../../apps/api/src/frame-studio.controller.ts)

[op609](cy.md#op609) · 已绑定成功 DTO

### r423

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/reconcile` · [FrameJobController.reconcileFrameJob](../../apps/api/src/frame-job.controller.ts)

[op579](cy.md#op579)、[op580](cy.md#op580)、[op581](cy.md#op581)、[op598](cy.md#op598) · success: job.output.unknown；success: job.error.unknown

### r424

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/retry` · [FrameJobController.retryFrameJob](../../apps/api/src/frame-job.controller.ts)

[op604](cy.md#op604) · 读取原始 body，未定位具名解析器；success: job.output.unknown；success: job.error.unknown

### r425

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/source-readiness` · [FrameStudioController.sourceReadiness](../../apps/api/src/frame-studio.controller.ts)

[op593](cy.md#op593)、[op594](cy.md#op594)、[op595](cy.md#op595) · 已绑定成功 DTO

### r426

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/:historyId/access` · [ProjectHistoryController.createAccess](../../apps/api/src/project-history.controller.ts)

[op632](cy.md#op632)、[op633](cy.md#op633) · success: access.unknown

### r427

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/:historyId/recycle` · [ProjectHistoryController.recycle](../../apps/api/src/project-history.controller.ts)

[op634](cy.md#op634) · success: history.unknown

### r428

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/:historyId/references` · [ProjectHistoryController.createReference](../../apps/api/src/project-history.controller.ts)

[op636](cy.md#op636) · success: reference.unknown

### r429

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/:historyId/references/:referenceId/release` · [ProjectHistoryController.releaseReference](../../apps/api/src/project-history.controller.ts)

[op637](cy.md#op637) · success: reference.unknown

### r430

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/:historyId/restore` · [ProjectHistoryController.restore](../../apps/api/src/project-history.controller.ts)

[op635](cy.md#op635) · success: history.unknown

### r431

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/maintenance/purge` · [ProjectHistoryController.purge](../../apps/api/src/project-history.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r432

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/tasks/:kind/:id/:action` · [ProjectHistoryController.changeTask](../../apps/api/src/project-history.controller.ts)

[op623](cy.md#op623)、[op624](cy.md#op624)、[op625](cy.md#op625)、[op626](cy.md#op626)、[op627](cy.md#op627)、[op628](cy.md#op628) · 读取原始 body，未定位具名解析器；success: updatedAt.toString.() => string

### r433

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/analyze` · [HypitController.analyze](../../apps/api/src/hypit-remake/controller.ts)

[op322](ic.md#op322) · 已绑定成功 DTO

### r434

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/builds` · [HypitRunsController.submit](../../apps/api/src/hypit-runs/controller.ts)

[op261](ic.md#op261) · 读取原始 body，未定位具名解析器

### r435

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/builds/:runId/cancel` · [HypitRunsController.cancel](../../apps/api/src/hypit-runs/controller.ts)

[op262](ic.md#op262) · 读取原始 body，未定位具名解析器

### r436

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/builds/:runId/transfer` · [HypitRunsController.transfer](../../apps/api/src/hypit-runs/controller.ts)

[op263](ic.md#op263) · 读取原始 body，未定位具名解析器

### r437

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/builds/prepare` · [HypitRunsController.prepare](../../apps/api/src/hypit-runs/controller.ts)

[op258](ic.md#op258) · 已绑定成功 DTO

### r438

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/canvas` · [HypitController.canvas](../../apps/api/src/hypit-remake/controller.ts)

[op323](ic.md#op323) · request: name.unknown；request: document.unknown；request: expectedVersion.unknown

### r439

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/import` · [HypitController.importVideo](../../apps/api/src/hypit-remake/controller.ts)

[op319](ic.md#op319) · 已绑定成功 DTO

### r440

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/bindings` · [ImageWorkflowController.bindConfigNode](../../apps/api/src/image-workflow.controller.ts)

[op151](ic.md#op151) · success: binding.config.parameters.unknown

### r441

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/drafts` · [ImageWorkflowController.draft](../../apps/api/src/image-workflow.controller.ts)

[op159](ic.md#op159)、[op160](ic.md#op160) · 读取原始 body，未定位具名解析器；success: template.snapshot.variables.label.{}

### r442

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/runs` · [ImageWorkflowController.createRun](../../apps/api/src/image-workflow.controller.ts)

[op153](ic.md#op153)、[op164](ic.md#op164) · 读取原始 body，未定位具名解析器；success: run.config.parameters.unknown；success: run.items.parameters.unknown；success: run.items.result.generation.unknown

### r443

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/runs/:runId/items/:itemId/cancel` · [ImageWorkflowController.cancelItem](../../apps/api/src/image-workflow.controller.ts)

[op157](ic.md#op157) · success: run.config.parameters.unknown；success: run.items.parameters.unknown；success: run.items.result.generation.unknown

### r444

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/runs/:runId/items/:itemId/check` · [ImageWorkflowController.checkItem](../../apps/api/src/image-workflow.controller.ts)

[op156](ic.md#op156) · success: run.config.parameters.unknown；success: run.items.parameters.unknown；success: run.items.result.generation.unknown

### r445

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/runs/:runId/items/:itemId/retry` · [ImageWorkflowController.retryItem](../../apps/api/src/image-workflow.controller.ts)

[op158](ic.md#op158) · success: run.config.parameters.unknown；success: run.items.parameters.unknown；success: run.items.result.generation.unknown

### r446

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/runs/:runId/refresh` · [ImageWorkflowController.refreshRun](../../apps/api/src/image-workflow.controller.ts)

[op155](ic.md#op155) · success: run.config.parameters.unknown；success: run.items.parameters.unknown；success: run.items.result.generation.unknown

### r447

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/runs/preview` · [ImageWorkflowController.previewRun](../../apps/api/src/image-workflow.controller.ts)

[op154](ic.md#op154)、[op163](ic.md#op163) · 读取原始 body，未定位具名解析器；success: run.config.parameters.unknown；success: run.items.parameters.unknown；success: run.items.result.generation.unknown

### r448

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks` · [JmController.createTask](../../apps/api/src/jm.controller.ts)

[op767](jm.md#op767)、[op768](jm.md#op768)、[op769](jm.md#op769)、[op770](jm.md#op770)、[op771](jm.md#op771) · request: tourSettingsRaw.unknown

### r449

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/apply-library` · [JmController.applyLibrary](../../apps/api/src/jm.controller.ts)

[op776](jm.md#op776)、[op777](jm.md#op777)、[op778](jm.md#op778)、[op779](jm.md#op779) · 已绑定成功 DTO

### r450

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/benchmark/read-grants` · [JmController.issueBenchmarkReadGrant](../../apps/api/src/jm.controller.ts)

[op825](jm.md#op825) · 已绑定成功 DTO

### r451

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/benchmark/uploads` · [JmController.createBenchmarkUpload](../../apps/api/src/jm.controller.ts)

[op818](jm.md#op818) · 已绑定成功 DTO

### r452

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/benchmark/uploads/:uploadId/complete` · [JmController.completeBenchmarkUpload](../../apps/api/src/jm.controller.ts)

[op820](jm.md#op820) · 已绑定成功 DTO

### r453

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/benchmark/uploads/:uploadId/grant` · [JmController.renewBenchmarkUpload](../../apps/api/src/jm.controller.ts)

[op819](jm.md#op819) · 已绑定成功 DTO

### r454

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/budget/requests/:requestId/mark-review` · [JmBudgetController.markBudgetReview](../../apps/api/src/jm-budget.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r455

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/budget/requests/:requestId/release` · [JmBudgetController.releaseBudget](../../apps/api/src/jm-budget.controller.ts)

[op907](jm.md#op907) · 已绑定成功 DTO

### r456

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/budget/requests/:requestId/reverse` · [JmBudgetController.reverseBudget](../../apps/api/src/jm-budget.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r457

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/budget/requests/:requestId/settle` · [JmBudgetController.settleBudget](../../apps/api/src/jm-budget.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r458

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/budget/reserve` · [JmBudgetController.reserveBudget](../../apps/api/src/jm-budget.controller.ts)

[op906](jm.md#op906) · 已绑定成功 DTO

### r459

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/calibrate` · [JmController.calibratePace](../../apps/api/src/jm.controller.ts)

[op835](jm.md#op835) · 已绑定成功 DTO

### r460

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/copy-appearance` · [JmReferenceController.copyAppearance](../../apps/api/src/jm-reference.controller.ts)

[op895](jm.md#op895) · 已绑定成功 DTO

### r461

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/delete` · [JmController.deleteTask](../../apps/api/src/jm.controller.ts)

[op993](jm.md#op993) · 已绑定成功 DTO

### r462

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/draft` · [JmRoundController.saveDraft](../../apps/api/src/jm-round.controller.ts)

[op977](jm.md#op977)、[op978](jm.md#op978) · 已绑定成功 DTO

### r463

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/final-compositions` · [JmFinalCompositionController.composeFinalVideo](../../apps/api/src/jm-final-composition.controller.ts)

[op965](jm.md#op965) · 已绑定成功 DTO

### r464

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/final-compositions/:compositionId/read-grants` · [JmFinalCompositionController.issueFinalCompositionReadGrant](../../apps/api/src/jm-final-composition.controller.ts)

[op966](jm.md#op966)、[op968](jm.md#op968)、[op969](jm.md#op969)、[op970](jm.md#op970)、[op971](jm.md#op971) · 已绑定成功 DTO

### r465

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/first-segment/complete` · [JmController.completeFirstSegmentUpload](../../apps/api/src/jm.controller.ts)

[op844](jm.md#op844)、[op845](jm.md#op845) · 已绑定成功 DTO

### r466

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/first-segment/uploads` · [JmController.createFirstSegmentUpload](../../apps/api/src/jm.controller.ts)

[op843](jm.md#op843) · 已绑定成功 DTO

### r467

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/generate` · [JmController.generateTask](../../apps/api/src/jm.controller.ts)

[op914](jm.md#op914)、[op915](jm.md#op915) · success: model.parameters.default.unknown

### r468

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/generation/refresh` · [JmGenerationController.refreshGeneration](../../apps/api/src/jm-generation.controller.ts)

[op931](jm.md#op931) · 已绑定成功 DTO

### r469

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/generation/remake` · [JmGenerationController.remakeGeneration](../../apps/api/src/jm-generation.controller.ts)

[op937](jm.md#op937)、[op940](jm.md#op940) · 已绑定成功 DTO

### r470

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/generation/replace` · [JmGenerationController.replaceGeneration](../../apps/api/src/jm-generation.controller.ts)

[op918](jm.md#op918)、[op921](jm.md#op921) · 已绑定成功 DTO

### r471

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/generation/stop` · [JmGenerationController.stopGeneration](../../apps/api/src/jm-generation.controller.ts)

[op932](jm.md#op932) · 已绑定成功 DTO

### r472

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/generation/submit` · [JmGenerationController.submitGeneration](../../apps/api/src/jm-generation.controller.ts)

[op917](jm.md#op917)、[op919](jm.md#op919)、[op920](jm.md#op920)、[op925](jm.md#op925)、[op926](jm.md#op926)、[op927](jm.md#op927) · 已绑定成功 DTO

### r473

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/media/:role/read-grants` · [JmController.issueTaskReadGrant](../../apps/api/src/jm.controller.ts)

[op794](jm.md#op794) · 已绑定成功 DTO

### r474

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/pace-measurements` · [JmController.measurePace](../../apps/api/src/jm.controller.ts)

[op834](jm.md#op834) · 已绑定成功 DTO

### r475

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/plan` · [JmController.planTask](../../apps/api/src/jm.controller.ts)

[op836](jm.md#op836) · 已绑定成功 DTO

### r476

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/purge` · [JmController.purgeTask](../../apps/api/src/jm.controller.ts)

[op995](jm.md#op995) · 已绑定成功 DTO

### r477

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/references/:role/attach` · [JmReferenceController.attachReference](../../apps/api/src/jm-reference.controller.ts)

[op886](jm.md#op886) · 已绑定成功 DTO

### r478

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/references/:role/read-grants` · [JmReferenceController.issueReferenceReadGrant](../../apps/api/src/jm-reference.controller.ts)

[op889](jm.md#op889) · 已绑定成功 DTO

### r479

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/references/:role/remove` · [JmReferenceController.removeReference](../../apps/api/src/jm-reference.controller.ts)

[op887](jm.md#op887) · 已绑定成功 DTO

### r480

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/references/:role/uploads` · [JmReferenceController.createReferenceUpload](../../apps/api/src/jm-reference.controller.ts)

[op878](jm.md#op878)、[op879](jm.md#op879) · 读取原始 body，未定位具名解析器；success: upload.unknown

### r481

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/references/:role/uploads/:uploadId/complete` · [JmReferenceController.completeReferenceUpload](../../apps/api/src/jm-reference.controller.ts)

[op884](jm.md#op884)、[op885](jm.md#op885) · 已绑定成功 DTO

### r482

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/references/reconfirm` · [JmReferenceController.reconfirmReferences](../../apps/api/src/jm-reference.controller.ts)

[op888](jm.md#op888) · 已绑定成功 DTO

### r483

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/restart` · [JmRoundController.restart](../../apps/api/src/jm-round.controller.ts)

[op979](jm.md#op979) · 已绑定成功 DTO

### r484

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/restore` · [JmController.restoreTask](../../apps/api/src/jm.controller.ts)

[op994](jm.md#op994) · 已绑定成功 DTO

### r485

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/rounds/:roundKey/read-grants` · [JmRoundController.issueRoundReadGrant](../../apps/api/src/jm-round.controller.ts)

[op982](jm.md#op982)、[op983](jm.md#op983) · 已绑定成功 DTO

### r486

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/save-as-template` · [JmRoundController.saveAsTemplate](../../apps/api/src/jm-round.controller.ts)

[op986](jm.md#op986)、[op987](jm.md#op987) · 已绑定成功 DTO

### r487

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segment-reviews/gate` · [JmSegmentReviewController.gateSegmentReviews](../../apps/api/src/jm-segment-review.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r488

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segments/:index/confirm` · [JmSegmentReviewController.confirmSegment](../../apps/api/src/jm-segment-review.controller.ts)

[op950](jm.md#op950) · 已绑定成功 DTO

### r489

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segments/:index/read-grants` · [JmSegmentReviewController.issueSegmentReadGrant](../../apps/api/src/jm-segment-review.controller.ts)

[op922](jm.md#op922)、[op933](jm.md#op933)、[op952](jm.md#op952)、[op954](jm.md#op954) · 已绑定成功 DTO

### r490

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segments/:index/restore` · [JmSegmentReviewController.restoreSegmentVersion](../../apps/api/src/jm-segment-review.controller.ts)

[op951](jm.md#op951) · 已绑定成功 DTO

### r491

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segments/:index/review` · [JmSegmentReviewController.startSegmentReview](../../apps/api/src/jm-segment-review.controller.ts)

[op948](jm.md#op948)、[op949](jm.md#op949) · 已绑定成功 DTO

### r492

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segments/:index/uploads` · [JmSegmentReviewController.createSegmentUpload](../../apps/api/src/jm-segment-review.controller.ts)

[op945](jm.md#op945) · 已绑定成功 DTO

### r493

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segments/:index/uploads/:uploadId/complete` · [JmSegmentReviewController.completeSegmentUpload](../../apps/api/src/jm-segment-review.controller.ts)

[op947](jm.md#op947) · 已绑定成功 DTO

### r494

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segments/:index/uploads/:uploadId/grant` · [JmSegmentReviewController.renewSegmentUpload](../../apps/api/src/jm-segment-review.controller.ts)

[op946](jm.md#op946) · 已绑定成功 DTO

### r495

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/tail-frame` · [JmController.extractTailFrame](../../apps/api/src/jm.controller.ts)

[op846](jm.md#op846)、[op847](jm.md#op847) · 已绑定成功 DTO

### r496

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/tail-frame/read-grant` · [JmController.issueTailFrameReadGrant](../../apps/api/src/jm.controller.ts)

[op848](jm.md#op848) · 已绑定成功 DTO

### r497

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/tour/optimize` · [JmController.optimizeTourPending](../../apps/api/src/jm.controller.ts)

[op862](jm.md#op862)、[op876](jm.md#op876) · 已绑定成功 DTO

### r498

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/transcribe` · [JmController.transcribeTask](../../apps/api/src/jm.controller.ts)

[op823](jm.md#op823) · 已绑定成功 DTO

### r499

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/transcription/punctuation-preview` · [JmController.previewPunctuation](../../apps/api/src/jm.controller.ts)

[op824](jm.md#op824) · 读取原始 body，未定位具名解析器

### r500

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/wardrobe/extract` · [JmReferenceController.extractWardrobe](../../apps/api/src/jm-reference.controller.ts)

[op892](jm.md#op892) · 已绑定成功 DTO

### r501

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/wardrobe/read-grants` · [JmReferenceController.issueWardrobeReadGrant](../../apps/api/src/jm-reference.controller.ts)

[op893](jm.md#op893) · 已绑定成功 DTO

### r502

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/library/items` · [LibraryController.uploadItem](../../apps/api/src/library-http.controller.ts)

[op446](cy.md#op446)、[op1113](shared.md#op1113) · 读取原始 body，未定位具名解析器

### r503

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/library/selection/compare` · [LibraryController.compareSelection](../../apps/api/src/library-http.controller.ts)

[op445](cy.md#op445)、[op1112](shared.md#op1112) · 已绑定成功 DTO

### r504

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/library/selection/jobs/:jobId/cancel` · [LibraryController.cancelJob](../../apps/api/src/library-http.controller.ts)

[op450](cy.md#op450)、[op1117](shared.md#op1117) · 已绑定成功 DTO

### r505

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/library/selection/jobs/:jobId/commit` · [LibraryController.commitJob](../../apps/api/src/library-http.controller.ts)

[op449](cy.md#op449)、[op1116](shared.md#op1116) · 已绑定成功 DTO

### r506

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/library/selection/prepare` · [LibraryController.prepareSelection](../../apps/api/src/library-http.controller.ts)

[op448](cy.md#op448)、[op1115](shared.md#op1115) · success: shots.never

### r507

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/manuscripts/analyze` · [ManuscriptController.analyze](../../apps/api/src/manuscript-http.controller.ts)

[op718](cy.md#op718) · 已绑定成功 DTO

### r508

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/manuscripts/init` · [ManuscriptController.initManuscript](../../apps/api/src/manuscript-http.controller.ts)

[op719](cy.md#op719) · 已绑定成功 DTO

### r509

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/manuscripts/revisions` · [ManuscriptController.saveRevision](../../apps/api/src/manuscript-http.controller.ts)

[op720](cy.md#op720) · 已绑定成功 DTO

### r510

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/depth` · [ProjectGenerationController.depthProjectSample](../../apps/api/src/model-gateway.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r511

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate` · [ProjectGenerationController.generateProjectArtifacts](../../apps/api/src/video-order.controller.ts)

[op5](ic.md#op5)、[op64](ic.md#op64)、[op71](ic.md#op71)、[op75](ic.md#op75)、[op88](ic.md#op88)、[op91](ic.md#op91)、[op168](ic.md#op168)、[op193](ic.md#op193)、[op208](ic.md#op208)、[op314](ic.md#op314) · success: invocation.unknown；success: invocation.parameters.unknown；success: invocation.output.unknown；request: parameters.unknown

### r512

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate/preflight` · [ProjectGenerationController.preflightProjectGeneration](../../apps/api/src/model-gateway.controller.ts)

[op4](ic.md#op4)、[op63](ic.md#op63)、[op70](ic.md#op70)、[op192](ic.md#op192)、[op207](ic.md#op207) · success: preflight.parameters.unknown；request: parameters.unknown

### r513

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate/recover` · [ProjectGenerationController.recoverImage](../../apps/api/src/model-gateway.controller.ts)

[op79](ic.md#op79)、[op170](ic.md#op170) · success: invocation.parameters.unknown；success: invocation.output.unknown；request: parameters.unknown

### r514

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate/video/cancel` · [ProjectGenerationController.cancel](../../apps/api/src/video-order.controller.ts)

[op196](ic.md#op196) · 读取原始 body，未定位具名解析器；success: invocation.unknown

### r515

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate/video/collect` · [ProjectGenerationController.collect](../../apps/api/src/video-order.controller.ts)

[op66](ic.md#op66)、[op90](ic.md#op90)、[op195](ic.md#op195)、[op205](ic.md#op205)、[op316](ic.md#op316) · 读取原始 body，未定位具名解析器；success: invocation.unknown

### r516

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate/video/quote` · [ProjectGenerationController.quote](../../apps/api/src/video-order.controller.ts)

[op69](ic.md#op69)、[op81](ic.md#op81)、[op203](ic.md#op203)、[op209](ic.md#op209)、[op329](ic.md#op329) · 读取原始 body，未定位具名解析器；success: invocation.unknown

### r517

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate/video/recover` · [ProjectGenerationController.recover](../../apps/api/src/video-order.controller.ts)

[op68](ic.md#op68)、[op89](ic.md#op89)、[op194](ic.md#op194)、[op206](ic.md#op206)、[op315](ic.md#op315) · 读取原始 body，未定位具名解析器；success: invocation.unknown

### r518

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/ocr` · [ProjectGenerationController.ocrProjectSample](../../apps/api/src/model-gateway.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r519

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/vision` · [ProjectGenerationController.visionProjectSample](../../apps/api/src/model-gateway.controller.ts)

[op77](ic.md#op77) · 读取原始 body，未定位具名解析器；success: invocation.parameters.unknown；success: invocation.output.unknown

### r520

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/vision/recover` · [ProjectGenerationController.recoverVision](../../apps/api/src/model-gateway.controller.ts)

[op78](ic.md#op78) · 读取原始 body，未定位具名解析器；success: invocation.parameters.unknown；success: invocation.output.unknown

### r521

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects` · [PopostController.createProject](../../apps/api/src/popost/controller.ts)

[op343](ic.md#op343)、[op354](ic.md#op354) · success: version.spec.voice.parameters.unknown；success: renders.manifest.unknown；request: spec.voice.parameters.unknown

### r522

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects/:popostId/previews` · [PopostController.createPreview](../../apps/api/src/popost/controller.ts)

[op345](ic.md#op345) · success: render.manifest.unknown

### r523

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects/:popostId/renders` · [PopostController.createRender](../../apps/api/src/popost/controller.ts)

[op346](ic.md#op346) · success: render.manifest.unknown

### r524

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects/:popostId/renders/:renderId/download-grants` · [PopostController.downloadGrant](../../apps/api/src/popost/controller.ts)

[op348](ic.md#op348) · request: never

### r525

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects/:popostId/renders/:renderId/retry` · [PopostController.retryRender](../../apps/api/src/popost/controller.ts)

[op347](ic.md#op347) · success: render.manifest.unknown；request: never

### r526

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/analyses` · [ReferenceController.analyze](../../apps/api/src/reference.controller.ts)

[op513](cy.md#op513) · success: analysis.unknown

### r527

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/analyses/:analysisId/proposals` · [ReferenceController.createProposal](../../apps/api/src/reference.controller.ts)

[op515](cy.md#op515) · success: proposal.unknown；request: parameters.unknown

### r528

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/layout-proposals` · [ReferenceController.createLayoutProposal](../../apps/api/src/reference.controller.ts)

[op516](cy.md#op516) · success: proposal.unknown

### r529

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/proposals/:proposalId/activate` · [ReferenceController.activateProposal](../../apps/api/src/reference.controller.ts)

[op518](cy.md#op518) · success: proposal.unknown

### r530

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/vision` · [ReferenceController.vision](../../apps/api/src/reference.controller.ts)

[op522](cy.md#op522) · 读取原始 body，未定位具名解析器

### r531

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans` · [RemakePlanController.createPlan](../../apps/api/src/remake-plan/controller.ts)

[op371](ic.md#op371) · success: version.snapshot.audio.voice.parameters.unknown；success: runs.manifest.unknown；success: runs.review.dubbing.scenes.unknown；request: speechOptions.unknown

### r532

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/analysis/cancel` · [RemakePlanController.cancelAnalysis](../../apps/api/src/remake-plan/controller.ts)

[op375](ic.md#op375) · success: version.snapshot.audio.voice.parameters.unknown；success: runs.manifest.unknown；success: runs.review.dubbing.scenes.unknown；request: never

### r533

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/analysis/reconcile` · [RemakePlanController.reconcileAnalysis](../../apps/api/src/remake-plan/controller.ts)

[op374](ic.md#op374) · success: version.snapshot.audio.voice.parameters.unknown；success: runs.manifest.unknown；success: runs.review.dubbing.scenes.unknown；request: never

### r534

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/analyze` · [RemakePlanController.reanalyze](../../apps/api/src/remake-plan/controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r535

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/exports` · [RemakePlanController.createExport](../../apps/api/src/remake-plan/controller.ts)

[op377](ic.md#op377) · success: run.manifest.unknown；success: run.review.dubbing.scenes.unknown

### r536

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/previews` · [RemakePlanController.createPreview](../../apps/api/src/remake-plan/controller.ts)

[op376](ic.md#op376) · success: run.manifest.unknown；success: run.review.dubbing.scenes.unknown

### r537

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/runs/:runId/cancel` · [RemakePlanController.cancelRun](../../apps/api/src/remake-plan/controller.ts)

[op378](ic.md#op378) · success: run.manifest.unknown；success: run.review.dubbing.scenes.unknown；request: never

### r538

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/runs/:runId/download-grants` · [RemakePlanController.downloadGrant](../../apps/api/src/remake-plan/controller.ts)

[op380](ic.md#op380) · request: never

### r539

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/runs/:runId/recover` · [RemakePlanController.recoverRun](../../apps/api/src/remake-plan/controller.ts)

[op379](ic.md#op379) · success: run.manifest.unknown；success: run.review.dubbing.scenes.unknown；request: never

### r540

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/shots/:shotIndex/review` · [RemakePlanController.reviewShot](../../apps/api/src/remake-plan/controller.ts)

[op373](ic.md#op373) · success: version.snapshot.audio.voice.parameters.unknown；success: runs.manifest.unknown；success: runs.review.dubbing.scenes.unknown

### r541

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-references` · [RemakeController.importReference](../../apps/api/src/remake.controller.ts)

[op362](ic.md#op362)、[op366](ic.md#op366) · success: reference.unknown

### r542

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-references/:referenceId/frames` · [RemakeController.createFrame](../../apps/api/src/remake.controller.ts)

[op364](ic.md#op364) · success: frame.unknown

### r543

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-references/:referenceId/frames/:frameId/reconcile` · [RemakeController.reconcileFrame](../../apps/api/src/remake.controller.ts)

[op365](ic.md#op365) · success: frame.unknown

### r544

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/render-sandbox/ast-check` · [RenderSandboxController.checkFragment](../../apps/api/src/render-sandbox.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r545

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/render-sandbox/preflight` · [RenderSandboxController.preflightRecipe](../../apps/api/src/render-sandbox.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r546

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/scripts` · [ScriptPairingController.addScript](../../apps/api/src/script-pairing-http.controller.ts)

[op491](cy.md#op491) · success: board.unknown

### r547

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/scripts/:scriptId/remove` · [ScriptPairingController.removeScript](../../apps/api/src/script-pairing-http.controller.ts)

[op493](cy.md#op493) · success: board.unknown

### r548

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/scripts/:scriptId/rename` · [ScriptPairingController.renameScript](../../apps/api/src/script-pairing-http.controller.ts)

[op492](cy.md#op492) · success: board.unknown

### r549

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/videos` · [ScriptPairingController.addVideo](../../apps/api/src/script-pairing-http.controller.ts)

[op490](cy.md#op490) · success: board.unknown

### r550

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/videos/:videoId/choice` · [ScriptPairingController.setChoice](../../apps/api/src/script-pairing-http.controller.ts)

[op494](cy.md#op494) · success: board.unknown

### r551

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/videos/:videoId/draft/corrections` · [ScriptPairingController.saveCorrections](../../apps/api/src/script-pairing-http.controller.ts)

[op498](cy.md#op498) · success: board.unknown

### r552

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/videos/:videoId/draft/refresh` · [ScriptPairingController.refreshDraft](../../apps/api/src/script-pairing-http.controller.ts)

[op497](cy.md#op497) · success: board.unknown

### r553

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/videos/:videoId/manuscript` · [ScriptPairingController.saveManuscript](../../apps/api/src/script-pairing-http.controller.ts)

[op495](cy.md#op495) · success: board.unknown

### r554

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/videos/:videoId/transcriptions` · [ScriptPairingController.transcribe](../../apps/api/src/script-pairing-http.controller.ts)

[op496](cy.md#op496) · ScriptPairingController.transcribe 未定位静态成功体，检查动态返回或流式传输；request: model.parameters.unknown

### r555

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos` · [ScriptVideoController.create](../../apps/api/src/script-video/controller.ts)

[op404](ic.md#op404)、[op419](ic.md#op419) · success: preview.nodes.metadata.unknown；success: renders.manifest.unknown

### r556

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/renders` · [ScriptVideoController.createRender](../../apps/api/src/script-video/controller.ts)

[op413](ic.md#op413) · success: render.manifest.unknown

### r557

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/renders/:renderId/archive` · [ScriptVideoController.createArchive](../../apps/api/src/script-video/controller.ts)

[op415](ic.md#op415) · success: render.manifest.unknown

### r558

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/renders/:renderId/archive/download-grants` · [ScriptVideoController.downloadGrant](../../apps/api/src/script-video/controller.ts)

[op418](ic.md#op418) · 动态 HTTP 状态 apps/api/src/script-video/archives.service.ts:164；ScriptVideoController.downloadGrant 未定位静态成功体，检查动态返回或流式传输；读取原始 body，未定位具名解析器

### r559

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/renders/:renderId/archive/retry` · [ScriptVideoController.retryArchive](../../apps/api/src/script-video/controller.ts)

[op417](ic.md#op417) · 读取原始 body，未定位具名解析器；success: render.manifest.unknown

### r560

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/renders/:renderId/retry` · [ScriptVideoController.retryRender](../../apps/api/src/script-video/controller.ts)

[op414](ic.md#op414) · success: render.manifest.unknown

### r561

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/tasks/retry` · [ScriptVideoController.retryTasks](../../apps/api/src/script-video/controller.ts)

[op408](ic.md#op408)、[op410](ic.md#op410)、[op411](ic.md#op411) · 读取原始 body，未定位具名解析器；success: preview.nodes.metadata.unknown；success: renders.manifest.unknown

### r562

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/tasks/stop` · [ScriptVideoController.stopTasks](../../apps/api/src/script-video/controller.ts)

[op407](ic.md#op407) · success: preview.nodes.metadata.unknown；success: renders.manifest.unknown

### r563

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/preview` · [ScriptVideoController.preview](../../apps/api/src/script-video/controller.ts)

[op401](ic.md#op401) · success: preview.nodes.metadata.unknown

### r564

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks` · [TaskController.createTask](../../apps/api/src/task.controller.ts)

[op1180](shared.md#op1180) · success: task.output.unknown；success: task.error.unknown

### r565

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks/:taskId/approve` · [TaskController.approveTask](../../apps/api/src/task.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r566

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks/:taskId/authorization` · [TaskController.updateAuthorization](../../apps/api/src/task.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r567

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks/:taskId/cancel` · [TaskController.cancelTask](../../apps/api/src/task.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r568

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks/:taskId/reconcile` · [TaskController.reconcileTask](../../apps/api/src/task.controller.ts)

[op1182](shared.md#op1182) · success: task.output.unknown；success: task.error.unknown

### r569

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows` · [WorkflowController.createWorkflow](../../apps/api/src/workflows/workflow.controller.ts)

[op1055](shared.md#op1055)、[op1063](shared.md#op1063) · success: workflow.unknown；request: name.unknown

### r570

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/:workflowId/runs` · [WorkflowController.createRun](../../apps/api/src/workflows/workflow.controller.ts)

[op1056](shared.md#op1056)、[op1057](shared.md#op1057) · success: run.unknown；request: {}

### r571

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/:workflowId/versions` · [WorkflowController.updateWorkflow](../../apps/api/src/workflows/workflow.controller.ts)

[op1064](shared.md#op1064) · success: workflow.unknown；request: definition.unknown

### r572

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/runs/:runId/advance` · [WorkflowController.advanceRun](../../apps/api/src/workflows/workflow.controller.ts)

[op1058](shared.md#op1058) · success: run.unknown

### r573

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/runs/:runId/resume` · [WorkflowController.resumeRun](../../apps/api/src/workflows/workflow.controller.ts)

[op1059](shared.md#op1059) · success: run.unknown

### r574

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/runs/:runId/steps/:stepId/decision` · [WorkflowController.decideStep](../../apps/api/src/workflows/workflow.controller.ts)

[op1060](shared.md#op1060) · 读取原始 body，未定位具名解析器；success: run.unknown

### r575

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts` · [PromptController.createPrompt](../../apps/api/src/prompt-http.controller.ts)

[op229](ic.md#op229)、[op1154](shared.md#op1154) · 已绑定成功 DTO

### r576

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/:promptId/delete` · [PromptController.deletePromptAlias](../../apps/api/src/prompt-http.controller.ts)

[op231](ic.md#op231)、[op1156](shared.md#op1156) · 已绑定成功 DTO

### r577

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/:promptId/references` · [PromptController.createReference](../../apps/api/src/prompt-http.controller.ts)

[op232](ic.md#op232)、[op1157](shared.md#op1157) · 已绑定成功 DTO

### r578

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/:promptId/update` · [PromptController.updatePromptAlias](../../apps/api/src/prompt-http.controller.ts)

[op230](ic.md#op230)、[op1155](shared.md#op1155) · 已绑定成功 DTO

### r579

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/categories` · [PromptController.createCategory](../../apps/api/src/prompt-http.controller.ts)

[op226](ic.md#op226)、[op1151](shared.md#op1151) · 已绑定成功 DTO

### r580

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/categories/:categoryCode/sync` · [PromptController.syncCategory](../../apps/api/src/prompt-http.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r581

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/categories/:categoryCode/update` · [PromptController.updateCategoryAlias](../../apps/api/src/prompt-http.controller.ts)

[op227](ic.md#op227)、[op1152](shared.md#op1152) · 已绑定成功 DTO

### r582

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/analyses` · [SpeechGatewayController.submitAnalysis](../../apps/api/src/speech-gateway.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r583

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/analyses/:analysisId/cancel` · [SpeechGatewayController.cancelAnalysis](../../apps/api/src/speech-gateway.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r584

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/syntheses` · [SpeechGatewayController.submitSynthesis](../../apps/api/src/speech-gateway.controller.ts)

[op61](ic.md#op61) · success: synthesis.parameters.unknown；request: model.parameters.unknown

### r585

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/transcriptions` · [SpeechGatewayController.submitTranscription](../../apps/api/src/speech-gateway.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r586

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/transcriptions/:transcriptionId/cancel` · [SpeechGatewayController.cancelTranscription](../../apps/api/src/speech-gateway.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r587

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/templates` · [TemplateController.createTemplate](../../apps/api/src/template.controller.ts)

[op161](ic.md#op161)、[op470](cy.md#op470) · 已绑定成功 DTO

### r588

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/templates/:templateId/copy` · [TemplateController.copyTemplate](../../apps/api/src/template.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r589

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/templates/:templateId/retire` · [TemplateController.retireTemplate](../../apps/api/src/template.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r590

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/usage/pricing-rules` · [UsageController.createPricingRule](../../apps/api/src/usage.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r591

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/usage/reversals` · [UsageController.reverseReservation](../../apps/api/src/usage.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r592

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/usage/reviews/:reviewId/actions` · [UsageController.applyReviewAction](../../apps/api/src/usage.controller.ts)

[op305](ic.md#op305)、[op1033](shared.md#op1033)、[op1185](shared.md#op1185)、[op1186](shared.md#op1186)、[op1187](shared.md#op1187) · success: action.unknown；success: review.unknown；success: accounts.unknown；success: totals.unknown；success: totalsByUnit.unknown；success: ledgerEntries.unknown；success: reconciliation.unknown

### r593

`POST /v1/workbench/workspaces/:workspaceId/workbenches/ic/canvas-library/:canvasId/nodes/:nodeId` · [CanvasLibraryController.save](../../apps/api/src/canvas-library/controller.ts)

[op56](ic.md#op56) · 读取原始 body，未定位具名解析器

### r594

`POST /v1/workbench/workspaces/:workspaceId/workbenches/ic/projects/:projectId/generation-history` · [GenerationHistoryController.change](../../apps/api/src/generation-history.controller.ts)

[op217](ic.md#op217)、[op218](ic.md#op218)、[op219](ic.md#op219)、[op220](ic.md#op220) · 已绑定成功 DTO

### r595

`POST /v1/workbench/workspaces/:workspaceId/workbenches/ic/projects/:projectId/generation-history/visibility` · [GenerationHistoryController.visibility](../../apps/api/src/generation-history.controller.ts)

[op215](ic.md#op215)、[op222](ic.md#op222) · 已绑定成功 DTO

### r596

`POST /v1/workbench/workspaces/:workspaceId/workbenches/ic/projects/:projectId/speech/voice-clones/:action` · [SpeechGatewayController.voiceClone](../../apps/api/src/speech-gateway.controller.ts)

[op117](ic.md#op117)、[op118](ic.md#op118)、[op119](ic.md#op119)、[op120](ic.md#op120)、[op121](ic.md#op121)、[op122](ic.md#op122) · 读取原始 body，未定位具名解析器；动态查询参数，未定位解析 DTO；success: synthesis.parameters.unknown

### r597

`POST /v1/workspaces/:workspaceId/roles/assign` · [RolesController.assign](../../apps/api/src/access-roles.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r598

`POST /v1/workspaces/:workspaceId/roles/opening` · [RolesController.opening](../../apps/api/src/access-roles.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r599

`PUT /v1/platform/models/admin/profiles/:profileKey` · [ModelConfigController.updatePlatformDraft](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r600

`PUT /v1/workbench/workspaces/:workspaceId/admin/settings` · [AdminConsoleController.updateSettings](../../apps/api/src/admin-console.controller.ts)

[op291](ic.md#op291)、[op1023](shared.md#op1023) · 已绑定成功 DTO

### r601

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/document` · [CanvasController.saveCanvasDocument](../../apps/api/src/canvas-http.controller.ts)

[op3](ic.md#op3)、[op22](ic.md#op22)、[op49](ic.md#op49)、[op74](ic.md#op74)、[op76](ic.md#op76)、[op93](ic.md#op93)、[op94](ic.md#op94)、[op137](ic.md#op137) · request: expectedVersion.unknown；request: document.unknown

### r602

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles/:profileKey` · [ModelConfigController.updateDraft](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由

### r603

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/selections/:purpose` · [ModelSelectionController.upsertSelection](../../apps/api/src/model-selection.controller.ts)

[op298](ic.md#op298)、[op1044](shared.md#op1044)、[op1045](shared.md#op1045) · success: selection.defaultParameters.unknown；request: defaultParameters.unknown

### r604

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/system-prompts` · [ModelSelectionController.saveSystemPrompts](../../apps/api/src/model-selection.controller.ts)

[op301](ic.md#op301)、[op1050](shared.md#op1050) · 读取原始 body，未定位具名解析器

### r605

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId` · [JmController.updateTask](../../apps/api/src/jm.controller.ts)

[op772](jm.md#op772)、[op773](jm.md#op773)、[op774](jm.md#op774)、[op775](jm.md#op775)、[op905](jm.md#op905) · request: promptEdits.unknown；request: tourSettingsRaw.unknown

### r606

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/budget` · [JmBudgetController.updateTaskBudget](../../apps/api/src/jm-budget.controller.ts)

[op903](jm.md#op903)、[op904](jm.md#op904) · 已绑定成功 DTO

### r607

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/prompts` · [JmController.savePrompts](../../apps/api/src/jm.controller.ts)

[op841](jm.md#op841)、[op842](jm.md#op842) · success: task.unknown；success: segments.unknown；success: shooting_mode.unknown；success: wardrobe.unknown；success: effective_wardrobe.unknown；success: limits.unknown；success: tail_frame.unknown；success: prompt_history.unknown；request: edits.unknown

### r608

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segments` · [JmController.saveSegments](../../apps/api/src/jm.controller.ts)

[op837](jm.md#op837) · 已绑定成功 DTO

### r609

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/tour` · [JmController.saveTourPlan](../../apps/api/src/jm.controller.ts)

[op860](jm.md#op860)、[op861](jm.md#op861)、[op875](jm.md#op875) · request: tourSettings.unknown；request: plan.unknown

### r610

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/usage/budgets` · [UsageController.setBudget](../../apps/api/src/usage.controller.ts)

未匹配直连模板 · 未匹配浏览器 API 登记，不发布该路由
