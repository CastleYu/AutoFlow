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
}

export class MatchType {
  static WILDCARD = 'wildcard';
  static PREFIX = 'prefix';
  static EXACT = 'exact';
  static REGEX = 'regex';
}

export class TriggerMode {
  static AUTO = 'auto';
  static MANUAL = 'manual';
}

export class ActionType {
  static INPUT = 'input';
  static CHECK = 'check';
  static SELECT = 'select';
  static CLICK = 'click';
  static KEYPRESS = 'keypress';
  static SCROLL = 'scroll';
  static WAIT = 'wait';
}

export class SelectorMode {
  static CSS = 'css';
  static XPATH = 'xpath';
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
  static SCHEMA_VERSION = 2;
}
