# 挂载路由反查

[手册与状态口径](README.md) · [功能地图](map.md) · [服务端](routes.md) · 由 tools/dev/api-docs.mts 生成

### r1

`DELETE /v1/admin/platform-admins/:userId` · [IdentityController.revokePlatformAdmin](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r2

`DELETE /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId` · [CanvasController.deleteCanvas](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r3

`DELETE /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId` · [AssetController.deleteAsset](../../apps/api/src/asset.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r4

`DELETE /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/references/:referenceId` · [AssetController.deleteReference](../../apps/api/src/asset.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r5

`DELETE /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/library/items/:itemId` · [LibraryController.deleteItem](../../apps/api/src/library-http.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r6

`DELETE /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/:promptId` · [PromptController.deletePrompt](../../apps/api/src/prompt-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r7

`GET /api/auth/get-session` · [IdentityController.getSession](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r8

`GET /api/auth/session` · [IdentityController.session](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r9

`GET /health` · [AppController.health](../../apps/api/src/app.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r10

`GET /ready` · [AppController.ready](../../apps/api/src/app.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r11

`GET /v1/admin/bundles` · [BundleController.history](../../apps/api/src/bundle.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r12

`GET /v1/admin/bundles/:release` · [BundleController.report](../../apps/api/src/bundle.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r13

`GET /v1/admin/password-reset-requests` · [IdentityController.listResetRequests](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r14

`GET /v1/admin/role-spaces` · [RolesController.spaces](../../apps/api/src/access-roles.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r15

`GET /v1/platform/models/admin/credentials` · [ModelConfigController.listPlatformCredentials](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r16

`GET /v1/platform/models/admin/prices` · [ModelConfigController.prices](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r17

`GET /v1/platform/models/admin/profiles` · [ModelConfigController.listPlatformProfiles](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r18

`GET /v1/platform/models/admin/profiles/:profileKey` · [ModelConfigController.getPlatformProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r19

`GET /v1/platform/models/admin/profiles/:profileKey/versions` · [ModelConfigController.listPlatformVersions](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r20

`GET /v1/workbench` · [IdentityController.workbench](../../apps/api/src/identity.controller.ts)

[op102](ic.md#op102)、[op107](ic.md#op107)、[op112](ic.md#op112)、[op214](ic.md#op214)、[op216](ic.md#op216)、[op221](ic.md#op221)、[op808](jm.md#op808)、[op1000](shared.md#op1000)、[op1003](shared.md#op1003)、[op1007](shared.md#op1007)、[op1008](shared.md#op1008) · 未绑定响应或非 JSON 传输

### r21

`GET /v1/workbench/admin/platform-probe` · [AccessController.probePlatform](../../apps/api/src/access.controller.ts)

[op1035](shared.md#op1035) · 未绑定响应或非 JSON 传输

### r22

`GET /v1/workbench/me` · [IdentityController.workbenchMe](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r23

`GET /v1/workbench/platform-probe` · [AccessController.probeLegacy](../../apps/api/src/access.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r24

`GET /v1/workbench/workbenches` · [AccessController.listWorkbenches](../../apps/api/src/access.controller.ts)

[op25](ic.md#op25)、[op128](ic.md#op128)、[op129](ic.md#op129)、[op302](ic.md#op302)、[op1001](shared.md#op1001)、[op1027](shared.md#op1027)、[op1029](shared.md#op1029) · 未绑定响应或非 JSON 传输

### r25

`GET /v1/workbench/workspaces/:workspaceId/admin/settings` · [AdminConsoleController.getSettings](../../apps/api/src/admin-console.controller.ts)

[op290](ic.md#op290)、[op1022](shared.md#op1022) · 已绑定成功 DTO

### r26

`GET /v1/workbench/workspaces/:workspaceId/admin/users` · [AdminConsoleController.listUsers](../../apps/api/src/admin-console.controller.ts)

[op289](ic.md#op289)、[op1021](shared.md#op1021) · 未绑定响应或非 JSON 传输

### r27

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog` · [AssetCatalogController.read](../../apps/api/src/asset-catalog/controller.ts)

[op1121](shared.md#op1121) · 未绑定响应或非 JSON 传输

### r28

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id` · [AssetCatalogController.read](../../apps/api/src/asset-catalog/controller.ts)

[op1122](shared.md#op1122) · 未绑定响应或非 JSON 传输

### r29

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id/reference` · [CatalogReferenceController.read](../../apps/api/src/asset-catalog/reference.controller.ts)

[op1119](shared.md#op1119) · 未绑定响应或非 JSON 传输

### r30

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books` · [BookController.listBooks](../../apps/api/src/book-http.controller.ts)

[op656](cy.md#op656) · 未绑定响应或非 JSON 传输

### r31

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId` · [BookController.openBook](../../apps/api/src/book-http.controller.ts)

[op659](cy.md#op659)、[op751](cy.md#op751)、[op752](cy.md#op752) · 未绑定响应或非 JSON 传输

### r32

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/cover` · [BookController.getCoverImage](../../apps/api/src/book-http.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r33

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation` · [BookController.creationCatalog](../../apps/api/src/book-http.controller.ts)

[op702](cy.md#op702)、[op704](cy.md#op704) · 未绑定响应或非 JSON 传输

### r34

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/batch/status` · [BookController.creationBatchStatus](../../apps/api/src/book-http.controller.ts)

[op743](cy.md#op743) · 未绑定响应或非 JSON 传输

### r35

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/batches` · [BookController.creationBatchList](../../apps/api/src/book-http.controller.ts)

[op738](cy.md#op738) · 未绑定响应或非 JSON 传输

### r36

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/batches/:batchId` · [BookController.creationBatchGet](../../apps/api/src/book-http.controller.ts)

[op741](cy.md#op741) · 未绑定响应或非 JSON 传输

### r37

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/pages/:page/image` · [BookController.getPageImage](../../apps/api/src/book-http.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r38

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/bundles` · [BundleController.list](../../apps/api/src/bundle.controller.ts)

[op29](ic.md#op29)、[op141](ic.md#op141)、[op351](ic.md#op351)、[op381](ic.md#op381)、[op476](cy.md#op476)、[op691](cy.md#op691)、[op732](cy.md#op732)、[op865](jm.md#op865)、[op866](jm.md#op866)、[op1160](shared.md#op1160) · 未绑定响应或非 JSON 传输

### r39

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/bundles/:id` · [BundleController.item](../../apps/api/src/bundle.controller.ts)

[op867](jm.md#op867)、[op874](jm.md#op874)、[op1161](shared.md#op1161) · 未绑定响应或非 JSON 传输

### r40

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/bundles/:id/media/:media` · [BundleController.media](../../apps/api/src/bundle.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r41

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases` · [CanvasController.listCanvases](../../apps/api/src/canvas-http.controller.ts)

[op148](ic.md#op148) · 未绑定响应或非 JSON 传输

### r42

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId` · [CanvasController.openCanvas](../../apps/api/src/canvas-http.controller.ts)

[op149](ic.md#op149) · 未绑定响应或非 JSON 传输

### r43

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/archive` · [CanvasController.exportCanvasArchive](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r44

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/audit` · [CanvasAssistantController.listAudit](../../apps/api/src/canvas-assistant-http.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r45

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/changes` · [CanvasAssistantController.listChanges](../../apps/api/src/canvas-assistant-http.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r46

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/changes/:changeId` · [CanvasAssistantController.getChange](../../apps/api/src/canvas-assistant-http.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r47

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/grants` · [CanvasAssistantController.listGrants](../../apps/api/src/canvas-assistant-http.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r48

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/media/preview` · [CanvasController.previewMedia](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r49

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/evaluations/batches` · [AgentEvaluationController.listBatches](../../apps/api/src/agent-evaluation/controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r50

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/evaluations/batches/:batchId` · [AgentEvaluationController.getBatch](../../apps/api/src/agent-evaluation/controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r51

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/extensions` · [ExtensionsController.discover](../../apps/api/src/extensions/extensions.controller.ts)

[op292](ic.md#op292)、[op1024](shared.md#op1024) · 未绑定响应或非 JSON 传输

### r52

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/extensions/outputs` · [ExtensionsController.listOutputs](../../apps/api/src/extensions/extensions.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r53

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/entries` · [GalleryController.listEntries](../../apps/api/src/gallery.controller.ts)

[op642](cy.md#op642)、[op667](cy.md#op667)、[op1099](shared.md#op1099) · 未绑定响应或非 JSON 传输

### r54

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/entries/:entryId` · [GalleryController.readEntry](../../apps/api/src/gallery.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r55

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/entries/:entryId/media/:field` · [GalleryController.entryMedia](../../apps/api/src/gallery.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r56

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/projects/:projectId/history-clips` · [GalleryController.listClips](../../apps/api/src/gallery.controller.ts)

[op647](cy.md#op647)、[op669](cy.md#op669)、[op1104](shared.md#op1104) · 未绑定响应或非 JSON 传输

### r57

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/projects/:projectId/tasks` · [GalleryController.listTasks](../../apps/api/src/gallery.controller.ts)

[op650](cy.md#op650)、[op670](cy.md#op670)、[op1107](shared.md#op1107) · 未绑定响应或非 JSON 传输

### r58

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/projects/:projectId/tasks/:taskId` · [GalleryController.readTask](../../apps/api/src/gallery.controller.ts)

[op652](cy.md#op652)、[op671](cy.md#op671)、[op1109](shared.md#op1109) · 未绑定响应或非 JSON 传输

### r59

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/templates` · [GalleryController.listTemplates](../../apps/api/src/gallery.controller.ts)

[op643](cy.md#op643)、[op668](cy.md#op668)、[op1100](shared.md#op1100) · 未绑定响应或非 JSON 传输

### r60

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/templates/:templateId` · [GalleryController.readTemplate](../../apps/api/src/gallery.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r61

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/imports/:importId` · [ImportsController.getImport](../../apps/api/src/imports.controller.ts)

[op1236](shared.md#op1236) · 未绑定响应或非 JSON 传输

### r62

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library` · [JmController.listLibraries](../../apps/api/src/jm.controller.ts)

[op761](jm.md#op761)、[op783](jm.md#op783) · 未绑定响应或非 JSON 传输

### r63

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/:libraryId` · [JmController.getLibrary](../../apps/api/src/jm.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r64

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/trash` · [JmController.listTrash](../../apps/api/src/jm.controller.ts)

[op784](jm.md#op784)、[op806](jm.md#op806) · 未绑定响应或非 JSON 传输

### r65

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/models` · [JmController.listModels](../../apps/api/src/jm.controller.ts)

[op760](jm.md#op760)、[op807](jm.md#op807) · 未绑定响应或非 JSON 传输

### r66

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/credentials` · [ModelConfigController.listCredentials](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r67

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles` · [ModelConfigController.listProfiles](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r68

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles/:profileKey` · [ModelConfigController.getProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r69

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles/:profileKey/versions` · [ModelConfigController.listVersions](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r70

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/capabilities` · [ProjectGenerationController.capabilities](../../apps/api/src/model-gateway.controller.ts)

[op1](ic.md#op1)、[op55](ic.md#op55)、[op72](ic.md#op72)、[op80](ic.md#op80)、[op87](ic.md#op87)、[op106](ic.md#op106)、[op111](ic.md#op111)、[op116](ic.md#op116)、[op171](ic.md#op171)、[op174](ic.md#op174)、[op175](ic.md#op175)、[op190](ic.md#op190)、[op241](ic.md#op241)、[op254](ic.md#op254)、[op268](ic.md#op268)、[op296](ic.md#op296)、[op309](ic.md#op309)、[op310](ic.md#op310)、[op313](ic.md#op313)、[op355](ic.md#op355)、[op392](ic.md#op392)、[op499](cy.md#op499)、[op508](cy.md#op508)、[op509](cy.md#op509)、[op816](jm.md#op816)、[op941](jm.md#op941)、[op942](jm.md#op942)、[op1036](shared.md#op1036)、[op1037](shared.md#op1037)、[op1038](shared.md#op1038) · 未绑定响应或非 JSON 传输

### r71

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/invocations/:invocationId` · [ProjectGenerationController.getInvocation](../../apps/api/src/model-gateway.controller.ts)

[op60](ic.md#op60)、[op1041](shared.md#op1041) · 未绑定响应或非 JSON 传输

### r72

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/selections` · [ModelSelectionController.listSelections](../../apps/api/src/model-selection.controller.ts)

[op297](ic.md#op297)、[op663](cy.md#op663)、[op1042](shared.md#op1042)、[op1043](shared.md#op1043) · 未绑定响应或非 JSON 传输

### r73

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/system-prompts` · [ModelSelectionController.readSystemPrompts](../../apps/api/src/model-selection.controller.ts)

[op82](ic.md#op82)、[op83](ic.md#op83)、[op267](ic.md#op267)、[op300](ic.md#op300)、[op1048](shared.md#op1048)、[op1049](shared.md#op1049)、[op1051](shared.md#op1051) · 未绑定响应或非 JSON 传输

### r74

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/observability/audit` · [ObservabilityController.listAudit](../../apps/api/src/observability.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r75

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/observability/audit/export` · [ObservabilityController.exportAudit](../../apps/api/src/observability.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r76

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/observability/metrics` · [ObservabilityController.metrics](../../apps/api/src/observability.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r77

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/observability/records` · [ObservabilityController.listRecords](../../apps/api/src/observability.controller.ts)

[op293](ic.md#op293)、[op1025](shared.md#op1025) · 未绑定响应或非 JSON 传输

### r78

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/observability/traces/:traceId` · [ObservabilityController.getTrace](../../apps/api/src/observability.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r79

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets` · [PersonalAssetsController.list](../../apps/api/src/personal-assets/controller.ts)

[op138](ic.md#op138)、[op271](ic.md#op271)、[op312](ic.md#op312)、[op1135](shared.md#op1135) · 未绑定响应或非 JSON 传输

### r80

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/entries/:entryId/model` · [PersonalAssetsController.model](../../apps/api/src/personal-assets/controller.ts)

[op132](ic.md#op132) · 未绑定响应或非 JSON 传输

### r81

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/platform-probe` · [AccessController.probeWorkbench](../../apps/api/src/access.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r82

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects` · [AccessController.listProjects](../../apps/api/src/access.controller.ts)

[op16](ic.md#op16)、[op23](ic.md#op23)、[op24](ic.md#op24)、[op103](ic.md#op103)、[op108](ic.md#op108)、[op113](ic.md#op113)、[op166](ic.md#op166)、[op184](ic.md#op184)、[op186](ic.md#op186)、[op202](ic.md#op202)、[op269](ic.md#op269)、[op360](ic.md#op360)、[op1009](shared.md#op1009)、[op1010](shared.md#op1010)、[op1011](shared.md#op1011) · 未绑定响应或非 JSON 传输

### r83

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId` · [AccessController.getProject](../../apps/api/src/access.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r84

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/recipes` · [AnimationController.recipes](../../apps/api/src/animation-http.controller.ts)

[op459](cy.md#op459) · 未绑定响应或非 JSON 传输

### r85

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/renders/:renderId` · [AnimationController.getRender](../../apps/api/src/animation-http.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r86

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/snapshots` · [AnimationController.listSnapshots](../../apps/api/src/animation-http.controller.ts)

[op461](cy.md#op461)、[op462](cy.md#op462)、[op534](cy.md#op534) · 未绑定响应或非 JSON 传输

### r87

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/snapshots/:snapshotId` · [AnimationController.getSnapshot](../../apps/api/src/animation-http.controller.ts)

[op464](cy.md#op464) · 未绑定响应或非 JSON 传输

### r88

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/snapshots/:snapshotId/consistency` · [AnimationController.consistency](../../apps/api/src/animation-http.controller.ts)

[op469](cy.md#op469) · 未绑定响应或非 JSON 传输

### r89

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets` · [AssetController.listAssets](../../apps/api/src/asset.controller.ts)

[op73](ic.md#op73)、[op104](ic.md#op104)、[op109](ic.md#op109)、[op114](ic.md#op114)、[op162](ic.md#op162)、[op167](ic.md#op167)、[op185](ic.md#op185)、[op187](ic.md#op187)、[op191](ic.md#op191)、[op308](ic.md#op308)、[op325](ic.md#op325)、[op350](ic.md#op350)、[op393](ic.md#op393)、[op433](cy.md#op433)、[op458](cy.md#op458)、[op506](cy.md#op506)、[op507](cy.md#op507)、[op549](cy.md#op549)、[op715](cy.md#op715)、[op1065](shared.md#op1065)、[op1076](shared.md#op1076)、[op1178](shared.md#op1178) · 未绑定响应或非 JSON 传输

### r90

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId` · [AssetController.getAsset](../../apps/api/src/asset.controller.ts)

[op105](ic.md#op105)、[op110](ic.md#op110)、[op115](ic.md#op115)、[op550](cy.md#op550)、[op1179](shared.md#op1179) · 未绑定响应或非 JSON 传输

### r91

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/uploads/:uploadId` · [AssetController.getUpload](../../apps/api/src/asset.controller.ts)

[op1127](shared.md#op1127) · 未绑定响应或非 JSON 传输

### r92

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries` · [DeliveryController.listArchives](../../apps/api/src/delivery.controller.ts)

[op1086](shared.md#op1086) · 未绑定响应或非 JSON 传输

### r93

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries/:archiveId` · [DeliveryController.getArchive](../../apps/api/src/delivery.controller.ts)

[op1087](shared.md#op1087) · 未绑定响应或非 JSON 传输

### r94

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries/:archiveId/manifest` · [DeliveryController.getManifest](../../apps/api/src/delivery.controller.ts)

[op1096](shared.md#op1096)、[op1097](shared.md#op1097)、[op1098](shared.md#op1098) · 未绑定响应或非 JSON 传输

### r95

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries/cover` · [DeliveryController.projectCover](../../apps/api/src/delivery.controller.ts)

[op1013](shared.md#op1013)、[op1015](shared.md#op1015) · 未绑定响应或非 JSON 传输

### r96

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/depth-jobs` · [DepthController.list](../../apps/api/src/depth.controller.ts)

[op388](ic.md#op388) · 未绑定响应或非 JSON 传输

### r97

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/depth-jobs/:jobId` · [DepthController.get](../../apps/api/src/depth.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r98

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/depth-jobs/:jobId/video` · [DepthController.video](../../apps/api/src/depth.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r99

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts` · [DraftController.listDrafts](../../apps/api/src/draft.controller.ts)

[op1075](shared.md#op1075) · 未绑定响应或非 JSON 传输

### r100

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts/:draftId` · [DraftController.getDraft](../../apps/api/src/draft.controller.ts)

[op1077](shared.md#op1077) · 未绑定响应或非 JSON 传输

### r101

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor` · [EditorController.getEditor](../../apps/api/src/editor-http.controller.ts)

[op423](cy.md#op423)、[op471](cy.md#op471)、[op533](cy.md#op533)、[op714](cy.md#op714) · 未绑定响应或非 JSON 传输

### r102

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/exports` · [EditorDeliveryController.listExports](../../apps/api/src/editor-delivery.controller.ts)

[op441](cy.md#op441) · 未绑定响应或非 JSON 传输

### r103

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/exports/:exportId` · [EditorDeliveryController.getExport](../../apps/api/src/editor-delivery.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r104

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/exports/:exportId/items/:itemId/download` · [EditorDeliveryController.downloadExportItem](../../apps/api/src/editor-delivery.controller.ts)

[op750](cy.md#op750) · 未绑定响应或非 JSON 传输

### r105

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/handoffs` · [EditorDeliveryController.listHandoffs](../../apps/api/src/editor-delivery.controller.ts)

[op748](cy.md#op748) · 未绑定响应或非 JSON 传输

### r106

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/pause-trim/analyses/:analysisId` · [EditorController.getPauseTrimAnalysis](../../apps/api/src/editor-http.controller.ts)

[op429](cy.md#op429) · 未绑定响应或非 JSON 传输

### r107

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/revisions/:revision` · [EditorController.getRevision](../../apps/api/src/editor-http.controller.ts)

[op424](cy.md#op424) · 未绑定响应或非 JSON 传输

### r108

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/sound` · [SoundController.state](../../apps/api/src/sound-http.controller.ts)

[op723](cy.md#op723)、[op724](cy.md#op724) · 未绑定响应或非 JSON 传输

### r109

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/sound/compare` · [SoundController.compare](../../apps/api/src/sound-http.controller.ts)

[op731](cy.md#op731) · 未绑定响应或非 JSON 传输

### r110

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/sound/exports/:exportId` · [SoundController.getExport](../../apps/api/src/sound-http.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r111

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/sound/revisions/:revision` · [SoundController.revision](../../apps/api/src/sound-http.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r112

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits` · [EditApprovalController.list](../../apps/api/src/edit-approval.controller.ts)

[op536](cy.md#op536) · 未绑定响应或非 JSON 传输

### r113

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId` · [EditApprovalController.detail](../../apps/api/src/edit-approval.controller.ts)

[op537](cy.md#op537) · 未绑定响应或非 JSON 传输

### r114

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/revisions` · [EditRevisionController.workspace](../../apps/api/src/edit-revision.controller.ts)

[op561](cy.md#op561)、[op573](cy.md#op573) · 未绑定响应或非 JSON 传输

### r115

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/options` · [EditApprovalController.options](../../apps/api/src/edit-approval.controller.ts)

[op535](cy.md#op535) · 未绑定响应或非 JSON 传输

### r116

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/executor/jobs/:jobId` · [ExecutorController.getJob](../../apps/api/src/executor.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r117

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/executor/queues` · [ExecutorController.listQueues](../../apps/api/src/executor.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r118

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs` · [FrameJobController.listFrameJobs](../../apps/api/src/frame-job.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r119

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId` · [FrameJobController.getFrameJob](../../apps/api/src/frame-job.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r120

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/events` · [FrameJobController.listFrameJobEvents](../../apps/api/src/frame-job.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r121

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/events/stream` · [FrameJobController.streamFrameJobEvents](../../apps/api/src/frame-job.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r122

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/preview/:token` · [FrameStudioController.readPreview](../../apps/api/src/frame-studio.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r123

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/sources/:versionId/video` · [FrameStudioController.readSourceVideo](../../apps/api/src/frame-studio.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r124

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history` · [ProjectHistoryController.list](../../apps/api/src/project-history.controller.ts)

[op630](cy.md#op630) · 未绑定响应或非 JSON 传输

### r125

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/:historyId` · [ProjectHistoryController.detail](../../apps/api/src/project-history.controller.ts)

[op631](cy.md#op631) · 未绑定响应或非 JSON 传输

### r126

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/:historyId/fulltext/:version` · [ProjectHistoryController.fullText](../../apps/api/src/project-history.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r127

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/access/:grantId` · [ProjectHistoryController.access](../../apps/api/src/project-history.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r128

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/tasks` · [ProjectHistoryController.recent](../../apps/api/src/project-history.controller.ts)

[op622](cy.md#op622) · 未绑定响应或非 JSON 传输

### r129

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/builds` · [HypitRunsController.list](../../apps/api/src/hypit-runs/controller.ts)

[op259](ic.md#op259) · 未绑定响应或非 JSON 传输

### r130

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/builds/:runId` · [HypitRunsController.get](../../apps/api/src/hypit-runs/controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r131

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/bindings` · [ImageWorkflowController.listBindings](../../apps/api/src/image-workflow.controller.ts)

[op150](ic.md#op150) · 未绑定响应或非 JSON 传输

### r132

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/runs` · [ImageWorkflowController.listRuns](../../apps/api/src/image-workflow.controller.ts)

[op152](ic.md#op152) · 未绑定响应或非 JSON 传输

### r133

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/runs/:runId` · [ImageWorkflowController.getRun](../../apps/api/src/image-workflow.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r134

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks` · [JmController.listTasks](../../apps/api/src/jm.controller.ts)

[op762](jm.md#op762)、[op763](jm.md#op763)、[op764](jm.md#op764)、[op811](jm.md#op811)、[op814](jm.md#op814) · 未绑定响应或非 JSON 传输

### r135

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId` · [JmController.getTask](../../apps/api/src/jm.controller.ts)

[op765](jm.md#op765)、[op766](jm.md#op766)、[op801](jm.md#op801)、[op815](jm.md#op815)、[op901](jm.md#op901)、[op924](jm.md#op924)、[op963](jm.md#op963) · 未绑定响应或非 JSON 传输

### r136

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/benchmark` · [JmController.getBenchmark](../../apps/api/src/jm.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r137

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/budget` · [JmBudgetController.getTaskBudget](../../apps/api/src/jm-budget.controller.ts)

[op902](jm.md#op902) · 未绑定响应或非 JSON 传输

### r138

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/draft` · [JmRoundController.readDraft](../../apps/api/src/jm-round.controller.ts)

[op976](jm.md#op976) · 未绑定响应或非 JSON 传输

### r139

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/edit-script` · [JmRoundController.exportEditScript](../../apps/api/src/jm-round.controller.ts)

[op985](jm.md#op985)、[op991](jm.md#op991) · 未绑定响应或非 JSON 传输

### r140

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/final-compositions` · [JmFinalCompositionController.listFinalCompositions](../../apps/api/src/jm-final-composition.controller.ts)

[op964](jm.md#op964) · 已绑定成功 DTO

### r141

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/generation` · [JmGenerationController.readGeneration](../../apps/api/src/jm-generation.controller.ts)

[op916](jm.md#op916)、[op928](jm.md#op928)、[op929](jm.md#op929)、[op930](jm.md#op930) · 未绑定响应或非 JSON 传输

### r142

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/generation/remake-preview` · [JmGenerationController.previewRemake](../../apps/api/src/jm-generation.controller.ts)

[op936](jm.md#op936) · 未绑定响应或非 JSON 传输

### r143

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/pace-measurements` · [JmController.listPaceMeasurements](../../apps/api/src/jm.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r144

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/prompts` · [JmController.getPrompts](../../apps/api/src/jm.controller.ts)

[op840](jm.md#op840)、[op855](jm.md#op855)、[op856](jm.md#op856) · 未绑定响应或非 JSON 传输

### r145

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/references` · [JmReferenceController.readReferences](../../apps/api/src/jm-reference.controller.ts)

[op877](jm.md#op877) · 未绑定响应或非 JSON 传输

### r146

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/rounds` · [JmRoundController.listRounds](../../apps/api/src/jm-round.controller.ts)

[op980](jm.md#op980) · 未绑定响应或非 JSON 传输

### r147

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/rounds/:roundKey/record` · [JmRoundController.readRoundRecord](../../apps/api/src/jm-round.controller.ts)

[op981](jm.md#op981) · 未绑定响应或非 JSON 传输

### r148

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segment-reviews` · [JmSegmentReviewController.readSegmentReviews](../../apps/api/src/jm-segment-review.controller.ts)

[op943](jm.md#op943)、[op944](jm.md#op944) · 未绑定响应或非 JSON 传输

### r149

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/tour` · [JmController.readTour](../../apps/api/src/jm.controller.ts)

[op859](jm.md#op859)、[op863](jm.md#op863) · 未绑定响应或非 JSON 传输

### r150

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/tour/history` · [JmController.readTourHistory](../../apps/api/src/jm.controller.ts)

[op864](jm.md#op864) · 未绑定响应或非 JSON 传输

### r151

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/transcription` · [JmController.getTranscription](../../apps/api/src/jm.controller.ts)

[op821](jm.md#op821)、[op822](jm.md#op822) · 未绑定响应或非 JSON 传输

### r152

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/trash` · [JmController.listTaskTrash](../../apps/api/src/jm.controller.ts)

[op992](jm.md#op992)、[op998](jm.md#op998) · 未绑定响应或非 JSON 传输

### r153

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tour/catalog` · [JmController.tourCatalog](../../apps/api/src/jm.controller.ts)

[op857](jm.md#op857) · 未绑定响应或非 JSON 传输

### r154

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/library/items` · [LibraryController.listItems](../../apps/api/src/library-http.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r155

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/manuscripts` · [ManuscriptController.getManuscript](../../apps/api/src/manuscript-http.controller.ts)

[op716](cy.md#op716) · 已绑定成功 DTO

### r156

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/manuscripts/revisions/:revision` · [ManuscriptController.getRevision](../../apps/api/src/manuscript-http.controller.ts)

[op717](cy.md#op717) · 已绑定成功 DTO

### r157

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate/:invocationId` · [ProjectGenerationController.collectGeneratedArtifacts](../../apps/api/src/model-gateway.controller.ts)

[op6](ic.md#op6)、[op65](ic.md#op65)、[op67](ic.md#op67)、[op92](ic.md#op92)、[op169](ic.md#op169)、[op197](ic.md#op197) · 未绑定响应或非 JSON 传输

### r158

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate/video/orders` · [ProjectGenerationController.ordersOf](../../apps/api/src/video-order.controller.ts)

[op198](ic.md#op198) · 未绑定响应或非 JSON 传输

### r159

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/engines` · [PopostController.engines](../../apps/api/src/popost/controller.ts)

[op340](ic.md#op340) · 未绑定响应或非 JSON 传输

### r160

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects` · [PopostController.listProjects](../../apps/api/src/popost/controller.ts)

[op341](ic.md#op341) · 未绑定响应或非 JSON 传输

### r161

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects/:popostId` · [PopostController.getProject](../../apps/api/src/popost/controller.ts)

[op342](ic.md#op342) · 未绑定响应或非 JSON 传输

### r162

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects/:popostId/renders` · [PopostController.listRenders](../../apps/api/src/popost/controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r163

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects/:popostId/renders/:renderId` · [PopostController.getRender](../../apps/api/src/popost/controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r164

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals` · [ReferenceController.overview](../../apps/api/src/reference.controller.ts)

[op510](cy.md#op510)、[op511](cy.md#op511)、[op551](cy.md#op551) · 未绑定响应或非 JSON 传输

### r165

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/analyses/:analysisId` · [ReferenceController.getAnalysis](../../apps/api/src/reference.controller.ts)

[op512](cy.md#op512) · 未绑定响应或非 JSON 传输

### r166

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/proposals/:proposalId` · [ReferenceController.getProposal](../../apps/api/src/reference.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r167

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/vision` · [ReferenceController.visionHistory](../../apps/api/src/reference.controller.ts)

[op519](cy.md#op519) · 未绑定响应或非 JSON 传输

### r168

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/vision/:id/frames` · [ReferenceController.visionFrames](../../apps/api/src/reference.controller.ts)

[op520](cy.md#op520) · 未绑定响应或非 JSON 传输

### r169

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans` · [RemakePlanController.listPlans](../../apps/api/src/remake-plan/controller.ts)

[op368](ic.md#op368) · 未绑定响应或非 JSON 传输

### r170

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId` · [RemakePlanController.getPlan](../../apps/api/src/remake-plan/controller.ts)

[op369](ic.md#op369)、[op370](ic.md#op370) · 未绑定响应或非 JSON 传输

### r171

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/runs` · [RemakePlanController.listRuns](../../apps/api/src/remake-plan/controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r172

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/runs/:runId` · [RemakePlanController.getRun](../../apps/api/src/remake-plan/controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r173

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/engines` · [RemakePlanController.engines](../../apps/api/src/remake-plan/controller.ts)

[op367](ic.md#op367) · 未绑定响应或非 JSON 传输

### r174

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-references` · [RemakeController.listReferences](../../apps/api/src/remake.controller.ts)

[op361](ic.md#op361) · 未绑定响应或非 JSON 传输

### r175

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-references/:referenceId` · [RemakeController.getReference](../../apps/api/src/remake.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r176

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-references/:referenceId/frames` · [RemakeController.listFrames](../../apps/api/src/remake.controller.ts)

[op363](ic.md#op363) · 未绑定响应或非 JSON 传输

### r177

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-references/:referenceId/frames/:frameId` · [RemakeController.getFrame](../../apps/api/src/remake.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r178

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/render-sandbox/engines` · [RenderSandboxController.listEngines](../../apps/api/src/render-sandbox.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r179

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings` · [ScriptPairingController.board](../../apps/api/src/script-pairing-http.controller.ts)

[op472](cy.md#op472)、[op489](cy.md#op489) · 未绑定响应或非 JSON 传输

### r180

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos` · [ScriptVideoController.list](../../apps/api/src/script-video/controller.ts)

[op403](ic.md#op403) · 未绑定响应或非 JSON 传输

### r181

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId` · [ScriptVideoController.getCopy](../../apps/api/src/script-video/controller.ts)

[op405](ic.md#op405) · 未绑定响应或非 JSON 传输

### r182

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/renders` · [ScriptVideoController.listRenders](../../apps/api/src/script-video/controller.ts)

[op412](ic.md#op412) · 未绑定响应或非 JSON 传输

### r183

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/renders/:renderId` · [ScriptVideoController.getRender](../../apps/api/src/script-video/controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r184

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/renders/:renderId/archive` · [ScriptVideoController.getArchive](../../apps/api/src/script-video/controller.ts)

[op416](ic.md#op416) · 未绑定响应或非 JSON 传输

### r185

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/examples` · [ScriptVideoController.examples](../../apps/api/src/script-video/controller.ts)

[op399](ic.md#op399) · 未绑定响应或非 JSON 传输

### r186

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/examples/:exampleId` · [ScriptVideoController.example](../../apps/api/src/script-video/controller.ts)

[op400](ic.md#op400) · 未绑定响应或非 JSON 传输

### r187

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/model-profiles` · [ScriptVideoController.modelProfiles](../../apps/api/src/script-video/controller.ts)

[op402](ic.md#op402)、[op409](ic.md#op409) · 未绑定响应或非 JSON 传输

### r188

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks` · [TaskController.listTasks](../../apps/api/src/task.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r189

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks/:taskId` · [TaskController.getTask](../../apps/api/src/task.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r190

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks/:taskId/events` · [TaskController.listEvents](../../apps/api/src/task.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r191

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows` · [WorkflowController.listWorkflows](../../apps/api/src/workflows/workflow.controller.ts)

[op1061](shared.md#op1061) · 未绑定响应或非 JSON 传输

### r192

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/:workflowId` · [WorkflowController.getWorkflow](../../apps/api/src/workflows/workflow.controller.ts)

[op1062](shared.md#op1062) · 未绑定响应或非 JSON 传输

### r193

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/runs` · [WorkflowController.listRuns](../../apps/api/src/workflows/workflow.controller.ts)

[op1054](shared.md#op1054) · 未绑定响应或非 JSON 传输

### r194

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/runs/:runId` · [WorkflowController.getRun](../../apps/api/src/workflows/workflow.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r195

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/samples` · [WorkflowController.samples](../../apps/api/src/workflows/workflow.controller.ts)

[op1052](shared.md#op1052)、[op1053](shared.md#op1053) · 未绑定响应或非 JSON 传输

### r196

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts` · [PromptController.listPrompts](../../apps/api/src/prompt-http.controller.ts)

[op228](ic.md#op228)、[op235](ic.md#op235)、[op307](ic.md#op307)、[op1153](shared.md#op1153) · 未绑定响应或非 JSON 传输

### r197

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/:promptId` · [PromptController.getPrompt](../../apps/api/src/prompt-http.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r198

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/categories` · [PromptController.listCategories](../../apps/api/src/prompt-http.controller.ts)

[op225](ic.md#op225)、[op306](ic.md#op306)、[op1150](shared.md#op1150) · 未绑定响应或非 JSON 传输

### r199

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/references` · [PromptController.listReferences](../../apps/api/src/prompt-http.controller.ts)

[op233](ic.md#op233)、[op1158](shared.md#op1158) · 未绑定响应或非 JSON 传输

### r200

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/references/:referenceId` · [PromptController.readReference](../../apps/api/src/prompt-http.controller.ts)

[op234](ic.md#op234)、[op1159](shared.md#op1159) · 未绑定响应或非 JSON 传输

### r201

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/analyses/:analysisId` · [SpeechGatewayController.getAnalysis](../../apps/api/src/speech-gateway.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r202

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/syntheses/:synthesisId` · [SpeechGatewayController.getSynthesis](../../apps/api/src/speech-gateway.controller.ts)

[op62](ic.md#op62) · 未绑定响应或非 JSON 传输

### r203

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/transcriptions/:transcriptionId` · [SpeechGatewayController.getTranscription](../../apps/api/src/speech-gateway.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r204

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/templates` · [TemplateController.listTemplates](../../apps/api/src/template.controller.ts)

[op146](ic.md#op146)、[op460](cy.md#op460) · 未绑定响应或非 JSON 传输

### r205

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/templates/:templateId` · [TemplateController.readTemplate](../../apps/api/src/template.controller.ts)

[op147](ic.md#op147) · 未绑定响应或非 JSON 传输

### r206

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/usage/reviews` · [UsageController.listReviews](../../apps/api/src/usage.controller.ts)

[op303](ic.md#op303)、[op1028](shared.md#op1028)、[op1030](shared.md#op1030)、[op1031](shared.md#op1031) · 未绑定响应或非 JSON 传输

### r207

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/usage/reviews/:reviewId` · [UsageController.getReview](../../apps/api/src/usage.controller.ts)

[op304](ic.md#op304)、[op1032](shared.md#op1032) · 未绑定响应或非 JSON 传输

### r208

`GET /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/usage/summary` · [UsageController.summary](../../apps/api/src/usage.controller.ts)

[op294](ic.md#op294)、[op295](ic.md#op295)、[op1026](shared.md#op1026)、[op1183](shared.md#op1183)、[op1184](shared.md#op1184)、[op1188](shared.md#op1188) · 未绑定响应或非 JSON 传输

### r209

`GET /v1/workbench/workspaces/:workspaceId/workbenches/ic/projects/:projectId/generation-history` · [GenerationHistoryController.list](../../apps/api/src/generation-history.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r210

`GET /v1/workspaces/:workspaceId/roles` · [RolesController.list](../../apps/api/src/access-roles.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r211

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId` · [BookController.configureBook](../../apps/api/src/book-http.controller.ts)

[op658](cy.md#op658) · 原始请求体未绑定解析器及成功响应

### r212

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId` · [BookController.updateDraft](../../apps/api/src/book-http.controller.ts)

[op672](cy.md#op672)、[op678](cy.md#op678)、[op679](cy.md#op679) · 原始请求体未绑定解析器及成功响应

### r213

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId` · [CanvasController.renameCanvas](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r214

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId` · [AccessController.updateProject](../../apps/api/src/access.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r215

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId` · [AssetController.updateAsset](../../apps/api/src/asset.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r216

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects/:popostId` · [PopostController.updateProject](../../apps/api/src/popost/controller.ts)

[op344](ic.md#op344) · 原始请求体未绑定解析器及成功响应

### r217

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/proposals/:proposalId` · [ReferenceController.editProposal](../../apps/api/src/reference.controller.ts)

[op517](cy.md#op517) · 原始请求体未绑定解析器及成功响应

### r218

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId` · [RemakePlanController.updatePlan](../../apps/api/src/remake-plan/controller.ts)

[op372](ic.md#op372) · 原始请求体未绑定解析器及成功响应

### r219

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId` · [ScriptVideoController.update](../../apps/api/src/script-video/controller.ts)

[op406](ic.md#op406) · 原始请求体未绑定解析器及成功响应

### r220

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/:promptId` · [PromptController.updatePrompt](../../apps/api/src/prompt-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r221

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/categories/:categoryCode` · [PromptController.updateCategory](../../apps/api/src/prompt-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r222

`PATCH /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/templates/:templateId` · [TemplateController.updateTemplate](../../apps/api/src/template.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r223

`POST /api/auth/change-password` · [IdentityController.changePassword](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r224

`POST /api/auth/forgot-password` · [IdentityController.forgotPassword](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r225

`POST /api/auth/request-password-reset` · [IdentityController.requestPasswordReset](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r226

`POST /api/auth/reset-password` · [IdentityController.resetPassword](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r227

`POST /api/auth/sign-in/email` · [IdentityController.signIn](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r228

`POST /api/auth/sign-out` · [IdentityController.signOut](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r229

`POST /api/auth/sign-up` · [IdentityController.signUp](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r230

`POST /api/auth/sign-up/email` · [IdentityController.signUpEmail](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r231

`POST /v1/admin/bootstrap` · [IdentityController.bootstrapPlatformAdmin](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r232

`POST /v1/admin/bundles/:release/withdraw` · [BundleController.withdraw](../../apps/api/src/bundle.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r233

`POST /v1/admin/bundles/preflight` · [BundleController.preflight](../../apps/api/src/bundle.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r234

`POST /v1/admin/bundles/publish` · [BundleController.publish](../../apps/api/src/bundle.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r235

`POST /v1/admin/password-reset-requests/:id/approve` · [IdentityController.approveReset](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r236

`POST /v1/admin/password-reset-requests/:id/reject` · [IdentityController.rejectReset](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r237

`POST /v1/admin/platform-admins` · [IdentityController.grantPlatformAdmin](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r238

`POST /v1/admin/role-spaces` · [RolesController.create](../../apps/api/src/access-roles.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r239

`POST /v1/admin/role-spaces/lookup` · [RolesController.lookup](../../apps/api/src/access-roles.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r240

`POST /v1/admin/users` · [IdentityController.createUser](../../apps/api/src/identity.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r241

`POST /v1/mcp/canvas` · [McpCanvasController.call](../../apps/api/src/mcp-canvas.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r242

`POST /v1/platform/models/admin/credentials` · [ModelConfigController.createPlatformCredential](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r243

`POST /v1/platform/models/admin/credentials/:alias/revoke` · [ModelConfigController.revokePlatformCredential](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r244

`POST /v1/platform/models/admin/credentials/:alias/rotate` · [ModelConfigController.rotatePlatformCredential](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r245

`POST /v1/platform/models/admin/prices` · [ModelConfigController.publishEstimate](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r246

`POST /v1/platform/models/admin/profiles` · [ModelConfigController.createPlatformProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r247

`POST /v1/platform/models/admin/profiles/:profileKey/authorization` · [ModelConfigController.setPlatformAuthorization](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r248

`POST /v1/platform/models/admin/profiles/:profileKey/disable` · [ModelConfigController.disablePlatformProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r249

`POST /v1/platform/models/admin/profiles/:profileKey/enable` · [ModelConfigController.enablePlatformProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r250

`POST /v1/platform/models/admin/profiles/:profileKey/publish` · [ModelConfigController.publishPlatformProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r251

`POST /v1/platform/models/admin/profiles/:profileKey/rollback` · [ModelConfigController.rollbackPlatformProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r252

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id/analysis` · [CatalogReferenceController.analyze](../../apps/api/src/asset-catalog/reference.controller.ts)

[op1120](shared.md#op1120) · 原始请求体未绑定解析器及成功响应

### r253

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id/collect` · [AssetCatalogController.write](../../apps/api/src/asset-catalog/controller.ts)

[op1132](shared.md#op1132) · 原始请求体未绑定解析器及成功响应

### r254

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id/publish` · [AssetCatalogController.write](../../apps/api/src/asset-catalog/controller.ts)

[op1130](shared.md#op1130) · 原始请求体未绑定解析器及成功响应

### r255

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id/read-grants` · [AssetCatalogController.write](../../apps/api/src/asset-catalog/controller.ts)

[op1133](shared.md#op1133) · 原始请求体未绑定解析器及成功响应

### r256

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id/remove` · [AssetCatalogController.write](../../apps/api/src/asset-catalog/controller.ts)

[op1124](shared.md#op1124) · 原始请求体未绑定解析器及成功响应

### r257

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id/select` · [AssetCatalogController.write](../../apps/api/src/asset-catalog/controller.ts)

[op1125](shared.md#op1125) · 原始请求体未绑定解析器及成功响应

### r258

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/:id/withdraw` · [AssetCatalogController.write](../../apps/api/src/asset-catalog/controller.ts)

[op1131](shared.md#op1131) · 原始请求体未绑定解析器及成功响应

### r259

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/entries` · [AssetCatalogController.write](../../apps/api/src/asset-catalog/controller.ts)

[op1123](shared.md#op1123) · 原始请求体未绑定解析器及成功响应

### r260

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/asset-catalog/references` · [CatalogReferenceController.create](../../apps/api/src/asset-catalog/reference.controller.ts)

[op1118](shared.md#op1118) · 原始请求体未绑定解析器及成功响应

### r261

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books` · [BookController.importBook](../../apps/api/src/book-http.controller.ts)

[op657](cy.md#op657) · 原始请求体未绑定解析器及成功响应

### r262

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/batch` · [BookController.creationBatch](../../apps/api/src/book-http.controller.ts)

[op710](cy.md#op710)、[op711](cy.md#op711) · 原始请求体未绑定解析器及成功响应

### r263

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/batch/pair` · [BookController.creationBatchPair](../../apps/api/src/book-http.controller.ts)

[op744](cy.md#op744) · 原始请求体未绑定解析器及成功响应

### r264

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/batches/:batchId/cancel-pending` · [BookController.creationBatchCancel](../../apps/api/src/book-http.controller.ts)

[op739](cy.md#op739) · 原始请求体未绑定解析器及成功响应

### r265

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/batches/:batchId/retry` · [BookController.creationBatchRetry](../../apps/api/src/book-http.controller.ts)

[op742](cy.md#op742) · 原始请求体未绑定解析器及成功响应

### r266

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/runs/:runId/confirm` · [BookController.creationConfirm](../../apps/api/src/book-http.controller.ts)

[op709](cy.md#op709) · 原始请求体未绑定解析器及成功响应

### r267

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/runs/:runId/remove` · [BookController.creationRemove](../../apps/api/src/book-http.controller.ts)

[op638](cy.md#op638) · 原始请求体未绑定解析器及成功响应

### r268

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/runs/:runId/stop` · [BookController.creationStop](../../apps/api/src/book-http.controller.ts)

[op740](cy.md#op740) · 原始请求体未绑定解析器及成功响应

### r269

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/sound-catalog/refresh` · [BookController.creationSoundCatalogRefresh](../../apps/api/src/book-http.controller.ts)

[op703](cy.md#op703) · 未绑定响应或非 JSON 传输

### r270

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId/approve` · [BookController.approveDraft](../../apps/api/src/book-http.controller.ts)

[op686](cy.md#op686) · 原始请求体未绑定解析器及成功响应

### r271

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId/audio` · [BookController.uploadAudio](../../apps/api/src/book-http.controller.ts)

[op680](cy.md#op680) · 原始请求体未绑定解析器及成功响应

### r272

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId/creation` · [BookController.creationCreate](../../apps/api/src/book-http.controller.ts)

[op707](cy.md#op707)、[op708](cy.md#op708) · 原始请求体未绑定解析器及成功响应

### r273

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId/creation/plan` · [BookController.creationPlan](../../apps/api/src/book-http.controller.ts)

[op705](cy.md#op705)、[op706](cy.md#op706) · 原始请求体未绑定解析器及成功响应

### r274

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId/final` · [BookController.finalizeDraft](../../apps/api/src/book-http.controller.ts)

[op687](cy.md#op687) · 原始请求体未绑定解析器及成功响应

### r275

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId/layouts` · [BookController.generateLayouts](../../apps/api/src/book-http.controller.ts)

[op682](cy.md#op682) · 原始请求体未绑定解析器及成功响应

### r276

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId/lock` · [BookController.lockDraft](../../apps/api/src/book-http.controller.ts)

[op681](cy.md#op681) · 原始请求体未绑定解析器及成功响应

### r277

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/drafts/:draftId/one-click` · [BookController.oneClickDraft](../../apps/api/src/book-http.controller.ts)

[op690](cy.md#op690) · 原始请求体未绑定解析器及成功响应

### r278

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/ideas` · [BookController.generateIdeas](../../apps/api/src/book-http.controller.ts)

[op675](cy.md#op675)、[op676](cy.md#op676) · 原始请求体未绑定解析器及成功响应

### r279

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/ideas/:ideaId/select` · [BookController.selectIdea](../../apps/api/src/book-http.controller.ts)

[op677](cy.md#op677) · 原始请求体未绑定解析器及成功响应

### r280

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/references` · [BookController.registerReference](../../apps/api/src/book-http.controller.ts)

[op674](cy.md#op674) · 原始请求体未绑定解析器及成功响应

### r281

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/settings` · [BookController.updateBookSettings](../../apps/api/src/book-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r282

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/bundles/:id/copy` · [BundleController.copy](../../apps/api/src/bundle.controller.ts)

[op868](jm.md#op868)、[op1162](shared.md#op1162)、[op1163](shared.md#op1163) · 原始请求体未绑定解析器及成功响应

### r283

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/bundles/:id/save` · [BundleController.save](../../apps/api/src/bundle.controller.ts)

[op1164](shared.md#op1164)、[op1165](shared.md#op1165) · 原始请求体未绑定解析器及成功响应

### r284

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases` · [CanvasController.createCanvas](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r285

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/changes/:changeId/confirm` · [CanvasAssistantController.confirmChange](../../apps/api/src/canvas-assistant-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r286

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/changes/:changeId/reject` · [CanvasAssistantController.rejectChange](../../apps/api/src/canvas-assistant-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r287

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/changes/:changeId/undo` · [CanvasAssistantController.undoChange](../../apps/api/src/canvas-assistant-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r288

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/grants` · [CanvasAssistantController.createGrant](../../apps/api/src/canvas-assistant-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r289

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/grants/:grantId/revoke` · [CanvasAssistantController.revokeGrant](../../apps/api/src/canvas-assistant-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r290

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/history` · [CanvasAssistantController.history](../../apps/api/src/canvas-assistant-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r291

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/media/confirm` · [CanvasAssistantController.confirmMedia](../../apps/api/src/canvas-assistant-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r292

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/media/file` · [CanvasAssistantController.fileMedia](../../apps/api/src/canvas-assistant-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r293

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/media/history` · [CanvasAssistantController.historyMedia](../../apps/api/src/canvas-assistant-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r294

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/media/reject` · [CanvasAssistantController.rejectMedia](../../apps/api/src/canvas-assistant-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r295

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/media/result` · [CanvasAssistantController.resultMedia](../../apps/api/src/canvas-assistant-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r296

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant/run` · [CanvasAssistantController.run](../../apps/api/src/canvas-assistant-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r297

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/copy` · [CanvasController.copyCanvas](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r298

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/media/derive` · [CanvasController.deriveCanvasMedia](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r299

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/media/frame` · [CanvasController.captureCanvasFrame](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r300

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/media/png` · [CanvasController.savePng](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r301

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/node-media` · [CanvasController.editNodeMedia](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r302

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/node-orders` · [CanvasController.nodeOrders](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r303

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/archive/import` · [CanvasController.importCanvasArchive](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r304

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/clipboard/copy` · [CanvasController.copyCanvasClipboard](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r305

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/clipboard/paste` · [CanvasController.pasteCanvasClipboard](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r306

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/export` · [CanvasController.exportCanvasPackage](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r307

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/import` · [CanvasController.importCanvasPackage](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r308

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/evaluations/batches` · [AgentEvaluationController.createBatch](../../apps/api/src/agent-evaluation/controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r309

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/evaluations/batches/:batchId/export` · [AgentEvaluationController.exportBatch](../../apps/api/src/agent-evaluation/controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r310

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/evaluations/batches/:batchId/records/:recordId/review` · [AgentEvaluationController.reviewRecord](../../apps/api/src/agent-evaluation/controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r311

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/evaluations/batches/:batchId/run` · [AgentEvaluationController.runBatch](../../apps/api/src/agent-evaluation/controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r312

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/extensions/invoke` · [ExtensionsController.invoke](../../apps/api/src/extensions/extensions.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r313

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/extensions/locks/upgrade` · [ExtensionsController.upgradeLock](../../apps/api/src/extensions/extensions.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r314

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/entries` · [GalleryController.createEntry](../../apps/api/src/gallery.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r315

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/projects/:projectId/history-clips` · [GalleryController.createClip](../../apps/api/src/gallery.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r316

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/projects/:projectId/history-clips/:clipId/delete` · [GalleryController.deleteClip](../../apps/api/src/gallery.controller.ts)

[op648](cy.md#op648)、[op1105](shared.md#op1105) · 未绑定响应或非 JSON 传输

### r317

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/projects/:projectId/history-clips/:clipId/restore` · [GalleryController.restoreClip](../../apps/api/src/gallery.controller.ts)

[op649](cy.md#op649)、[op1106](shared.md#op1106) · 未绑定响应或非 JSON 传输

### r318

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/projects/:projectId/tasks` · [GalleryController.createTask](../../apps/api/src/gallery.controller.ts)

[op651](cy.md#op651)、[op1108](shared.md#op1108) · 原始请求体未绑定解析器及成功响应

### r319

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/templates` · [GalleryController.createTemplate](../../apps/api/src/gallery.controller.ts)

[op644](cy.md#op644)、[op653](cy.md#op653)、[op673](cy.md#op673)、[op1101](shared.md#op1101) · 原始请求体未绑定解析器及成功响应

### r320

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/templates/:templateId/retire` · [GalleryController.retireTemplate](../../apps/api/src/gallery.controller.ts)

[op646](cy.md#op646)、[op1103](shared.md#op1103) · 原始请求体未绑定解析器及成功响应

### r321

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery/templates/:templateId/update` · [GalleryController.updateTemplate](../../apps/api/src/gallery.controller.ts)

[op645](cy.md#op645)、[op1102](shared.md#op1102) · 原始请求体未绑定解析器及成功响应

### r322

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/imports/confirm` · [ImportsController.confirm](../../apps/api/src/imports.controller.ts)

[op1235](shared.md#op1235) · 原始请求体未绑定解析器及成功响应

### r323

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/imports/preflight` · [ImportsController.preflight](../../apps/api/src/imports.controller.ts)

[op1234](shared.md#op1234) · 原始请求体未绑定解析器及成功响应

### r324

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library` · [JmController.createLibrary](../../apps/api/src/jm.controller.ts)

[op785](jm.md#op785) · 原始请求体未绑定解析器及成功响应

### r325

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/:libraryId/delete` · [JmController.deleteLibrary](../../apps/api/src/jm.controller.ts)

[op789](jm.md#op789) · 原始请求体未绑定解析器及成功响应

### r326

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/:libraryId/media/:role/read-grants` · [JmController.issueLibraryReadGrant](../../apps/api/src/jm.controller.ts)

[op791](jm.md#op791) · 原始请求体未绑定解析器及成功响应

### r327

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/:libraryId/rename` · [JmController.renameLibrary](../../apps/api/src/jm.controller.ts)

[op786](jm.md#op786) · 原始请求体未绑定解析器及成功响应

### r328

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/:libraryId/restore` · [JmController.restoreLibrary](../../apps/api/src/jm.controller.ts)

[op790](jm.md#op790) · 原始请求体未绑定解析器及成功响应

### r329

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/:libraryId/uploads` · [JmController.createUpload](../../apps/api/src/jm.controller.ts)

[op797](jm.md#op797) · 原始请求体未绑定解析器及成功响应

### r330

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/:libraryId/uploads/:uploadId/complete` · [JmController.completeUpload](../../apps/api/src/jm.controller.ts)

[op799](jm.md#op799) · 原始请求体未绑定解析器及成功响应

### r331

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/:libraryId/uploads/:uploadId/grant` · [JmController.renewUploadGrant](../../apps/api/src/jm.controller.ts)

[op798](jm.md#op798) · 原始请求体未绑定解析器及成功响应

### r332

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library/default` · [JmController.setDefaultLibrary](../../apps/api/src/jm.controller.ts)

[op787](jm.md#op787)、[op788](jm.md#op788) · 原始请求体未绑定解析器及成功响应

### r333

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/credentials` · [ModelConfigController.createCredential](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r334

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/credentials/:alias/revoke` · [ModelConfigController.revokeCredential](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r335

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/credentials/:alias/rotate` · [ModelConfigController.rotateCredential](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r336

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles` · [ModelConfigController.createProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r337

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles/:profileKey/authorization` · [ModelConfigController.setAuthorization](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r338

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles/:profileKey/disable` · [ModelConfigController.disableProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r339

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles/:profileKey/enable` · [ModelConfigController.enableProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r340

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles/:profileKey/publish` · [ModelConfigController.publishProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r341

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles/:profileKey/rollback` · [ModelConfigController.rollbackProfile](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r342

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/invocations` · [ProjectGenerationController.submitInvocation](../../apps/api/src/model-gateway.controller.ts)

[op59](ic.md#op59)、[op1039](shared.md#op1039)、[op1040](shared.md#op1040) · 原始请求体未绑定解析器及成功响应

### r343

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/invocations/:invocationId/cancel` · [ProjectGenerationController.cancelInvocation](../../apps/api/src/model-gateway.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r344

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/invocations/stream` · [ProjectGenerationController.streamInvocation](../../apps/api/src/model-gateway.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r345

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/selections/:purpose/reset` · [ModelSelectionController.resetSelection](../../apps/api/src/model-selection.controller.ts)

[op299](ic.md#op299)、[op1046](shared.md#op1046)、[op1047](shared.md#op1047) · 原始请求体未绑定解析器及成功响应

### r346

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/entries` · [PersonalAssetsController.createEntry](../../apps/api/src/personal-assets/controller.ts)

[op131](ic.md#op131)、[op236](ic.md#op236)、[op272](ic.md#op272)、[op1137](shared.md#op1137) · 原始请求体未绑定解析器及成功响应

### r347

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/entries/:entryId/delete` · [PersonalAssetsController.deleteEntry](../../apps/api/src/personal-assets/controller.ts)

[op140](ic.md#op140)、[op274](ic.md#op274)、[op1139](shared.md#op1139) · 原始请求体未绑定解析器及成功响应

### r348

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/entries/:entryId/read-grants` · [PersonalAssetsController.readGrant](../../apps/api/src/personal-assets/controller.ts)

[op281](ic.md#op281)、[op282](ic.md#op282)、[op320](ic.md#op320)、[op1144](shared.md#op1144)、[op1146](shared.md#op1146) · 原始请求体未绑定解析器及成功响应

### r349

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/entries/:entryId/references` · [PersonalAssetsController.createReference](../../apps/api/src/personal-assets/controller.ts)

[op277](ic.md#op277)、[op1142](shared.md#op1142) · 原始请求体未绑定解析器及成功响应

### r350

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/entries/:entryId/references/:referenceId/delete` · [PersonalAssetsController.deleteReference](../../apps/api/src/personal-assets/controller.ts)

[op278](ic.md#op278)、[op1143](shared.md#op1143) · 原始请求体未绑定解析器及成功响应

### r351

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/entries/:entryId/update` · [PersonalAssetsController.updateEntry](../../apps/api/src/personal-assets/controller.ts)

[op139](ic.md#op139)、[op273](ic.md#op273)、[op1138](shared.md#op1138) · 原始请求体未绑定解析器及成功响应

### r352

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/export` · [PersonalAssetsController.exportPackage](../../apps/api/src/personal-assets/controller.ts)

[op280](ic.md#op280)、[op1145](shared.md#op1145) · 原始请求体未绑定解析器及成功响应

### r353

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/import` · [PersonalAssetsController.importPackage](../../apps/api/src/personal-assets/controller.ts)

[op279](ic.md#op279)、[op1136](shared.md#op1136) · 原始请求体未绑定解析器及成功响应

### r354

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/reconcile` · [PersonalAssetsController.reconcile](../../apps/api/src/personal-assets/controller.ts)

[op276](ic.md#op276)、[op1141](shared.md#op1141) · 原始请求体未绑定解析器及成功响应

### r355

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets/sync` · [PersonalAssetsController.sync](../../apps/api/src/personal-assets/controller.ts)

[op275](ic.md#op275)、[op1140](shared.md#op1140) · 原始请求体未绑定解析器及成功响应

### r356

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects` · [AccessController.createProject](../../apps/api/src/access.controller.ts)

[op1002](shared.md#op1002)、[op1004](shared.md#op1004)、[op1005](shared.md#op1005) · 原始请求体未绑定解析器及成功响应

### r357

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/renders/:renderId/verify` · [AnimationController.verifyRender](../../apps/api/src/animation-http.controller.ts)

[op468](cy.md#op468) · 未绑定响应或非 JSON 传输

### r358

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/snapshots` · [AnimationController.createSnapshot](../../apps/api/src/animation-http.controller.ts)

[op463](cy.md#op463) · 原始请求体未绑定解析器及成功响应

### r359

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/snapshots/:snapshotId/preview` · [AnimationController.renderPreview](../../apps/api/src/animation-http.controller.ts)

[op465](cy.md#op465) · 未绑定响应或非 JSON 传输

### r360

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/snapshots/:snapshotId/render` · [AnimationController.renderFinal](../../apps/api/src/animation-http.controller.ts)

[op466](cy.md#op466) · 未绑定响应或非 JSON 传输

### r361

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations/spoken/prepare` · [AnimationController.prepareSpoken](../../apps/api/src/animation-http.controller.ts)

[op473](cy.md#op473)、[op475](cy.md#op475) · 原始请求体未绑定解析器及成功响应

### r362

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/references` · [AssetController.attachReference](../../apps/api/src/asset.controller.ts)

[op54](ic.md#op54) · 原始请求体未绑定解析器及成功响应

### r363

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/references/:referenceId/reconcile` · [AssetController.reconcileReference](../../apps/api/src/asset.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r364

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/replace` · [AssetController.replaceAsset](../../apps/api/src/asset.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r365

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/versions/:versionId/preview` · [AssetController.ensurePreviewProxy](../../apps/api/src/asset.controller.ts)

[op396](ic.md#op396)、[op434](cy.md#op434)、[op1066](shared.md#op1066) · 原始请求体未绑定解析器及成功响应

### r366

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/versions/:versionId/preview/cleanup` · [AssetController.cleanupPreviewProxy](../../apps/api/src/asset.controller.ts)

[op1074](shared.md#op1074) · 原始请求体未绑定解析器及成功响应

### r367

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/versions/:versionId/preview/lease/release` · [AssetController.releasePreviewLease](../../apps/api/src/asset.controller.ts)

[op397](ic.md#op397)、[op1073](shared.md#op1073) · 原始请求体未绑定解析器及成功响应

### r368

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/versions/:versionId/preview/map` · [AssetController.mapPreviewTime](../../apps/api/src/asset.controller.ts)

[op1072](shared.md#op1072) · 原始请求体未绑定解析器及成功响应

### r369

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/:assetId/versions/:versionId/read-grants` · [AssetController.issueReadGrant](../../apps/api/src/asset.controller.ts)

[op172](ic.md#op172)、[op199](ic.md#op199)、[op201](ic.md#op201)、[op223](ic.md#op223)、[op317](ic.md#op317)、[op326](ic.md#op326)、[op330](ic.md#op330)、[op394](ic.md#op394)、[op430](cy.md#op430)、[op436](cy.md#op436)、[op456](cy.md#op456)、[op504](cy.md#op504)、[op530](cy.md#op530)、[op552](cy.md#op552)、[op1068](shared.md#op1068) · 原始请求体未绑定解析器及成功响应

### r370

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/reconcile` · [AssetController.reconcileOutbox](../../apps/api/src/asset.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r371

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/uploads` · [AssetController.createUpload](../../apps/api/src/asset.controller.ts)

[op177](ic.md#op177)、[op188](ic.md#op188)、[op327](ic.md#op327)、[op332](ic.md#op332)、[op356](ic.md#op356)、[op480](cy.md#op480)、[op487](cy.md#op487)、[op500](cy.md#op500)、[op527](cy.md#op527)、[op611](cy.md#op611)、[op613](cy.md#op613)、[op615](cy.md#op615)、[op695](cy.md#op695)、[op697](cy.md#op697)、[op735](cy.md#op735)、[op1126](shared.md#op1126) · 原始请求体未绑定解析器及成功响应

### r372

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/uploads/:uploadId/complete` · [AssetController.completeUpload](../../apps/api/src/asset.controller.ts)

[op179](ic.md#op179)、[op328](ic.md#op328)、[op333](ic.md#op333)、[op357](ic.md#op357)、[op481](cy.md#op481)、[op488](cy.md#op488)、[op501](cy.md#op501)、[op528](cy.md#op528)、[op612](cy.md#op612)、[op614](cy.md#op614)、[op616](cy.md#op616)、[op696](cy.md#op696)、[op698](cy.md#op698)、[op736](cy.md#op736)、[op1129](shared.md#op1129) · 原始请求体未绑定解析器及成功响应

### r373

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets/uploads/:uploadId/grant` · [AssetController.renewUploadGrant](../../apps/api/src/asset.controller.ts)

[op178](ic.md#op178)、[op1128](shared.md#op1128) · 未绑定响应或非 JSON 传输

### r374

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries` · [DeliveryController.createArchive](../../apps/api/src/delivery.controller.ts)

[op1088](shared.md#op1088) · 原始请求体未绑定解析器及成功响应

### r375

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries/:archiveId/items/:itemId/download-grants` · [DeliveryController.issueDownloadGrant](../../apps/api/src/delivery.controller.ts)

[op1090](shared.md#op1090)、[op1091](shared.md#op1091)、[op1092](shared.md#op1092) · 原始请求体未绑定解析器及成功响应

### r376

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries/:archiveId/items/:itemId/download-grants/:grantId/renew` · [DeliveryController.renewDownloadGrant](../../apps/api/src/delivery.controller.ts)

[op1093](shared.md#op1093)、[op1094](shared.md#op1094) · 原始请求体未绑定解析器及成功响应

### r377

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries/:archiveId/retry` · [DeliveryController.retryArchive](../../apps/api/src/delivery.controller.ts)

[op1089](shared.md#op1089) · 原始请求体未绑定解析器及成功响应

### r378

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/depth-jobs` · [DepthController.submit](../../apps/api/src/depth.controller.ts)

[op387](ic.md#op387) · 原始请求体未绑定解析器及成功响应

### r379

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/depth-jobs/:jobId/cancel` · [DepthController.cancel](../../apps/api/src/depth.controller.ts)

[op390](ic.md#op390) · 未绑定响应或非 JSON 传输

### r380

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/depth-jobs/:jobId/reconcile` · [DepthController.reconcile](../../apps/api/src/depth.controller.ts)

[op389](ic.md#op389) · 未绑定响应或非 JSON 传输

### r381

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts` · [DraftController.createDraft](../../apps/api/src/draft.controller.ts)

[op1078](shared.md#op1078) · 原始请求体未绑定解析器及成功响应

### r382

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts/:draftId/authorization` · [DraftController.reauthorize](../../apps/api/src/draft.controller.ts)

[op1081](shared.md#op1081) · 未绑定响应或非 JSON 传输

### r383

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts/:draftId/download-grants` · [DraftController.downloadGrant](../../apps/api/src/draft.controller.ts)

[op1085](shared.md#op1085) · 原始请求体未绑定解析器及成功响应

### r384

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts/:draftId/playback-grants` · [DraftController.playbackGrant](../../apps/api/src/draft.controller.ts)

[op1084](shared.md#op1084) · 原始请求体未绑定解析器及成功响应

### r385

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts/:draftId/publish` · [DraftController.publish](../../apps/api/src/draft.controller.ts)

[op1082](shared.md#op1082) · 未绑定响应或非 JSON 传输

### r386

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts/:draftId/reconcile` · [DraftController.reconcile](../../apps/api/src/draft.controller.ts)

[op1080](shared.md#op1080) · 未绑定响应或非 JSON 传输

### r387

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts/:draftId/render-requests` · [DraftController.render](../../apps/api/src/draft.controller.ts)

[op1083](shared.md#op1083) · 原始请求体未绑定解析器及成功响应

### r388

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts/:draftId/versions` · [DraftController.saveVersion](../../apps/api/src/draft.controller.ts)

[op1079](shared.md#op1079) · 原始请求体未绑定解析器及成功响应

### r389

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/exports` · [EditorDeliveryController.createExport](../../apps/api/src/editor-delivery.controller.ts)

[op439](cy.md#op439)、[op440](cy.md#op440) · 原始请求体未绑定解析器及成功响应

### r390

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/exports/:exportId/items/:itemId/retry` · [EditorDeliveryController.retryExportItem](../../apps/api/src/editor-delivery.controller.ts)

[op749](cy.md#op749) · 原始请求体未绑定解析器及成功响应

### r391

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/handoffs` · [EditorDeliveryController.createHandoff](../../apps/api/src/editor-delivery.controller.ts)

[op747](cy.md#op747) · 原始请求体未绑定解析器及成功响应

### r392

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/init` · [EditorController.initEditor](../../apps/api/src/editor-http.controller.ts)

[op425](cy.md#op425) · 原始请求体未绑定解析器及成功响应

### r393

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/pause-trim/analyses` · [EditorController.createPauseTrimAnalysis](../../apps/api/src/editor-http.controller.ts)

[op428](cy.md#op428) · 原始请求体未绑定解析器及成功响应

### r394

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/revisions` · [EditorController.saveRevision](../../apps/api/src/editor-http.controller.ts)

[op426](cy.md#op426)、[op427](cy.md#op427)、[op474](cy.md#op474) · 原始请求体未绑定解析器及成功响应

### r395

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/sound/exports/:exportId/verify` · [SoundController.verifyExport](../../apps/api/src/sound-http.controller.ts)

[op730](cy.md#op730) · 未绑定响应或非 JSON 传输

### r396

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/sound/revisions` · [SoundController.save](../../apps/api/src/sound-http.controller.ts)

[op725](cy.md#op725)、[op726](cy.md#op726) · 原始请求体未绑定解析器及成功响应

### r397

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/sound/revisions/:revision/exports` · [SoundController.exportRevision](../../apps/api/src/sound-http.controller.ts)

[op727](cy.md#op727)、[op728](cy.md#op728) · 原始请求体未绑定解析器及成功响应

### r398

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits` · [EditApprovalController.create](../../apps/api/src/edit-approval.controller.ts)

[op538](cy.md#op538) · 原始请求体未绑定解析器及成功响应

### r399

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/annotations` · [EditRevisionController.createAnnotation](../../apps/api/src/edit-revision.controller.ts)

[op563](cy.md#op563) · 原始请求体未绑定解析器及成功响应

### r400

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/annotations/:annotationId/attachments/:attachmentId/remove` · [EditRevisionController.removeAttachment](../../apps/api/src/edit-revision.controller.ts)

[op564](cy.md#op564) · 未绑定响应或非 JSON 传输

### r401

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/approvals` · [EditApprovalController.approvals](../../apps/api/src/edit-approval.controller.ts)

[op542](cy.md#op542)、[op543](cy.md#op543)、[op544](cy.md#op544) · 原始请求体未绑定解析器及成功响应

### r402

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/layout-preview` · [EditRevisionController.layoutPreview](../../apps/api/src/edit-revision.controller.ts)

[op554](cy.md#op554)、[op557](cy.md#op557)、[op559](cy.md#op559)、[op569](cy.md#op569) · 原始请求体未绑定解析器及成功响应

### r403

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/patches/:patchId/apply` · [EditRevisionController.applyPatch](../../apps/api/src/edit-revision.controller.ts)

[op566](cy.md#op566) · 原始请求体未绑定解析器及成功响应

### r404

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/patches/:patchId/reject` · [EditRevisionController.rejectPatch](../../apps/api/src/edit-revision.controller.ts)

[op567](cy.md#op567) · 原始请求体未绑定解析器及成功响应

### r405

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/patches/generate` · [EditRevisionController.generatePatch](../../apps/api/src/edit-revision.controller.ts)

[op565](cy.md#op565)、[op574](cy.md#op574) · 原始请求体未绑定解析器及成功响应

### r406

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/pause` · [EditApprovalController.pause](../../apps/api/src/edit-approval.controller.ts)

[op620](cy.md#op620) · 原始请求体未绑定解析器及成功响应

### r407

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/rechoose` · [EditApprovalController.rechoose](../../apps/api/src/edit-approval.controller.ts)

[op545](cy.md#op545) · 原始请求体未绑定解析器及成功响应

### r408

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/remove` · [EditApprovalController.remove](../../apps/api/src/edit-approval.controller.ts)

[op548](cy.md#op548) · 原始请求体未绑定解析器及成功响应

### r409

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/resume` · [EditApprovalController.resume](../../apps/api/src/edit-approval.controller.ts)

[op621](cy.md#op621) · 原始请求体未绑定解析器及成功响应

### r410

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/revise` · [EditApprovalController.revise](../../apps/api/src/edit-approval.controller.ts)

[op547](cy.md#op547) · 原始请求体未绑定解析器及成功响应

### r411

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/revisions/undo` · [EditRevisionController.undoRevision](../../apps/api/src/edit-revision.controller.ts)

[op568](cy.md#op568) · 原始请求体未绑定解析器及成功响应

### r412

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId/revoke` · [EditApprovalController.revoke](../../apps/api/src/edit-approval.controller.ts)

[op546](cy.md#op546) · 原始请求体未绑定解析器及成功响应

### r413

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/executor/jobs` · [ExecutorController.createJob](../../apps/api/src/executor.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r414

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/executor/jobs/:jobId/cancel` · [ExecutorController.cancelJob](../../apps/api/src/executor.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r415

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/executor/jobs/:jobId/complete` · [ExecutorController.completeJob](../../apps/api/src/executor.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r416

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/executor/jobs/:jobId/start` · [ExecutorController.startJob](../../apps/api/src/executor.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r417

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs` · [FrameJobController.createFrameJob](../../apps/api/src/frame-job.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r418

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/authorization` · [FrameJobController.renewFrameJob](../../apps/api/src/frame-job.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r419

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/cancel` · [FrameJobController.cancelFrameJob](../../apps/api/src/frame-job.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r420

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/preview-links` · [FrameStudioController.issuePreviewLink](../../apps/api/src/frame-studio.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r421

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/preview-links/refresh` · [FrameStudioController.refreshPreviewLink](../../apps/api/src/frame-studio.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r422

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/preview-revoke` · [FrameStudioController.revokePreviewLink](../../apps/api/src/frame-studio.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r423

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/reconcile` · [FrameJobController.reconcileFrameJob](../../apps/api/src/frame-job.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r424

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/:jobId/retry` · [FrameJobController.retryFrameJob](../../apps/api/src/frame-job.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r425

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs/source-readiness` · [FrameStudioController.sourceReadiness](../../apps/api/src/frame-studio.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r426

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/:historyId/access` · [ProjectHistoryController.createAccess](../../apps/api/src/project-history.controller.ts)

[op632](cy.md#op632)、[op633](cy.md#op633) · 原始请求体未绑定解析器及成功响应

### r427

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/:historyId/recycle` · [ProjectHistoryController.recycle](../../apps/api/src/project-history.controller.ts)

[op634](cy.md#op634) · 原始请求体未绑定解析器及成功响应

### r428

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/:historyId/references` · [ProjectHistoryController.createReference](../../apps/api/src/project-history.controller.ts)

[op636](cy.md#op636) · 原始请求体未绑定解析器及成功响应

### r429

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/:historyId/references/:referenceId/release` · [ProjectHistoryController.releaseReference](../../apps/api/src/project-history.controller.ts)

[op637](cy.md#op637) · 原始请求体未绑定解析器及成功响应

### r430

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/:historyId/restore` · [ProjectHistoryController.restore](../../apps/api/src/project-history.controller.ts)

[op635](cy.md#op635) · 原始请求体未绑定解析器及成功响应

### r431

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/maintenance/purge` · [ProjectHistoryController.purge](../../apps/api/src/project-history.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r432

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history/tasks/:kind/:id/:action` · [ProjectHistoryController.changeTask](../../apps/api/src/project-history.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r433

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/analyze` · [HypitController.analyze](../../apps/api/src/hypit-remake/controller.ts)

[op322](ic.md#op322) · 未绑定响应或非 JSON 传输

### r434

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/builds` · [HypitRunsController.submit](../../apps/api/src/hypit-runs/controller.ts)

[op261](ic.md#op261) · 原始请求体未绑定解析器及成功响应

### r435

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/builds/:runId/cancel` · [HypitRunsController.cancel](../../apps/api/src/hypit-runs/controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r436

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/builds/:runId/transfer` · [HypitRunsController.transfer](../../apps/api/src/hypit-runs/controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r437

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/builds/prepare` · [HypitRunsController.prepare](../../apps/api/src/hypit-runs/controller.ts)

[op258](ic.md#op258) · 原始请求体未绑定解析器及成功响应

### r438

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/canvas` · [HypitController.canvas](../../apps/api/src/hypit-remake/controller.ts)

[op323](ic.md#op323) · 未绑定响应或非 JSON 传输

### r439

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/hypit/import` · [HypitController.importVideo](../../apps/api/src/hypit-remake/controller.ts)

[op319](ic.md#op319) · 未绑定响应或非 JSON 传输

### r440

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/bindings` · [ImageWorkflowController.bindConfigNode](../../apps/api/src/image-workflow.controller.ts)

[op151](ic.md#op151) · 原始请求体未绑定解析器及成功响应

### r441

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/drafts` · [ImageWorkflowController.draft](../../apps/api/src/image-workflow.controller.ts)

[op159](ic.md#op159)、[op160](ic.md#op160) · 原始请求体未绑定解析器及成功响应

### r442

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/runs` · [ImageWorkflowController.createRun](../../apps/api/src/image-workflow.controller.ts)

[op153](ic.md#op153)、[op164](ic.md#op164) · 原始请求体未绑定解析器及成功响应

### r443

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/runs/:runId/items/:itemId/cancel` · [ImageWorkflowController.cancelItem](../../apps/api/src/image-workflow.controller.ts)

[op157](ic.md#op157) · 原始请求体未绑定解析器及成功响应

### r444

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/runs/:runId/items/:itemId/check` · [ImageWorkflowController.checkItem](../../apps/api/src/image-workflow.controller.ts)

[op156](ic.md#op156) · 未绑定响应或非 JSON 传输

### r445

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/runs/:runId/items/:itemId/retry` · [ImageWorkflowController.retryItem](../../apps/api/src/image-workflow.controller.ts)

[op158](ic.md#op158) · 原始请求体未绑定解析器及成功响应

### r446

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/runs/:runId/refresh` · [ImageWorkflowController.refreshRun](../../apps/api/src/image-workflow.controller.ts)

[op155](ic.md#op155) · 未绑定响应或非 JSON 传输

### r447

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows/runs/preview` · [ImageWorkflowController.previewRun](../../apps/api/src/image-workflow.controller.ts)

[op154](ic.md#op154)、[op163](ic.md#op163) · 原始请求体未绑定解析器及成功响应

### r448

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks` · [JmController.createTask](../../apps/api/src/jm.controller.ts)

[op767](jm.md#op767)、[op768](jm.md#op768)、[op769](jm.md#op769)、[op770](jm.md#op770)、[op771](jm.md#op771) · 原始请求体未绑定解析器及成功响应

### r449

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/apply-library` · [JmController.applyLibrary](../../apps/api/src/jm.controller.ts)

[op776](jm.md#op776)、[op777](jm.md#op777)、[op778](jm.md#op778)、[op779](jm.md#op779) · 原始请求体未绑定解析器及成功响应

### r450

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/benchmark/read-grants` · [JmController.issueBenchmarkReadGrant](../../apps/api/src/jm.controller.ts)

[op825](jm.md#op825) · 原始请求体未绑定解析器及成功响应

### r451

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/benchmark/uploads` · [JmController.createBenchmarkUpload](../../apps/api/src/jm.controller.ts)

[op818](jm.md#op818) · 原始请求体未绑定解析器及成功响应

### r452

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/benchmark/uploads/:uploadId/complete` · [JmController.completeBenchmarkUpload](../../apps/api/src/jm.controller.ts)

[op820](jm.md#op820) · 原始请求体未绑定解析器及成功响应

### r453

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/benchmark/uploads/:uploadId/grant` · [JmController.renewBenchmarkUpload](../../apps/api/src/jm.controller.ts)

[op819](jm.md#op819) · 原始请求体未绑定解析器及成功响应

### r454

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/budget/requests/:requestId/mark-review` · [JmBudgetController.markBudgetReview](../../apps/api/src/jm-budget.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r455

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/budget/requests/:requestId/release` · [JmBudgetController.releaseBudget](../../apps/api/src/jm-budget.controller.ts)

[op907](jm.md#op907) · 原始请求体未绑定解析器及成功响应

### r456

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/budget/requests/:requestId/reverse` · [JmBudgetController.reverseBudget](../../apps/api/src/jm-budget.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r457

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/budget/requests/:requestId/settle` · [JmBudgetController.settleBudget](../../apps/api/src/jm-budget.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r458

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/budget/reserve` · [JmBudgetController.reserveBudget](../../apps/api/src/jm-budget.controller.ts)

[op906](jm.md#op906) · 原始请求体未绑定解析器及成功响应

### r459

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/calibrate` · [JmController.calibratePace](../../apps/api/src/jm.controller.ts)

[op835](jm.md#op835) · 原始请求体未绑定解析器及成功响应

### r460

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/copy-appearance` · [JmReferenceController.copyAppearance](../../apps/api/src/jm-reference.controller.ts)

[op895](jm.md#op895) · 原始请求体未绑定解析器及成功响应

### r461

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/delete` · [JmController.deleteTask](../../apps/api/src/jm.controller.ts)

[op993](jm.md#op993) · 原始请求体未绑定解析器及成功响应

### r462

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/draft` · [JmRoundController.saveDraft](../../apps/api/src/jm-round.controller.ts)

[op977](jm.md#op977)、[op978](jm.md#op978) · 原始请求体未绑定解析器及成功响应

### r463

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/final-compositions` · [JmFinalCompositionController.composeFinalVideo](../../apps/api/src/jm-final-composition.controller.ts)

[op965](jm.md#op965) · 已绑定成功 DTO

### r464

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/final-compositions/:compositionId/read-grants` · [JmFinalCompositionController.issueFinalCompositionReadGrant](../../apps/api/src/jm-final-composition.controller.ts)

[op966](jm.md#op966)、[op968](jm.md#op968)、[op969](jm.md#op969)、[op970](jm.md#op970)、[op971](jm.md#op971) · 已绑定成功 DTO

### r465

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/first-segment/complete` · [JmController.completeFirstSegmentUpload](../../apps/api/src/jm.controller.ts)

[op844](jm.md#op844)、[op845](jm.md#op845) · 原始请求体未绑定解析器及成功响应

### r466

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/first-segment/uploads` · [JmController.createFirstSegmentUpload](../../apps/api/src/jm.controller.ts)

[op843](jm.md#op843) · 原始请求体未绑定解析器及成功响应

### r467

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/generate` · [JmController.generateTask](../../apps/api/src/jm.controller.ts)

[op914](jm.md#op914)、[op915](jm.md#op915) · 原始请求体未绑定解析器及成功响应

### r468

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/generation/refresh` · [JmGenerationController.refreshGeneration](../../apps/api/src/jm-generation.controller.ts)

[op931](jm.md#op931) · 原始请求体未绑定解析器及成功响应

### r469

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/generation/remake` · [JmGenerationController.remakeGeneration](../../apps/api/src/jm-generation.controller.ts)

[op937](jm.md#op937)、[op940](jm.md#op940) · 原始请求体未绑定解析器及成功响应

### r470

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/generation/replace` · [JmGenerationController.replaceGeneration](../../apps/api/src/jm-generation.controller.ts)

[op918](jm.md#op918)、[op921](jm.md#op921) · 原始请求体未绑定解析器及成功响应

### r471

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/generation/stop` · [JmGenerationController.stopGeneration](../../apps/api/src/jm-generation.controller.ts)

[op932](jm.md#op932) · 原始请求体未绑定解析器及成功响应

### r472

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/generation/submit` · [JmGenerationController.submitGeneration](../../apps/api/src/jm-generation.controller.ts)

[op917](jm.md#op917)、[op919](jm.md#op919)、[op920](jm.md#op920)、[op925](jm.md#op925)、[op926](jm.md#op926)、[op927](jm.md#op927) · 原始请求体未绑定解析器及成功响应

### r473

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/media/:role/read-grants` · [JmController.issueTaskReadGrant](../../apps/api/src/jm.controller.ts)

[op794](jm.md#op794) · 原始请求体未绑定解析器及成功响应

### r474

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/pace-measurements` · [JmController.measurePace](../../apps/api/src/jm.controller.ts)

[op834](jm.md#op834) · 原始请求体未绑定解析器及成功响应

### r475

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/plan` · [JmController.planTask](../../apps/api/src/jm.controller.ts)

[op836](jm.md#op836) · 原始请求体未绑定解析器及成功响应

### r476

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/purge` · [JmController.purgeTask](../../apps/api/src/jm.controller.ts)

[op995](jm.md#op995) · 原始请求体未绑定解析器及成功响应

### r477

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/references/:role/attach` · [JmReferenceController.attachReference](../../apps/api/src/jm-reference.controller.ts)

[op886](jm.md#op886) · 原始请求体未绑定解析器及成功响应

### r478

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/references/:role/read-grants` · [JmReferenceController.issueReferenceReadGrant](../../apps/api/src/jm-reference.controller.ts)

[op889](jm.md#op889) · 原始请求体未绑定解析器及成功响应

### r479

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/references/:role/remove` · [JmReferenceController.removeReference](../../apps/api/src/jm-reference.controller.ts)

[op887](jm.md#op887) · 原始请求体未绑定解析器及成功响应

### r480

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/references/:role/uploads` · [JmReferenceController.createReferenceUpload](../../apps/api/src/jm-reference.controller.ts)

[op878](jm.md#op878)、[op879](jm.md#op879) · 原始请求体未绑定解析器及成功响应

### r481

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/references/:role/uploads/:uploadId/complete` · [JmReferenceController.completeReferenceUpload](../../apps/api/src/jm-reference.controller.ts)

[op884](jm.md#op884)、[op885](jm.md#op885) · 原始请求体未绑定解析器及成功响应

### r482

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/references/reconfirm` · [JmReferenceController.reconfirmReferences](../../apps/api/src/jm-reference.controller.ts)

[op888](jm.md#op888) · 原始请求体未绑定解析器及成功响应

### r483

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/restart` · [JmRoundController.restart](../../apps/api/src/jm-round.controller.ts)

[op979](jm.md#op979) · 原始请求体未绑定解析器及成功响应

### r484

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/restore` · [JmController.restoreTask](../../apps/api/src/jm.controller.ts)

[op994](jm.md#op994) · 原始请求体未绑定解析器及成功响应

### r485

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/rounds/:roundKey/read-grants` · [JmRoundController.issueRoundReadGrant](../../apps/api/src/jm-round.controller.ts)

[op982](jm.md#op982)、[op983](jm.md#op983) · 原始请求体未绑定解析器及成功响应

### r486

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/save-as-template` · [JmRoundController.saveAsTemplate](../../apps/api/src/jm-round.controller.ts)

[op986](jm.md#op986)、[op987](jm.md#op987) · 原始请求体未绑定解析器及成功响应

### r487

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segment-reviews/gate` · [JmSegmentReviewController.gateSegmentReviews](../../apps/api/src/jm-segment-review.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r488

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segments/:index/confirm` · [JmSegmentReviewController.confirmSegment](../../apps/api/src/jm-segment-review.controller.ts)

[op950](jm.md#op950) · 原始请求体未绑定解析器及成功响应

### r489

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segments/:index/read-grants` · [JmSegmentReviewController.issueSegmentReadGrant](../../apps/api/src/jm-segment-review.controller.ts)

[op922](jm.md#op922)、[op933](jm.md#op933)、[op952](jm.md#op952)、[op954](jm.md#op954) · 原始请求体未绑定解析器及成功响应

### r490

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segments/:index/restore` · [JmSegmentReviewController.restoreSegmentVersion](../../apps/api/src/jm-segment-review.controller.ts)

[op951](jm.md#op951) · 原始请求体未绑定解析器及成功响应

### r491

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segments/:index/review` · [JmSegmentReviewController.startSegmentReview](../../apps/api/src/jm-segment-review.controller.ts)

[op948](jm.md#op948)、[op949](jm.md#op949) · 原始请求体未绑定解析器及成功响应

### r492

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segments/:index/uploads` · [JmSegmentReviewController.createSegmentUpload](../../apps/api/src/jm-segment-review.controller.ts)

[op945](jm.md#op945) · 原始请求体未绑定解析器及成功响应

### r493

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segments/:index/uploads/:uploadId/complete` · [JmSegmentReviewController.completeSegmentUpload](../../apps/api/src/jm-segment-review.controller.ts)

[op947](jm.md#op947) · 原始请求体未绑定解析器及成功响应

### r494

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segments/:index/uploads/:uploadId/grant` · [JmSegmentReviewController.renewSegmentUpload](../../apps/api/src/jm-segment-review.controller.ts)

[op946](jm.md#op946) · 原始请求体未绑定解析器及成功响应

### r495

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/tail-frame` · [JmController.extractTailFrame](../../apps/api/src/jm.controller.ts)

[op846](jm.md#op846)、[op847](jm.md#op847) · 原始请求体未绑定解析器及成功响应

### r496

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/tail-frame/read-grant` · [JmController.issueTailFrameReadGrant](../../apps/api/src/jm.controller.ts)

[op848](jm.md#op848) · 原始请求体未绑定解析器及成功响应

### r497

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/tour/optimize` · [JmController.optimizeTourPending](../../apps/api/src/jm.controller.ts)

[op862](jm.md#op862)、[op876](jm.md#op876) · 原始请求体未绑定解析器及成功响应

### r498

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/transcribe` · [JmController.transcribeTask](../../apps/api/src/jm.controller.ts)

[op823](jm.md#op823) · 原始请求体未绑定解析器及成功响应

### r499

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/transcription/punctuation-preview` · [JmController.previewPunctuation](../../apps/api/src/jm.controller.ts)

[op824](jm.md#op824) · 原始请求体未绑定解析器及成功响应

### r500

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/wardrobe/extract` · [JmReferenceController.extractWardrobe](../../apps/api/src/jm-reference.controller.ts)

[op892](jm.md#op892) · 原始请求体未绑定解析器及成功响应

### r501

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/wardrobe/read-grants` · [JmReferenceController.issueWardrobeReadGrant](../../apps/api/src/jm-reference.controller.ts)

[op893](jm.md#op893) · 原始请求体未绑定解析器及成功响应

### r502

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/library/items` · [LibraryController.uploadItem](../../apps/api/src/library-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r503

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/library/selection/compare` · [LibraryController.compareSelection](../../apps/api/src/library-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r504

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/library/selection/jobs/:jobId/cancel` · [LibraryController.cancelJob](../../apps/api/src/library-http.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r505

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/library/selection/jobs/:jobId/commit` · [LibraryController.commitJob](../../apps/api/src/library-http.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r506

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/library/selection/prepare` · [LibraryController.prepareSelection](../../apps/api/src/library-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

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

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r511

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate` · [ProjectGenerationController.generateProjectArtifacts](../../apps/api/src/video-order.controller.ts)

[op5](ic.md#op5)、[op64](ic.md#op64)、[op71](ic.md#op71)、[op75](ic.md#op75)、[op88](ic.md#op88)、[op91](ic.md#op91)、[op168](ic.md#op168)、[op193](ic.md#op193)、[op208](ic.md#op208)、[op314](ic.md#op314) · 原始请求体未绑定解析器及成功响应

### r512

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate/preflight` · [ProjectGenerationController.preflightProjectGeneration](../../apps/api/src/model-gateway.controller.ts)

[op4](ic.md#op4)、[op63](ic.md#op63)、[op70](ic.md#op70)、[op192](ic.md#op192)、[op207](ic.md#op207) · 原始请求体未绑定解析器及成功响应

### r513

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate/recover` · [ProjectGenerationController.recoverImage](../../apps/api/src/model-gateway.controller.ts)

[op79](ic.md#op79)、[op170](ic.md#op170) · 原始请求体未绑定解析器及成功响应

### r514

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate/video/cancel` · [ProjectGenerationController.cancel](../../apps/api/src/video-order.controller.ts)

[op196](ic.md#op196) · 原始请求体未绑定解析器及成功响应

### r515

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate/video/collect` · [ProjectGenerationController.collect](../../apps/api/src/video-order.controller.ts)

[op66](ic.md#op66)、[op90](ic.md#op90)、[op195](ic.md#op195)、[op205](ic.md#op205)、[op316](ic.md#op316) · 原始请求体未绑定解析器及成功响应

### r516

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate/video/quote` · [ProjectGenerationController.quote](../../apps/api/src/video-order.controller.ts)

[op69](ic.md#op69)、[op81](ic.md#op81)、[op203](ic.md#op203)、[op209](ic.md#op209)、[op329](ic.md#op329) · 原始请求体未绑定解析器及成功响应

### r517

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/generate/video/recover` · [ProjectGenerationController.recover](../../apps/api/src/video-order.controller.ts)

[op68](ic.md#op68)、[op89](ic.md#op89)、[op194](ic.md#op194)、[op206](ic.md#op206)、[op315](ic.md#op315) · 原始请求体未绑定解析器及成功响应

### r518

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/ocr` · [ProjectGenerationController.ocrProjectSample](../../apps/api/src/model-gateway.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r519

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/vision` · [ProjectGenerationController.visionProjectSample](../../apps/api/src/model-gateway.controller.ts)

[op77](ic.md#op77) · 原始请求体未绑定解析器及成功响应

### r520

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/models/vision/recover` · [ProjectGenerationController.recoverVision](../../apps/api/src/model-gateway.controller.ts)

[op78](ic.md#op78) · 原始请求体未绑定解析器及成功响应

### r521

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects` · [PopostController.createProject](../../apps/api/src/popost/controller.ts)

[op343](ic.md#op343)、[op354](ic.md#op354) · 原始请求体未绑定解析器及成功响应

### r522

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects/:popostId/previews` · [PopostController.createPreview](../../apps/api/src/popost/controller.ts)

[op345](ic.md#op345) · 原始请求体未绑定解析器及成功响应

### r523

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects/:popostId/renders` · [PopostController.createRender](../../apps/api/src/popost/controller.ts)

[op346](ic.md#op346) · 原始请求体未绑定解析器及成功响应

### r524

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects/:popostId/renders/:renderId/download-grants` · [PopostController.downloadGrant](../../apps/api/src/popost/controller.ts)

[op348](ic.md#op348) · 原始请求体未绑定解析器及成功响应

### r525

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost/projects/:popostId/renders/:renderId/retry` · [PopostController.retryRender](../../apps/api/src/popost/controller.ts)

[op347](ic.md#op347) · 原始请求体未绑定解析器及成功响应

### r526

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/analyses` · [ReferenceController.analyze](../../apps/api/src/reference.controller.ts)

[op513](cy.md#op513) · 原始请求体未绑定解析器及成功响应

### r527

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/analyses/:analysisId/proposals` · [ReferenceController.createProposal](../../apps/api/src/reference.controller.ts)

[op515](cy.md#op515) · 原始请求体未绑定解析器及成功响应

### r528

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/layout-proposals` · [ReferenceController.createLayoutProposal](../../apps/api/src/reference.controller.ts)

[op516](cy.md#op516) · 原始请求体未绑定解析器及成功响应

### r529

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/proposals/:proposalId/activate` · [ReferenceController.activateProposal](../../apps/api/src/reference.controller.ts)

[op518](cy.md#op518) · 原始请求体未绑定解析器及成功响应

### r530

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals/vision` · [ReferenceController.vision](../../apps/api/src/reference.controller.ts)

[op522](cy.md#op522) · 原始请求体未绑定解析器及成功响应

### r531

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans` · [RemakePlanController.createPlan](../../apps/api/src/remake-plan/controller.ts)

[op371](ic.md#op371) · 原始请求体未绑定解析器及成功响应

### r532

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/analysis/cancel` · [RemakePlanController.cancelAnalysis](../../apps/api/src/remake-plan/controller.ts)

[op375](ic.md#op375) · 原始请求体未绑定解析器及成功响应

### r533

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/analysis/reconcile` · [RemakePlanController.reconcileAnalysis](../../apps/api/src/remake-plan/controller.ts)

[op374](ic.md#op374) · 原始请求体未绑定解析器及成功响应

### r534

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/analyze` · [RemakePlanController.reanalyze](../../apps/api/src/remake-plan/controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r535

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/exports` · [RemakePlanController.createExport](../../apps/api/src/remake-plan/controller.ts)

[op377](ic.md#op377) · 原始请求体未绑定解析器及成功响应

### r536

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/previews` · [RemakePlanController.createPreview](../../apps/api/src/remake-plan/controller.ts)

[op376](ic.md#op376) · 原始请求体未绑定解析器及成功响应

### r537

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/runs/:runId/cancel` · [RemakePlanController.cancelRun](../../apps/api/src/remake-plan/controller.ts)

[op378](ic.md#op378) · 原始请求体未绑定解析器及成功响应

### r538

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/runs/:runId/download-grants` · [RemakePlanController.downloadGrant](../../apps/api/src/remake-plan/controller.ts)

[op380](ic.md#op380) · 原始请求体未绑定解析器及成功响应

### r539

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/runs/:runId/recover` · [RemakePlanController.recoverRun](../../apps/api/src/remake-plan/controller.ts)

[op379](ic.md#op379) · 原始请求体未绑定解析器及成功响应

### r540

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans/:planId/shots/:shotIndex/review` · [RemakePlanController.reviewShot](../../apps/api/src/remake-plan/controller.ts)

[op373](ic.md#op373) · 原始请求体未绑定解析器及成功响应

### r541

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-references` · [RemakeController.importReference](../../apps/api/src/remake.controller.ts)

[op362](ic.md#op362)、[op366](ic.md#op366) · 原始请求体未绑定解析器及成功响应

### r542

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-references/:referenceId/frames` · [RemakeController.createFrame](../../apps/api/src/remake.controller.ts)

[op364](ic.md#op364) · 原始请求体未绑定解析器及成功响应

### r543

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-references/:referenceId/frames/:frameId/reconcile` · [RemakeController.reconcileFrame](../../apps/api/src/remake.controller.ts)

[op365](ic.md#op365) · 未绑定响应或非 JSON 传输

### r544

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/render-sandbox/ast-check` · [RenderSandboxController.checkFragment](../../apps/api/src/render-sandbox.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r545

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/render-sandbox/preflight` · [RenderSandboxController.preflightRecipe](../../apps/api/src/render-sandbox.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r546

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/scripts` · [ScriptPairingController.addScript](../../apps/api/src/script-pairing-http.controller.ts)

[op491](cy.md#op491) · 原始请求体未绑定解析器及成功响应

### r547

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/scripts/:scriptId/remove` · [ScriptPairingController.removeScript](../../apps/api/src/script-pairing-http.controller.ts)

[op493](cy.md#op493) · 未绑定响应或非 JSON 传输

### r548

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/scripts/:scriptId/rename` · [ScriptPairingController.renameScript](../../apps/api/src/script-pairing-http.controller.ts)

[op492](cy.md#op492) · 原始请求体未绑定解析器及成功响应

### r549

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/videos` · [ScriptPairingController.addVideo](../../apps/api/src/script-pairing-http.controller.ts)

[op490](cy.md#op490) · 原始请求体未绑定解析器及成功响应

### r550

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/videos/:videoId/choice` · [ScriptPairingController.setChoice](../../apps/api/src/script-pairing-http.controller.ts)

[op494](cy.md#op494) · 原始请求体未绑定解析器及成功响应

### r551

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/videos/:videoId/draft/corrections` · [ScriptPairingController.saveCorrections](../../apps/api/src/script-pairing-http.controller.ts)

[op498](cy.md#op498) · 原始请求体未绑定解析器及成功响应

### r552

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/videos/:videoId/draft/refresh` · [ScriptPairingController.refreshDraft](../../apps/api/src/script-pairing-http.controller.ts)

[op497](cy.md#op497) · 未绑定响应或非 JSON 传输

### r553

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/videos/:videoId/manuscript` · [ScriptPairingController.saveManuscript](../../apps/api/src/script-pairing-http.controller.ts)

[op495](cy.md#op495) · 原始请求体未绑定解析器及成功响应

### r554

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings/videos/:videoId/transcriptions` · [ScriptPairingController.transcribe](../../apps/api/src/script-pairing-http.controller.ts)

[op496](cy.md#op496) · 原始请求体未绑定解析器及成功响应

### r555

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos` · [ScriptVideoController.create](../../apps/api/src/script-video/controller.ts)

[op404](ic.md#op404)、[op419](ic.md#op419) · 原始请求体未绑定解析器及成功响应

### r556

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/renders` · [ScriptVideoController.createRender](../../apps/api/src/script-video/controller.ts)

[op413](ic.md#op413) · 原始请求体未绑定解析器及成功响应

### r557

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/renders/:renderId/archive` · [ScriptVideoController.createArchive](../../apps/api/src/script-video/controller.ts)

[op415](ic.md#op415) · 原始请求体未绑定解析器及成功响应

### r558

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/renders/:renderId/archive/download-grants` · [ScriptVideoController.downloadGrant](../../apps/api/src/script-video/controller.ts)

[op418](ic.md#op418) · 原始请求体未绑定解析器及成功响应

### r559

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/renders/:renderId/archive/retry` · [ScriptVideoController.retryArchive](../../apps/api/src/script-video/controller.ts)

[op417](ic.md#op417) · 原始请求体未绑定解析器及成功响应

### r560

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/renders/:renderId/retry` · [ScriptVideoController.retryRender](../../apps/api/src/script-video/controller.ts)

[op414](ic.md#op414) · 原始请求体未绑定解析器及成功响应

### r561

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/tasks/retry` · [ScriptVideoController.retryTasks](../../apps/api/src/script-video/controller.ts)

[op408](ic.md#op408)、[op410](ic.md#op410)、[op411](ic.md#op411) · 原始请求体未绑定解析器及成功响应

### r562

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/:copyId/tasks/stop` · [ScriptVideoController.stopTasks](../../apps/api/src/script-video/controller.ts)

[op407](ic.md#op407) · 原始请求体未绑定解析器及成功响应

### r563

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos/preview` · [ScriptVideoController.preview](../../apps/api/src/script-video/controller.ts)

[op401](ic.md#op401) · 原始请求体未绑定解析器及成功响应

### r564

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks` · [TaskController.createTask](../../apps/api/src/task.controller.ts)

[op1180](shared.md#op1180) · 原始请求体未绑定解析器及成功响应

### r565

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks/:taskId/approve` · [TaskController.approveTask](../../apps/api/src/task.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r566

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks/:taskId/authorization` · [TaskController.updateAuthorization](../../apps/api/src/task.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r567

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks/:taskId/cancel` · [TaskController.cancelTask](../../apps/api/src/task.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r568

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks/:taskId/reconcile` · [TaskController.reconcileTask](../../apps/api/src/task.controller.ts)

[op1182](shared.md#op1182) · 未绑定响应或非 JSON 传输

### r569

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows` · [WorkflowController.createWorkflow](../../apps/api/src/workflows/workflow.controller.ts)

[op1055](shared.md#op1055)、[op1063](shared.md#op1063) · 原始请求体未绑定解析器及成功响应

### r570

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/:workflowId/runs` · [WorkflowController.createRun](../../apps/api/src/workflows/workflow.controller.ts)

[op1056](shared.md#op1056)、[op1057](shared.md#op1057) · 原始请求体未绑定解析器及成功响应

### r571

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/:workflowId/versions` · [WorkflowController.updateWorkflow](../../apps/api/src/workflows/workflow.controller.ts)

[op1064](shared.md#op1064) · 原始请求体未绑定解析器及成功响应

### r572

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/runs/:runId/advance` · [WorkflowController.advanceRun](../../apps/api/src/workflows/workflow.controller.ts)

[op1058](shared.md#op1058) · 未绑定响应或非 JSON 传输

### r573

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/runs/:runId/resume` · [WorkflowController.resumeRun](../../apps/api/src/workflows/workflow.controller.ts)

[op1059](shared.md#op1059) · 未绑定响应或非 JSON 传输

### r574

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows/runs/:runId/steps/:stepId/decision` · [WorkflowController.decideStep](../../apps/api/src/workflows/workflow.controller.ts)

[op1060](shared.md#op1060) · 原始请求体未绑定解析器及成功响应

### r575

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts` · [PromptController.createPrompt](../../apps/api/src/prompt-http.controller.ts)

[op229](ic.md#op229)、[op1154](shared.md#op1154) · 原始请求体未绑定解析器及成功响应

### r576

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/:promptId/delete` · [PromptController.deletePromptAlias](../../apps/api/src/prompt-http.controller.ts)

[op231](ic.md#op231)、[op1156](shared.md#op1156) · 已绑定成功 DTO

### r577

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/:promptId/references` · [PromptController.createReference](../../apps/api/src/prompt-http.controller.ts)

[op232](ic.md#op232)、[op1157](shared.md#op1157) · 原始请求体未绑定解析器及成功响应

### r578

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/:promptId/update` · [PromptController.updatePromptAlias](../../apps/api/src/prompt-http.controller.ts)

[op230](ic.md#op230)、[op1155](shared.md#op1155) · 原始请求体未绑定解析器及成功响应

### r579

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/categories` · [PromptController.createCategory](../../apps/api/src/prompt-http.controller.ts)

[op226](ic.md#op226)、[op1151](shared.md#op1151) · 原始请求体未绑定解析器及成功响应

### r580

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/categories/:categoryCode/sync` · [PromptController.syncCategory](../../apps/api/src/prompt-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r581

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts/categories/:categoryCode/update` · [PromptController.updateCategoryAlias](../../apps/api/src/prompt-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r582

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/analyses` · [SpeechGatewayController.submitAnalysis](../../apps/api/src/speech-gateway.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r583

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/analyses/:analysisId/cancel` · [SpeechGatewayController.cancelAnalysis](../../apps/api/src/speech-gateway.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r584

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/syntheses` · [SpeechGatewayController.submitSynthesis](../../apps/api/src/speech-gateway.controller.ts)

[op61](ic.md#op61) · 原始请求体未绑定解析器及成功响应

### r585

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/transcriptions` · [SpeechGatewayController.submitTranscription](../../apps/api/src/speech-gateway.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r586

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/transcriptions/:transcriptionId/cancel` · [SpeechGatewayController.cancelTranscription](../../apps/api/src/speech-gateway.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r587

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/templates` · [TemplateController.createTemplate](../../apps/api/src/template.controller.ts)

[op161](ic.md#op161)、[op470](cy.md#op470) · 原始请求体未绑定解析器及成功响应

### r588

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/templates/:templateId/copy` · [TemplateController.copyTemplate](../../apps/api/src/template.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r589

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/templates/:templateId/retire` · [TemplateController.retireTemplate](../../apps/api/src/template.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r590

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/usage/pricing-rules` · [UsageController.createPricingRule](../../apps/api/src/usage.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r591

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/usage/reversals` · [UsageController.reverseReservation](../../apps/api/src/usage.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r592

`POST /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/usage/reviews/:reviewId/actions` · [UsageController.applyReviewAction](../../apps/api/src/usage.controller.ts)

[op305](ic.md#op305)、[op1033](shared.md#op1033)、[op1185](shared.md#op1185)、[op1186](shared.md#op1186)、[op1187](shared.md#op1187) · 原始请求体未绑定解析器及成功响应

### r593

`POST /v1/workbench/workspaces/:workspaceId/workbenches/ic/canvas-library/:canvasId/nodes/:nodeId` · [CanvasLibraryController.save](../../apps/api/src/canvas-library/controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r594

`POST /v1/workbench/workspaces/:workspaceId/workbenches/ic/projects/:projectId/generation-history` · [GenerationHistoryController.change](../../apps/api/src/generation-history.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r595

`POST /v1/workbench/workspaces/:workspaceId/workbenches/ic/projects/:projectId/generation-history/visibility` · [GenerationHistoryController.visibility](../../apps/api/src/generation-history.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r596

`POST /v1/workbench/workspaces/:workspaceId/workbenches/ic/projects/:projectId/speech/voice-clones/:action` · [SpeechGatewayController.voiceClone](../../apps/api/src/speech-gateway.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r597

`POST /v1/workspaces/:workspaceId/roles/assign` · [RolesController.assign](../../apps/api/src/access-roles.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r598

`POST /v1/workspaces/:workspaceId/roles/opening` · [RolesController.opening](../../apps/api/src/access-roles.controller.ts)

未匹配直连模板 · 未绑定响应或非 JSON 传输

### r599

`PUT /v1/platform/models/admin/profiles/:profileKey` · [ModelConfigController.updatePlatformDraft](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r600

`PUT /v1/workbench/workspaces/:workspaceId/admin/settings` · [AdminConsoleController.updateSettings](../../apps/api/src/admin-console.controller.ts)

[op291](ic.md#op291)、[op1023](shared.md#op1023) · 已绑定成功 DTO

### r601

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/document` · [CanvasController.saveCanvasDocument](../../apps/api/src/canvas-http.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r602

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin/profiles/:profileKey` · [ModelConfigController.updateDraft](../../apps/api/src/model-config.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应

### r603

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/selections/:purpose` · [ModelSelectionController.upsertSelection](../../apps/api/src/model-selection.controller.ts)

[op298](ic.md#op298)、[op1044](shared.md#op1044)、[op1045](shared.md#op1045) · 原始请求体未绑定解析器及成功响应

### r604

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/system-prompts` · [ModelSelectionController.saveSystemPrompts](../../apps/api/src/model-selection.controller.ts)

[op301](ic.md#op301)、[op1050](shared.md#op1050) · 原始请求体未绑定解析器及成功响应

### r605

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId` · [JmController.updateTask](../../apps/api/src/jm.controller.ts)

[op772](jm.md#op772)、[op773](jm.md#op773)、[op774](jm.md#op774)、[op775](jm.md#op775)、[op905](jm.md#op905) · 原始请求体未绑定解析器及成功响应

### r606

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/budget` · [JmBudgetController.updateTaskBudget](../../apps/api/src/jm-budget.controller.ts)

[op903](jm.md#op903)、[op904](jm.md#op904) · 原始请求体未绑定解析器及成功响应

### r607

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/prompts` · [JmController.savePrompts](../../apps/api/src/jm.controller.ts)

[op841](jm.md#op841)、[op842](jm.md#op842) · 原始请求体未绑定解析器及成功响应

### r608

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/segments` · [JmController.saveSegments](../../apps/api/src/jm.controller.ts)

[op837](jm.md#op837) · 原始请求体未绑定解析器及成功响应

### r609

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks/:taskId/tour` · [JmController.saveTourPlan](../../apps/api/src/jm.controller.ts)

[op860](jm.md#op860)、[op861](jm.md#op861)、[op875](jm.md#op875) · 原始请求体未绑定解析器及成功响应

### r610

`PUT /v1/workbench/workspaces/:workspaceId/workbenches/:workbench/usage/budgets` · [UsageController.setBudget](../../apps/api/src/usage.controller.ts)

未匹配直连模板 · 原始请求体未绑定解析器及成功响应
