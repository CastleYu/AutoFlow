export class StorageKey {
  static RULES = 'af_rules';
  static SETTINGS = 'af_settings';
  static LOGS = 'af_logs';
  static LAST_PICK = 'af_last_pick';
}

export class MessageType {
  static GET_STATE = 'af:get_state';
  static RUN_RULE = 'af:run_rule';
  static RUN_MATCHED = 'af:run_matched';
  static START_PICKER = 'af:start_picker';
  static ELEMENT_PICKED = 'af:element_picked';
  static START_RECORDER = 'af:start_recorder';
  static STOP_RECORDER = 'af:stop_recorder';
  static SAVE_RECORDED_RULE = 'af:save_recorded_rule';
  static PAUSE_PAGE = 'af:pause_page';
  static RECORD_LOG = 'af:record_log';
  static UPDATE_BADGE = 'af:update_badge';
  static CAPTURE_VISIBLE_TAB = 'af:capture_visible_tab';
}

export class MatchType {
  static WILDCARD = 'wildcard';
  static IP = 'ip';
  static KEYWORD = 'keyword';
  static REGEX = 'regex';
  static PREFIX = 'prefix';
  static EXACT = 'exact';
}

export class TriggerMode {
  static AUTO = 'auto';
  static MANUAL = 'manual';
}

export class ActionType {
  static INPUT = 'input';
  static CLICK = 'click';
  static CHECK = 'check';
  static SELECT = 'select';
  static KEYPRESS = 'keypress';
  static SCROLL = 'scroll';
  static WAIT = 'wait';
  static SCREENSHOT = 'screenshot';
}

export class ScreenshotMode {
  static VIEWPORT = 'viewport';
  static FULL_PAGE = 'full_page';
  static ELEMENT = 'element';
}

export class PlaywrightFormat {
  static TS_TEST = 'ts_test';
  static NODE_SCRIPT = 'node_script';
  static PYTHON_SYNC = 'python_sync';
}

export class PlaywrightSecretMode {
  static ENV = 'env';
  static INLINE = 'inline';
}

export class SelectorMode {
  static CSS = 'css';
  static XPATH = 'xpath';
  static PLACEHOLDER = 'placeholder';
  static LABEL_AFTER = 'label_after';
  static TEXT_EXACT = 'text_exact';
  static TEXT_CONTAINS = 'text_contains';
  static PARENT_TEXT_BUTTON = 'parent_text_button';
  // Legacy alias kept for backward compatibility with v1.0/v1.1 rules
  static TEXT = 'text';
}

export class ConditionType {
  static NONE = 'none';
  static EXISTS = 'exists';
  static NOT_EXISTS = 'not_exists';
  static VALUE_EQUALS = 'value_equals';
  static VALUE_CONTAINS = 'value_contains';
  static CHECKED = 'checked';
  static UNCHECKED = 'unchecked';
  static TEXT_CONTAINS = 'text_contains';
}

export class ErrorPolicy {
  static STOP = 'stop';
  static SKIP = 'skip';
  static RELOAD = 'reload';
}

export class RunStatus {
  static SUCCESS = 'success';
  static PARTIAL = 'partial';
  static SKIPPED = 'skipped';
  static FAILED = 'failed';
}

export class ExportMode {
  static REDACTED = 'redacted';
  static FULL = 'full';
}

export class ImportMode {
  static MERGE = 'merge';
  static REPLACE = 'replace';
}

export class Limits {
  static MAX_LOGS = 100;
  static DEFAULT_WAIT_MS = 5000;
  static DEFAULT_STEP_DELAY_MS = 120;
  static DEFAULT_RETRY_INTERVAL_MS = 800;
  static DEFAULT_COOLDOWN_MS = 8000;
  static MAX_AUTO_RELOADS = 2;
  static SCHEMA_VERSION = 3;
}
