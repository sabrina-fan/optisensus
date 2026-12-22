import type { Runtime } from '../../runtime';
export type DraftTarget = 'jianying' | 'capcut';
export interface DraftMedia {
    id: string;
    file: string;
    start: number;
    duration: number;
    width?: number;
    height?: number;
    gain?: number;
}
export interface DraftCaption {
    text: string;
    start: number;
    duration: number;
}
export declare const draftContentId: (rt: Runtime) => string;
declare const timerange: (duration: number, start?: number) => {
    duration: number;
    start: number;
};
/** Local draft interchange fields, independently authored; all durations are integer microseconds. */
export declare const draftContent: (rt: Runtime, o: {
    id: string;
    name: string;
    target: DraftTarget;
    os?: "mac" | "windows";
    width: number;
    height: number;
    fps: number;
    duration: number;
    videos: DraftMedia[];
    audio: DraftMedia[];
    captions: DraftCaption[];
}) => {
    id: string;
    name: string;
    version: number;
    new_version: string;
    fps: number;
    duration: number;
    create_time: number;
    update_time: number;
    path: string;
    source: string;
    canvas_config: {
        width: number;
        height: number;
        ratio: string;
    };
    color_space: number;
    cover: null;
    extra_info: null;
    free_render_index_mode_on: boolean;
    render_index_track_mode_on: boolean;
    group_container: null;
    mutable_config: null;
    keyframe_graph_list: never[];
    keyframes: {
        adjusts: never[];
        audios: never[];
        effects: never[];
        filters: never[];
        handwrites: never[];
        stickers: never[];
        texts: never[];
        videos: never[];
    };
    relationships: never[];
    config: {
        video_mute: boolean;
        maintrack_adsorb: boolean;
        material_save_mode: number;
        combination_max_index: number;
        extract_audio_last_index: number;
        lyrics_sync: boolean;
        original_sound_last_index: number;
        record_audio_last_index: number;
        subtitle_sync: boolean;
        subtitle_taskinfo: never[];
        subtitle_keywords_config: null;
    };
    platform: {
        app_id: number;
        app_source: string;
        app_version: string;
        os: "windows" | "mac";
        os_version: string;
    };
    last_modified_platform: {
        app_id: number;
        app_source: string;
        app_version: string;
        os: "windows" | "mac";
        os_version: string;
    };
    materials: {
        videos: ({
            width: number | undefined;
            height: number | undefined;
            has_audio: boolean;
            crop: {
                upper_left_x: number;
                upper_left_y: number;
                upper_right_x: number;
                upper_right_y: number;
                lower_left_x: number;
                lower_left_y: number;
                lower_right_x: number;
                lower_right_y: number;
            };
            crop_ratio: string;
            crop_scale: number;
            audio_fade: null;
            id: string;
            name: string | undefined;
            material_name: string | undefined;
            material_id: string;
            path: string;
            type: string;
            duration: number;
            local_material_id: string;
            category_name: string;
            check_flag: number;
        } | {
            music_id: string;
            resource_id: string;
            source_platform: number;
            wave_points: never[];
            id: string;
            name: string | undefined;
            material_name: string | undefined;
            material_id: string;
            path: string;
            type: string;
            duration: number;
            local_material_id: string;
            category_name: string;
            check_flag: number;
        })[];
        audios: ({
            width: number | undefined;
            height: number | undefined;
            has_audio: boolean;
            crop: {
                upper_left_x: number;
                upper_left_y: number;
                upper_right_x: number;
                upper_right_y: number;
                lower_left_x: number;
                lower_left_y: number;
                lower_right_x: number;
                lower_right_y: number;
            };
            crop_ratio: string;
            crop_scale: number;
            audio_fade: null;
            id: string;
            name: string | undefined;
            material_name: string | undefined;
            material_id: string;
            path: string;
            type: string;
            duration: number;
            local_material_id: string;
            category_name: string;
            check_flag: number;
        } | {
            music_id: string;
            resource_id: string;
            source_platform: number;
            wave_points: never[];
            id: string;
            name: string | undefined;
            material_name: string | undefined;
            material_id: string;
            path: string;
            type: string;
            duration: number;
            local_material_id: string;
            category_name: string;
            check_flag: number;
        })[];
        texts: {
            id: string;
            type: string;
            name: string;
            content: string;
            alignment: number;
            typesetting: number;
            line_feed: number;
            line_max_width: number;
            force_apply_line_max_width: boolean;
            check_flag: number;
            global_alpha: number;
            layer_weight: number;
            initial_scale: number;
            inner_padding: number;
            fixed_width: number;
            fixed_height: number;
            font_title: string;
            text_size: number;
            font_size: number;
            text_color: string;
            text_alpha: number;
            font_path: string;
            font_name: string;
            bold_width: number;
            border_width: number;
            border_color: string;
            line_spacing: number;
            letter_spacing: number;
            is_rich_text: boolean;
        }[];
        beats: never[];
        canvases: never[];
        chromas: never[];
        color_curves: never[];
        digital_humans: never[];
        drafts: never[];
        effects: never[];
        flowers: never[];
        green_screens: never[];
        handwrites: never[];
        hsl: never[];
        images: never[];
        log_color_wheels: never[];
        loudnesses: never[];
        manual_deformations: never[];
        masks: never[];
        material_animations: never[];
        material_colors: never[];
        placeholders: never[];
        plugin_effects: never[];
        primary_color_wheels: never[];
        realtime_denoises: never[];
        shapes: never[];
        smart_crops: never[];
        sound_channel_mappings: never[];
        speeds: {
            id: string;
            type: string;
            speed: number;
            mode: number;
            curve_speed: null;
        }[];
        stickers: never[];
        tail_leaders: never[];
        text_templates: never[];
        transitions: never[];
        video_effects: never[];
        vocal_beautifys: never[];
        vocal_separations: never[];
    };
    tracks: {
        id: string;
        type: string;
        attribute: number;
        flag: number;
        name: string;
        is_default_name: boolean;
        segments: {
            id: string;
            material_id: string;
            source_timerange: ReturnType<typeof timerange> | null;
            target_timerange: {
                duration: number;
                start: number;
            };
            render_timerange: {
                duration: number;
                start: number;
            };
            speed: number;
            volume: number;
            last_nonzero_volume: number;
            visible: boolean;
            reverse: boolean;
            track_attribute: number;
            source: string;
            state: number;
            uniform_scale: {
                on: boolean;
                value: number;
            };
            track_render_index: number;
            render_index: number;
            clip: {
                alpha: number;
                flip: {
                    horizontal: boolean;
                    vertical: boolean;
                };
                rotation: number;
                scale: {
                    x: number;
                    y: number;
                };
                transform: {
                    x: number;
                    y: number;
                };
            } | null;
            extra_material_refs: string[];
            common_keyframes: never[];
            keyframe_refs: never[];
            enable_adjust: boolean;
            enable_color_curves: boolean;
            enable_color_match_adjust: boolean;
            enable_color_wheels: boolean;
            enable_lut: boolean;
            enable_smart_color_adjust: boolean;
        }[];
    }[];
};
export {};
