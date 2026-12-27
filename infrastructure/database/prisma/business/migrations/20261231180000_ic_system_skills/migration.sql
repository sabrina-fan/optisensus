ALTER TABLE "business"."ic_system_prompts"
    ADD COLUMN "skills" JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN "skills_version" BIGINT NOT NULL DEFAULT 0,
    ADD CONSTRAINT "ic_system_prompts_skills_array" CHECK (jsonb_typeof("skills") = 'array');
