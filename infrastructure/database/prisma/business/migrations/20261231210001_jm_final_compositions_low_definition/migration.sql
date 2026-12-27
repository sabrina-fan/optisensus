BEGIN;

ALTER TABLE "business"."jm_final_compositions"
    ADD CONSTRAINT "jm_final_compositions_format_low_definition_check"
    CHECK (
        (
            ("width" = 720 AND "height" = 1280)
            OR ("width" = 480 AND "height" = 854)
        )
        AND "fps" = 24
        AND "video_codec" = 'h264'
        AND "pixel_format" = 'yuv420p'
        AND "audio_codec" = 'aac'
        AND "audio_channels" = 1
        AND "audio_sample_rate" = 44100
    ) NOT VALID;

ALTER TABLE "business"."jm_final_compositions"
    VALIDATE CONSTRAINT "jm_final_compositions_format_low_definition_check";

ALTER TABLE "business"."jm_final_compositions"
    DROP CONSTRAINT "jm_final_compositions_format_check";

ALTER TABLE "business"."jm_final_compositions"
    RENAME CONSTRAINT "jm_final_compositions_format_low_definition_check"
    TO "jm_final_compositions_format_check";

COMMIT;
