-- source_material 仅表示用户确认可使用原素材，绝不代表获得官方无水印许可。
ALTER TABLE "business"."jm_final_compositions"
    DROP CONSTRAINT "jm_final_compositions_license_check",
    ADD CONSTRAINT "jm_final_compositions_license_check" CHECK (
        ("license_provider" = 'jimeng' AND "license_authorized" = true)
        OR ("license_provider" = 'source_material' AND "license_authorized" = false)
    );
