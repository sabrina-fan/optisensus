/**
 * `popost ticket|validate|import` (and `service-config`): the unified PostBundle (`post_bundle.py`). Pure local, no
 * network. Failures print `{"ok": false, "error": {"code", "msg"}}` with exit code 2, as the Python module did.
 */
import type { CommandMain } from '../runtime';
export declare const main: CommandMain;
