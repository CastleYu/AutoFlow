import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ActionType,
  ConditionType,
  ErrorPolicy,
  MatchType,
  PlaywrightFormat,
  PlaywrightSecretMode,
  ScreenshotMode,
  SelectorMode
} from '../src/shared/constants.js';
import { generatePlaywrightScript, inferStartUrl } from '../src/shared/playwright-exporter.js';
import { createScenarioTemplates, normalizeRule, validateRule } from '../src/shared/schema.js';

function makeRichRule() {
  return normalizeRule({
    id: 'rule_rich_1',
    name: '企业登录与长截图留证',
    group: '核心验收',
    urlMatches: [{ type: MatchType.PREFIX, pattern: 'https://demo.example.com/login' }],
    variables: [
      { key: 'username', value: 'admin', secret: false },
      { key: 'password', value: 'TopSecret#99', secret: true }
    ],
    steps: [
      {
        action: ActionType.INPUT,
        selectorMode: SelectorMode.PLACEHOLDER,
        selector: '账号',
        value: '{{username}}'
      },
      {
        action: ActionType.INPUT,
        selectorMode: SelectorMode.LABEL_AFTER,
        selector: '密码',
        value: '{{password}}'
      },
      {
        action: ActionType.SELECT,
        selectorMode: SelectorMode.CSS,
        selector: '#env-select',
        value: '生产环境'
      },
      {
        action: ActionType.CHECK,
        selectorMode: SelectorMode.XPATH,
        selector: '//input[@type="checkbox"]',
        checked: true
      },
      {
        action: ActionType.CLICK,
        selectorMode: SelectorMode.TEXT_EXACT,
        selector: '登录',
        retryCount: 2,
        onError: ErrorPolicy.SKIP,
        when: {
          type: ConditionType.NOT_EXISTS,
          selector: '.error-banner',
          value: ''
        }
      },
      {
        action: ActionType.CLICK,
        selectorMode: SelectorMode.PARENT_TEXT_BUTTON,
        selector: '二次确认 >> 确认继续'
      },
      {
        action: ActionType.SCREENSHOT,
        screenshotMode: ScreenshotMode.VIEWPORT,
        value: 'login-{{$date}}'
      },
      {
        action: ActionType.SCREENSHOT,
        screenshotMode: ScreenshotMode.FULL_PAGE,
        value: 'full-evidence.png'
      },
      {
        action: ActionType.SCREENSHOT,
        screenshotMode: ScreenshotMode.ELEMENT,
        selectorMode: SelectorMode.CSS,
        selector: '#result-card',
        value: 'card.png'
      }
    ]
  });
}

test('validateRule allows screenshot without selector for viewport/full_page but requires selector for element', () => {
  const okRule = normalizeRule({
    name: '截屏规则',
    urlMatches: [{ type: MatchType.EXACT, pattern: 'https://example.com' }],
    steps: [
      { action: ActionType.SCREENSHOT, screenshotMode: ScreenshotMode.VIEWPORT, value: 'v.png' },
      { action: ActionType.SCREENSHOT, screenshotMode: ScreenshotMode.FULL_PAGE, value: 'f.png' }
    ]
  });
  assert.deepEqual(validateRule(okRule), []);

  const badRule = normalizeRule({
    name: '元素截屏缺选择器',
    urlMatches: [{ type: MatchType.EXACT, pattern: 'https://example.com' }],
    steps: [{ action: ActionType.SCREENSHOT, screenshotMode: ScreenshotMode.ELEMENT, selector: '' }]
  });
  assert.equal(validateRule(badRule).length, 1);
});

test('inferStartUrl prefers recent log url over pattern', () => {
  const rule = normalizeRule({
    id: 'r_ip',
    name: 'IP Rule',
    urlMatches: [{ type: MatchType.IP, pattern: '192.168.3.0/24:8080' }],
    steps: [{ action: ActionType.CLICK, selector: '#go' }]
  });
  assert.equal(inferStartUrl(rule, []), '');
  assert.equal(
    inferStartUrl(rule, [{ ruleId: 'r_ip', url: 'http://192.168.3.23:8080/login' }]),
    'http://192.168.3.23:8080/login'
  );
});

test('generatePlaywrightScript TS_TEST redacts secrets by default and emits screenshots', () => {
  const rule = makeRichRule();
  const out = generatePlaywrightScript(rule, {
    format: PlaywrightFormat.TS_TEST,
    secretMode: PlaywrightSecretMode.ENV
  });

  assert.ok(out.filename.endsWith('.spec.ts'));
  assert.ok(out.code.includes("from '@playwright/test'"));
  assert.ok(out.code.includes('process.env.AF_PASSWORD'));
  assert.ok(!out.code.includes('TopSecret#99'));
  assert.ok(out.code.includes("page.getByPlaceholder(\"账号\""));
  assert.ok(out.code.includes('findAfterLabel'));
  assert.ok(out.code.includes('findParentButton'));
  assert.ok(out.code.includes('selectOptionSmart'));
  assert.ok(out.code.includes('setCheckedSmart'));
  assert.ok(out.code.includes('fullPage: true'));
  assert.ok(out.code.includes('shotTarget9.screenshot'));
  assert.ok(out.code.includes('resolveTemplate'));
});

test('generatePlaywrightScript NODE_SCRIPT supports inline secrets and headless toggle', () => {
  const rule = makeRichRule();
  const out = generatePlaywrightScript(rule, {
    format: PlaywrightFormat.NODE_SCRIPT,
    secretMode: PlaywrightSecretMode.INLINE,
    headless: true
  });

  assert.ok(out.filename.endsWith('.mjs'));
  assert.ok(out.code.includes("import { chromium } from 'playwright';"));
  assert.ok(out.code.includes('headless: true'));
  assert.ok(out.code.includes('TopSecret#99'));
});

test('generatePlaywrightScript PYTHON_SYNC emits valid sync_playwright script with screenshots and helpers', () => {
  const rule = makeRichRule();
  const out = generatePlaywrightScript(rule, {
    format: PlaywrightFormat.PYTHON_SYNC,
    secretMode: PlaywrightSecretMode.ENV,
    headless: true
  });

  assert.ok(out.filename.endsWith('.py'));
  assert.ok(out.code.includes('from playwright.sync_api import sync_playwright'));
  assert.ok(out.code.includes('os.getenv("AF_PASSWORD", "")'));
  assert.ok(!out.code.includes('TopSecret#99'));
  assert.ok(out.code.includes('page.screenshot(path='));
  assert.ok(out.code.includes('full_page=True'));
  assert.ok(out.code.includes('shot_target.screenshot(path='));
  assert.ok(out.code.includes('def find_after_label('));
  assert.ok(out.code.includes('def select_option_smart('));
});

test('generatePlaywrightScript supports multi-rule suite export', () => {
  const templates = createScenarioTemplates();
  const out = generatePlaywrightScript(templates, {
    format: PlaywrightFormat.TS_TEST
  });
  assert.ok(out.code.includes('test.describe("AutoFlow 自动化套件'));
  assert.ok(out.warnings.length >= 1);
});
