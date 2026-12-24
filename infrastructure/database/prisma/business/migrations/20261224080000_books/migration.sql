-- CreateTable
CREATE TABLE "business"."books" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "original_name" TEXT NOT NULL,
    "author" TEXT NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "page_count" INTEGER NOT NULL,
    "cover_page" INTEGER NOT NULL DEFAULT 1,
    "daily_enabled" BOOLEAN NOT NULL DEFAULT false,
    "daily_time" TEXT NOT NULL DEFAULT '08:00',
    "daily_anchor" TIMESTAMP(3) NOT NULL,
    "keywords" JSONB NOT NULL,
    "stage" TEXT NOT NULL DEFAULT 'ideas',
    "busy" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT NOT NULL DEFAULT '',
    "source_asset_id" TEXT NOT NULL,
    "source_version_link_id" TEXT NOT NULL,
    "source_version_id" TEXT NOT NULL,
    "source_reference_id" TEXT NOT NULL,
    "source_sha256" TEXT NOT NULL,
    "source_byte_size" BIGINT NOT NULL,
    "source_content_type" TEXT NOT NULL,
    "source_file_name" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "books_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "books_id_check" CHECK ("id" ~ '^[a-f0-9]{16}$'),
    CONSTRAINT "books_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "books_title_check" CHECK (
        char_length("title") BETWEEN 1 AND 180 AND char_length(btrim("title")) > 0
    ),
    CONSTRAINT "books_original_name_check" CHECK (
        char_length("original_name") BETWEEN 1 AND 255 AND char_length(btrim("original_name")) > 0
    ),
    CONSTRAINT "books_author_check" CHECK (char_length("author") <= 180),
    CONSTRAINT "books_version_check" CHECK ("version" >= 1),
    CONSTRAINT "books_page_count_check" CHECK ("page_count" BETWEEN 1 AND 1500),
    CONSTRAINT "books_cover_page_check" CHECK ("cover_page" >= 1 AND "cover_page" <= "page_count"),
    CONSTRAINT "books_daily_time_check" CHECK ("daily_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    CONSTRAINT "books_keywords_check" CHECK (jsonb_typeof("keywords") = 'array'),
    CONSTRAINT "books_stage_check" CHECK ("stage" IN ('ideas', 'references', 'drafts', 'runs')),
    CONSTRAINT "books_source_sha256_check" CHECK ("source_sha256" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "books_source_byte_size_check" CHECK (
        "source_byte_size" > 0 AND "source_byte_size" <= 150000000
    ),
    CONSTRAINT "books_source_content_type_check" CHECK ("source_content_type" = 'application/pdf')
);

-- CreateTable
CREATE TABLE "business"."book_pages" (
    "id" TEXT NOT NULL,
    "book_id" TEXT NOT NULL,
    "page" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "rotation" INTEGER NOT NULL DEFAULT 0,
    "orientation" TEXT NOT NULL,
    "width" DOUBLE PRECISION NOT NULL,
    "height" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "book_pages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "book_pages_book_id_page_key" UNIQUE ("book_id", "page"),
    CONSTRAINT "book_pages_page_check" CHECK ("page" >= 1),
    CONSTRAINT "book_pages_rotation_check" CHECK ("rotation" IN (0, 90, 180, 270)),
    CONSTRAINT "book_pages_orientation_check" CHECK ("orientation" IN ('portrait', 'landscape', 'square')),
    CONSTRAINT "book_pages_size_check" CHECK ("width" > 0 AND "height" > 0),
    CONSTRAINT "book_pages_book_id_fkey" FOREIGN KEY ("book_id") REFERENCES "business"."books"("id") ON DELETE CASCADE
);

-- CreateTable
CREATE TABLE "business"."book_page_images" (
    "id" TEXT NOT NULL,
    "book_id" TEXT NOT NULL,
    "page" INTEGER NOT NULL,
    "variant" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "content_type" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "book_page_images_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "book_page_images_page_check" CHECK ("page" >= 1),
    CONSTRAINT "book_page_images_variant_check" CHECK ("variant" IN ('cover', 'page')),
    CONSTRAINT "book_page_images_size_check" CHECK ("width" > 0 AND "height" > 0 AND "byte_size" > 0),
    CONSTRAINT "book_page_images_content_type_check" CHECK ("content_type" = 'image/jpeg'),
    CONSTRAINT "book_page_images_sha256_check" CHECK ("sha256" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "book_page_images_book_id_fkey" FOREIGN KEY ("book_id") REFERENCES "business"."books"("id") ON DELETE CASCADE,
    CONSTRAINT "book_page_images_book_page_fkey" FOREIGN KEY ("book_id", "page") REFERENCES "business"."book_pages"("book_id", "page") ON DELETE CASCADE
);

-- CreateIndex
CREATE INDEX "books_workspace_id_owner_namespace_workbench_idx"
ON "business"."books"("workspace_id", "owner_namespace", "workbench");

-- CreateIndex
CREATE INDEX "books_owner_namespace_workbench_idx"
ON "business"."books"("owner_namespace", "workbench");

-- CreateIndex
CREATE UNIQUE INDEX "book_page_images_book_id_page_variant_key"
ON "business"."book_page_images"("book_id", "page", "variant");

-- Runtime role receives DML only on the tables owned by the books module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."books" TO "books_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."book_pages" TO "books_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."book_page_images" TO "books_app";
