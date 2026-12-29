BEGIN;

ALTER TABLE "business"."import_preflights"
    DROP CONSTRAINT "import_preflights_format_check",
    ADD CONSTRAINT "import_preflights_format_check" CHECK (
        "format" IN ('infinite-canvas', 'cy-book', 'jm-task')
        OR ("format" = 'cy-studio-history' AND "workbench" = 'cy')
    );

ALTER TABLE "business"."project_imports"
    DROP CONSTRAINT "project_imports_format_check",
    ADD CONSTRAINT "project_imports_format_check" CHECK (
        "format" IN ('infinite-canvas', 'cy-book', 'jm-task')
        OR ("format" = 'cy-studio-history' AND "workbench" = 'cy')
    );

COMMIT;
