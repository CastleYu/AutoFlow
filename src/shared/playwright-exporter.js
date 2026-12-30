import {
  ActionType,
  ConditionType,
  ErrorPolicy,
  MatchType,
  PlaywrightFormat,
  PlaywrightSecretMode,
  ScreenshotMode,
  SelectorMode
} from './constants.js';
import { getRuleUrlMatches } from './matcher.js';
import { normalizeRule } from './schema.js';

const BTN_SELECTOR = [
  'button',
  'a',
  'input[type="submit"]',
  'input[type="button"]',
  '[role="button"]',
  '.ant-btn',
  '.el-button',
  '.arco-btn',
  '.t-button',
  '.n-button',
  '.ivu-btn',
  '.v-btn',
  '.MuiButton-root',
  '.p-button',
  '.semi-button'
].join(', ');

const FORM_CONTROL_SELECTOR = [
  'input:not([type="hidden"]):not([type="submit"]):not([type="button"])',
  'textarea',
  'select',
  '[contenteditable="true"]',
  '[role="combobox"]',
  '[role="switch"]',
  '[aria-haspopup="listbox"]',
  '.el-select__wrapper',
  '.ant-select-selector',
  '.arco-select-view',
  '.t-select__wrap',
  '.n-base-selection',
  '.ivu-select-selection',
  '.v-select .v-field',
  '.MuiSelect-select',
  '.p-select',
  '.p-dropdown',
  '.semi-select',
  'mat-select',
  'nz-select'
].join(', ');

const FORM_CONTAINER_SELECTOR = [
  '.ant-form-item',
  '.el-form-item',
  '.arco-form-item',
  '.t-form__item',
  '.n-form-item',
  '.ivu-form-item',
  '.v-input',
  '.MuiFormControl-root',
  '.p-field',
  '.chakra-form-control',
  '.semi-form-field',
  'mat-form-field',
  'nz-form-item',
  '.form-group',
  '.field',
  'tr',
  'li',
  'dl'
].join(', ');

const OPTION_SPECIFIC_SELECTOR = [
  '.el-select-dropdown__item',
  '.ant-select-item-option',
  'nz-option-item',
  'mat-option',
  '.arco-select-option',
  '.t-select-option',
  '.n-base-select-option',
  '.ivu-select-item',
  '.v-list-item',
  '.MuiMenuItem-root',
  '.p-select-option',
  '.p-dropdown-item',
  '.semi-select-option'
].join(', ');

const OPTION_GENERIC_SELECTOR = '[role="option"], [data-radix-collection-item], .dropdown-item';

function jsStr(value) {
  return JSON.stringify(String(value ?? ''));
}

function pyStr(value) {
  return JSON.stringify(String(value ?? ''));
}

function escapeRegexChars(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildCjkFlexiblePattern(text, exact) {
  const cleaned = String(text || '').trim().replace(/\s+/g, ' ');
  const parts = Array.from(cleaned).map((ch) => escapeRegexChars(ch));
  let body = '';
  for (let i = 0; i < parts.length; i++) {
    body += parts[i];
    if (
      i < parts.length - 1 &&
      /[\u4e00-\u9fff]/.test(cleaned[i]) &&
      /[\u4e00-\u9fff]/.test(cleaned[i + 1])
    ) {
      body += '\\s*';
    }
  }
  return exact ? `^\\s*${body}\\s*$` : body;
}

function toEnvKey(prefix, rawKey) {
  const clean = String(rawKey || 'VAR')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
  return `${prefix}_${clean || 'VALUE'}`;
}

function slugifyName(name) {
  const ascii = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
  return ascii || 'autoflow-script';
}

export function inferStartUrl(rule, logs = []) {
  const r = normalizeRule(rule);
  if (Array.isArray(logs) && logs.length > 0) {
    const matchedLog = logs.find((l) => l && l.ruleId === r.id && /^https?:\/\//i.test(l.url || ''));
    if (matchedLog) return matchedLog.url;
  }

  const matches = getRuleUrlMatches(r);
  for (const m of matches) {
    const pat = String(m.pattern || '').trim();
    if (!pat) continue;
    if ((m.type === MatchType.EXACT || m.type === MatchType.PREFIX) && /^https?:\/\//i.test(pat)) {
      return pat;
    }
    if (m.type === MatchType.IP && !pat.includes('*') && !pat.includes('/') && !pat.includes('-')) {
      return /^https?:\/\//i.test(pat) ? pat : `http://${pat}`;
    }
  }

  for (const m of matches) {
    const pat = String(m.pattern || '').trim();
    if (m.type === MatchType.WILDCARD && /^https?:\/\//i.test(pat) && !pat.includes('*')) {
      return pat;
    }
  }

  return '';
}

export function suggestExportFilename(rulesInput, format = PlaywrightFormat.TS_TEST) {
  const list = Array.isArray(rulesInput) ? rulesInput : [rulesInput];
  const base = list.length === 1 ? slugifyName(list[0]?.name) : `autoflow-suite-${list.length}`;
  if (format === PlaywrightFormat.PYTHON_SYNC) return `${base}.py`;
  if (format === PlaywrightFormat.NODE_SCRIPT) return `${base}.mjs`;
  return `${base}.spec.ts`;
}

function hasDynamicTokens(str) {
  return /\{\{\s*\$(?:date|time|timestamp|rand(?::\d+)?|host|query:[^}]+)\s*\}\}/.test(String(str || ''));
}

function hasTemplateTokens(str) {
  return /\{\{\s*[^}]+\s*\}\}/.test(String(str || ''));
}

function ensureScreenshotPath(rawValue, stepIdx) {
  const trimmed = String(rawValue || '').trim();
  if (!trimmed) return `autoflow-step-${stepIdx + 1}.png`;
  return /\.(png|jpe?g)$/i.test(trimmed) ? trimmed : `${trimmed}.png`;
}

function describeStep(step, idx) {
  const labels = {
    [ActionType.INPUT]: '输入',
    [ActionType.CLICK]: '点击',
    [ActionType.CHECK]: step.checked ? '勾选' : '取消勾选',
    [ActionType.SELECT]: '选择下拉',
    [ActionType.KEYPRESS]: '按键',
    [ActionType.SCROLL]: '滚动',
    [ActionType.WAIT]: '等待',
    [ActionType.SCREENSHOT]:
      step.screenshotMode === ScreenshotMode.FULL_PAGE
        ? '长截图'
        : step.screenshotMode === ScreenshotMode.ELEMENT
          ? '元素截图'
          : '屏幕截图'
  };
  const act = labels[step.action] || step.action;
  const target = step.selector ? ` ${step.selector}` : '';
  return `步骤 ${idx + 1}: ${act}${target}`.trim();
}

// ============================================================================
// JS / TS CODE GENERATOR
// ============================================================================

function jsValueExpr(rawValue, varsVarName, helpers) {
  const text = String(rawValue ?? '');
  if (!hasTemplateTokens(text)) {
    return jsStr(text);
  }
  if (!hasDynamicTokens(text)) {
    const exactVar = text.match(/^\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}$/);
    if (exactVar) {
      return `${varsVarName}[${jsStr(exactVar[1])}] ?? ''`;
    }
  }
  helpers.add('resolveTemplate');
  return `resolveTemplate(${jsStr(text)}, ${varsVarName}, page.url())`;
}

function jsLocatorExpr(step, helpers) {
  const sel = String(step.selector || '').trim();
  const exact = Boolean(step.exactMatch || step.selectorMode === SelectorMode.TEXT_EXACT);
  switch (step.selectorMode) {
    case SelectorMode.XPATH:
      return `page.locator(${jsStr(`xpath=${sel}`)})`;
    case SelectorMode.PLACEHOLDER:
      return `page.getByPlaceholder(${jsStr(sel)}, { exact: ${exact} }).first()`;
    case SelectorMode.TEXT_EXACT:
    case SelectorMode.TEXT_CONTAINS:
    case SelectorMode.TEXT: {
      const pattern = buildCjkFlexiblePattern(sel, exact);
      return `page.locator(${jsStr(BTN_SELECTOR)}).filter({ hasText: new RegExp(${jsStr(pattern)}) }).first()`;
    }
    case SelectorMode.LABEL_AFTER:
      helpers.add('findAfterLabel');
      return `await findAfterLabel(page, ${jsStr(sel)}, ${exact})`;
    case SelectorMode.PARENT_TEXT_BUTTON:
      helpers.add('findParentButton');
      return `await findParentButton(page, ${jsStr(sel)}, ${exact})`;
    case SelectorMode.CSS:
    default:
      return `page.locator(${jsStr(sel)}).first()`;
  }
}

function jsConditionExpr(when, varsVarName, helpers) {
  if (!when || when.type === ConditionType.NONE) return null;
  helpers.add('checkCondition');
  const expectedExpr = jsValueExpr(when.value || '', varsVarName, helpers);
  return `await checkCondition(page, ${jsStr(when.type)}, ${jsStr(when.selector || '')}, ${expectedExpr})`;
}

function buildJsStepLines(step, idx, varsVarName, helpers, opts, indent) {
  const lines = [];
  const pad = ' '.repeat(indent);
  const timeout = Math.max(200, Number(step.waitTimeoutMs) || 5000);
  const delayMs = opts.includeDelays ? Math.max(0, Number(step.delayMs) || 0) : 0;

  const coreLines = [];
  const cPad = ' '.repeat(indent + (step.repeatCount > 1 ? 2 : 0));

  const hasSel = Boolean(step.selector?.trim());
  const valExpr = jsValueExpr(step.value, varsVarName, helpers);

  if (step.action === ActionType.WAIT) {
    if (hasSel) {
      const loc = jsLocatorExpr(step, helpers);
      coreLines.push(`${cPad}await (${loc}).waitFor({ state: 'visible', timeout: ${timeout} });`);
    }
    if (delayMs > 0) coreLines.push(`${cPad}await page.waitForTimeout(${delayMs});`);
  } else if (step.action === ActionType.SCREENSHOT) {
    const shotMode = step.screenshotMode || ScreenshotMode.VIEWPORT;
    const pathVal = step.value?.trim()
      ? jsValueExpr(ensureScreenshotPath(step.value, idx), varsVarName, helpers)
      : jsStr(ensureScreenshotPath('', idx));

    if (shotMode === ScreenshotMode.ELEMENT && hasSel) {
      const loc = jsLocatorExpr(step, helpers);
      const shotVar = `shotTarget${idx + 1}`;
      coreLines.push(`${cPad}const ${shotVar} = ${loc};`);
      coreLines.push(`${cPad}await ${shotVar}.scrollIntoViewIfNeeded({ timeout: ${timeout} });`);
      coreLines.push(`${cPad}await ${shotVar}.screenshot({ path: ${pathVal} });`);
    } else if (shotMode === ScreenshotMode.FULL_PAGE) {
      if (hasSel) {
        helpers.add('screenshotScrollable');
        const loc = jsLocatorExpr(step, helpers);
        coreLines.push(`${cPad}await screenshotScrollable(page, ${loc}, ${pathVal});`);
      } else {
        coreLines.push(`${cPad}await page.screenshot({ path: ${pathVal}, fullPage: true });`);
      }
    } else {
      coreLines.push(`${cPad}await page.screenshot({ path: ${pathVal} });`);
    }
    if (delayMs > 0) coreLines.push(`${cPad}await page.waitForTimeout(${delayMs});`);
  } else if (step.action === ActionType.SCROLL && !hasSel) {
    const raw = String(step.value || '').trim().toLowerCase();
    if (raw === 'top') {
      coreLines.push(`${cPad}await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));`);
    } else if (raw === 'bottom' || !raw) {
      coreLines.push(`${cPad}await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' }));`);
    } else {
      const px = Number.isFinite(Number(raw)) ? Number(raw) : 500;
      coreLines.push(`${cPad}await page.evaluate(() => window.scrollBy({ top: ${px}, behavior: 'smooth' }));`);
    }
    if (delayMs > 0) coreLines.push(`${cPad}await page.waitForTimeout(${delayMs});`);
  } else if (step.action === ActionType.KEYPRESS && !hasSel) {
    coreLines.push(`${cPad}await page.keyboard.press(${valExpr} || 'Enter');`);
    if (delayMs > 0) coreLines.push(`${cPad}await page.waitForTimeout(${delayMs});`);
  } else {
    const loc = jsLocatorExpr(step, helpers);
    const tVar = `target${idx + 1}`;
    coreLines.push(`${cPad}const ${tVar} = ${loc};`);
    if (step.action === ActionType.INPUT) {
      coreLines.push(`${cPad}await ${tVar}.waitFor({ state: 'visible', timeout: ${timeout} });`);
      coreLines.push(`${cPad}await ${tVar}.fill(${valExpr});`);
    } else if (step.action === ActionType.CLICK) {
      coreLines.push(`${cPad}await ${tVar}.click({ timeout: ${timeout} });`);
    } else if (step.action === ActionType.CHECK) {
      helpers.add('setCheckedSmart');
      coreLines.push(`${cPad}await setCheckedSmart(${tVar}, ${Boolean(step.checked)}, ${timeout});`);
    } else if (step.action === ActionType.SELECT) {
      helpers.add('selectOptionSmart');
      coreLines.push(`${cPad}await selectOptionSmart(page, ${tVar}, ${valExpr}, ${timeout});`);
    } else if (step.action === ActionType.KEYPRESS) {
      coreLines.push(`${cPad}await ${tVar}.press(${valExpr} || 'Enter', { timeout: ${timeout} });`);
    } else if (step.action === ActionType.SCROLL) {
      coreLines.push(`${cPad}await ${tVar}.scrollIntoViewIfNeeded({ timeout: ${timeout} });`);
    }
    if (delayMs > 0) coreLines.push(`${cPad}await page.waitForTimeout(${delayMs});`);
  }

  let body = coreLines;
  if (step.repeatCount > 1) {
    body = [
      `${pad}for (let rep = 0; rep < ${step.repeatCount}; rep++) {`,
      ...body,
      `${pad}}`
    ];
  }

  const needsPolicy =
    (step.retryCount && step.retryCount > 0) ||
    step.onError === ErrorPolicy.SKIP ||
    step.onError === ErrorPolicy.RELOAD;

  if (needsPolicy) {
    helpers.add('runWithPolicy');
    const retries = Math.max(0, Number(step.retryCount) || 0);
    const interval = Math.max(100, Number(step.retryIntervalMs) || 800);
    const policy = step.onError || ErrorPolicy.STOP;
    const inner = body.map((l) => `  ${l}`);
    body = [
      `${pad}await runWithPolicy(page, async () => {`,
      ...inner,
      `${pad}}, { retries: ${retries}, retryIntervalMs: ${interval}, policy: ${jsStr(policy)} });`
    ];
  }

  const condExpr = jsConditionExpr(step.when, varsVarName, helpers);
  if (condExpr) {
    const inner = body.map((l) => `  ${l}`);
    lines.push(`${pad}if (${condExpr}) {`);
    lines.push(...inner);
    lines.push(`${pad}}`);
  } else {
    lines.push(...body);
  }

  return lines;
}

function buildJsHelpers(helpers, isTs) {
  if (helpers.size === 0) return '';
  const blocks = [];
  const pageT = isTs ? ': Page' : '';
  const locT = isTs ? ': Locator' : '';
  const strT = isTs ? ': string' : '';
  const boolT = isTs ? ': boolean' : '';
  const numT = isTs ? ': number' : '';
  const recT = isTs ? ': Record<string, string>' : '';

  if (helpers.has('resolveTemplate')) {
    blocks.push(`function resolveTemplate(tpl${strT}, vars${recT}, currentUrl${strT})${isTs ? ': string' : ''} {
  const now = new Date();
  const pad = (n${numT}) => String(n).padStart(2, '0');
  return String(tpl || '').replace(/\\{\\{\\s*([^}]+?)\\s*\\}\\}/g, (_, rawKey) => {
    const k = rawKey.trim();
    if (k === '$date') return \`\${now.getFullYear()}-\${pad(now.getMonth() + 1)}-\${pad(now.getDate())}\`;
    if (k === '$time') return \`\${pad(now.getHours())}:\${pad(now.getMinutes())}:\${pad(now.getSeconds())}\`;
    if (k === '$timestamp') return String(now.getTime());
    if (k === '$rand' || k.startsWith('$rand:')) {
      const len = k.includes(':') ? Math.min(32, Math.max(1, Number(k.split(':')[1]) || 6)) : 6;
      const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
      return Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    }
    if (k === '$host') {
      try { return new URL(currentUrl).host; } catch { return ''; }
    }
    if (k.startsWith('$query:')) {
      try { return new URL(currentUrl).searchParams.get(k.slice(7)) ?? ''; } catch { return ''; }
    }
    return k in vars ? vars[k] : '';
  });
}`);
  }

  if (helpers.has('findAfterLabel')) {
    blocks.push(`async function findAfterLabel(page${pageT}, labelText${strT}, exact${boolT})${isTs ? ': Promise<Locator>' : ''} {
  const byLabel = page.getByLabel(labelText, { exact }).first();
  if (await byLabel.count()) return byLabel;
  const escaped = labelText.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
  const re = new RegExp(exact ? \`^\\\\s*\${escaped}\\\\s*[:：*]?\\\\s*$\` : escaped);
  const container = page.locator(${jsStr(FORM_CONTAINER_SELECTOR)}).filter({ hasText: re }).first();
  if (await container.count()) {
    const ctrl = container.locator(${jsStr(FORM_CONTROL_SELECTOR)}).first();
    if (await ctrl.count()) return ctrl;
  }
  return page.locator(\`xpath=(//*[self::label or self::th or self::dt or self::span or self::div][contains(normalize-space(.), \${JSON.stringify(labelText)})]/following::*[self::input or self::textarea or self::select][1])\`).first();
}`);
  }

  if (helpers.has('findParentButton')) {
    blocks.push(`async function findParentButton(page${pageT}, expr${strT}, exact${boolT})${isTs ? ': Promise<Locator>' : ''} {
  const parts = expr.split('>>').map((s) => s.trim()).filter(Boolean);
  const containerText = parts[0] || '';
  const btnText = parts[1] || '';
  const esc = (s${strT}) => s.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
  const cRe = new RegExp(esc(containerText));
  const container = page.locator('[role="dialog"], .ant-modal, .el-dialog, .arco-modal, dialog, section, article, .card, div').filter({ hasText: cRe }).last();
  if (btnText) {
    const bRe = new RegExp(exact ? \`^\\\\s*\${esc(btnText)}\\\\s*$\` : esc(btnText));
    return container.locator(${jsStr(BTN_SELECTOR)}).filter({ hasText: bRe }).first();
  }
  return container.locator(${jsStr(BTN_SELECTOR)}).first();
}`);
  }

  if (helpers.has('setCheckedSmart')) {
    blocks.push(`async function setCheckedSmart(target${locT}, desired${boolT}, timeout${numT}) {
  await target.waitFor({ state: 'visible', timeout });
  const tag = await target.evaluate((el) => el.tagName.toLowerCase());
  const type = await target.getAttribute('type');
  if (tag === 'input' && (type === 'checkbox' || type === 'radio')) {
    if (desired) await target.check({ timeout });
    else await target.uncheck({ timeout });
    return;
  }
  const aria = await target.getAttribute('aria-checked');
  if (aria === 'true' || aria === 'false') {
    if ((aria === 'true') !== desired) await target.click({ timeout });
    return;
  }
  const inner = target.locator('input[type="checkbox"], input[type="radio"]').first();
  if (await inner.count()) {
    if ((await inner.isChecked()) !== desired) await target.click({ timeout });
    return;
  }
  await target.click({ timeout });
}`);
  }

  if (helpers.has('selectOptionSmart')) {
    blocks.push(`async function selectOptionSmart(page${pageT}, target${locT}, value${strT}, timeout${numT}) {
  await target.waitFor({ state: 'visible', timeout });
  const tag = await target.evaluate((el) => el.tagName.toLowerCase());
  if (tag === 'select') {
    try { await target.selectOption({ label: value }, { timeout }); return; } catch {}
    await target.selectOption(value, { timeout });
    return;
  }
  const useMouseDown = await target.evaluate((el) => Boolean((el.closest('.ant-select') && !el.closest('nz-select')) || el.closest('.MuiSelect-select')));
  if (useMouseDown) {
    await target.dispatchEvent('mousedown', { button: 0, bubbles: true });
  } else {
    await target.click({ timeout });
  }
  const esc = value.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
  for (const sel of [${jsStr(OPTION_SPECIFIC_SELECTOR)}, ${jsStr(OPTION_GENERIC_SELECTOR)}]) {
    const exactOpt = page.locator(sel).filter({ hasText: new RegExp(\`^\\\\s*\${esc}\\\\s*$\`) }).first();
    if (await exactOpt.isVisible().catch(() => false)) { await exactOpt.click({ timeout }); return; }
    const looseOpt = page.locator(sel).filter({ hasText: new RegExp(esc) }).first();
    if (await looseOpt.isVisible().catch(() => false)) { await looseOpt.click({ timeout }); return; }
  }
  await page.locator(${jsStr(OPTION_SPECIFIC_SELECTOR)} + ', ' + ${jsStr(OPTION_GENERIC_SELECTOR)}).filter({ hasText: value }).first().click({ timeout });
}`);
  }

  if (helpers.has('screenshotScrollable')) {
    blocks.push(`async function screenshotScrollable(page${pageT}, container${locT}, filePath${strT}) {
  const isScrollable = await container.evaluate((el) => el.scrollHeight > el.clientHeight + 4).catch(() => false);
  if (!isScrollable) {
    await container.screenshot({ path: filePath });
    return;
  }
  const prevStyle = await container.evaluate((el) => {
    const prev = { height: el.style.height, maxHeight: el.style.maxHeight, overflow: el.style.overflow };
    el.style.height = \`\${el.scrollHeight}px\`;
    el.style.maxHeight = 'none';
    el.style.overflow = 'visible';
    return prev;
  });
  try {
    await container.screenshot({ path: filePath });
  } finally {
    await container.evaluate((el, p) => {
      el.style.height = p.height;
      el.style.maxHeight = p.maxHeight;
      el.style.overflow = p.overflow;
    }, prevStyle);
  }
}`);
  }

  if (helpers.has('checkCondition')) {
    blocks.push(`async function checkCondition(page${pageT}, type${strT}, selector${strT}, expected${strT})${isTs ? ': Promise<boolean>' : ''} {
  if (!selector) return true;
  const loc = selector.startsWith('//') || selector.startsWith('(') ? page.locator(\`xpath=\${selector}\`).first() : page.locator(selector).first();
  const visible = await loc.isVisible().catch(() => false);
  if (type === 'exists') return visible;
  if (type === 'not_exists') return !visible;
  if (!visible) return false;
  if (type === 'checked' || type === 'unchecked') {
    const aria = await loc.getAttribute('aria-checked');
    const isChk = aria === 'true' ? true : aria === 'false' ? false : await loc.isChecked().catch(() => false);
    return type === 'checked' ? isChk : !isChk;
  }
  if (type === 'value_equals' || type === 'value_contains') {
    const cur = await loc.inputValue().catch(async () => (await loc.textContent()) || '');
    return type === 'value_equals' ? cur === expected : cur.includes(expected);
  }
  if (type === 'text_contains') {
    const txt = (await loc.textContent()) || '';
    return txt.includes(expected);
  }
  return true;
}`);
  }

  if (helpers.has('runWithPolicy')) {
    blocks.push(`async function runWithPolicy(page${pageT}, fn${isTs ? ': () => Promise<void>' : ''}, opts${isTs ? ': { retries: number; retryIntervalMs: number; policy: string }' : ''}) {
  let lastErr${isTs ? ': unknown' : ''} = null;
  for (let attempt = 0; attempt <= opts.retries; attempt++) {
    try {
      await fn();
      return;
    } catch (err) {
      lastErr = err;
      if (attempt < opts.retries) await page.waitForTimeout(opts.retryIntervalMs);
    }
  }
  if (opts.policy === 'skip') return;
  if (opts.policy === 'reload') {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await fn();
    return;
  }
  throw lastErr;
}`);
  }

  return `\n// ---- AutoFlow Helpers ----\n${blocks.join('\n\n')}\n`;
}

function generateJsOrTs(rules, opts) {
  const isTs = opts.format === PlaywrightFormat.TS_TEST;
  const helpers = new Set();
  const envKeys = new Set();
  const warnings = [];
  const ruleBlocks = [];

  rules.forEach((rawRule, rIdx) => {
    const rule = normalizeRule(rawRule);
    const inferred = (rules.length === 1 && opts.startUrl?.trim()) || inferStartUrl(rule, opts.logs);
    const urlEnvKey = rules.length === 1 ? 'TARGET_URL' : `TARGET_URL_${rIdx + 1}`;
    if (!inferred) {
      envKeys.add(urlEnvKey);
      warnings.push(`规则「${rule.name}」的网址匹配为通配/网段/正则，请在运行时设置环境变量 ${urlEnvKey} 或修改脚本中的目标网址`);
    }

    const varsVarName = 'vars';
    const varLines = [];
    for (const v of rule.variables) {
      if (v.secret && opts.secretMode === PlaywrightSecretMode.ENV) {
        const envKey = toEnvKey('AF', v.key);
        envKeys.add(envKey);
        varLines.push(`    ${jsStr(v.key)}: process.env.${envKey} ?? '',`);
      } else {
        varLines.push(`    ${jsStr(v.key)}: ${jsStr(v.value)},`);
      }
    }

    const targetUrlExpr = inferred
      ? `process.env.${urlEnvKey} ?? ${jsStr(inferred)}`
      : `process.env.${urlEnvKey} ?? 'https://example.com'`;

    const bodyIndent = isTs ? 4 : 4;
    const stepBlocks = [];
    rule.steps.forEach((step, sIdx) => {
      const title = describeStep(step, sIdx);
      if (isTs) {
        const innerLines = buildJsStepLines(step, sIdx, varsVarName, helpers, opts, 6);
        stepBlocks.push(`    await test.step(${jsStr(title)}, async () => {\n${innerLines.join('\n')}\n    });`);
      } else {
        const innerLines = buildJsStepLines(step, sIdx, varsVarName, helpers, opts, bodyIndent);
        stepBlocks.push(`    // ${title}\n${innerLines.join('\n')}`);
      }
    });

    const varsDecl =
      varLines.length > 0
        ? `    const ${varsVarName}${isTs ? ': Record<string, string>' : ''} = {\n${varLines.join('\n')}\n    };\n`
        : '';

    if (isTs) {
      ruleBlocks.push(
        `  test(${jsStr(rule.name)}, async ({ page }) => {\n${varsDecl}    await page.goto(${targetUrlExpr}, { waitUntil: 'domcontentloaded' });\n\n${stepBlocks.join('\n\n')}\n  });`
      );
    } else {
      ruleBlocks.push(
        `  // 规则：${rule.name}\n  {\n${varsDecl}    await page.goto(${targetUrlExpr}, { waitUntil: 'domcontentloaded' });\n\n${stepBlocks.join('\n\n')}\n  }`
      );
    }
  });

  const envHeader =
    envKeys.size > 0
      ? `// 环境变量：${Array.from(envKeys).join(', ')}\n`
      : '';

  const helperCode = buildJsHelpers(helpers, isTs);
  let code = '';

  if (isTs) {
    const needLocator =
      helpers.has('findAfterLabel') ||
      helpers.has('findParentButton') ||
      helpers.has('setCheckedSmart') ||
      helpers.has('selectOptionSmart') ||
      helpers.has('screenshotScrollable');
    const needPage =
      needLocator || helpers.has('checkCondition') || helpers.has('runWithPolicy');
    const typeImports = [needPage ? 'type Page' : '', needLocator ? 'type Locator' : '']
      .filter(Boolean)
      .join(', ');
    const importLine = `import { test${typeImports ? `, ${typeImports}` : ''} } from '@playwright/test';`;
    const suiteName = rules.length === 1 ? rules[0].name : `AutoFlow 自动化套件 (${rules.length} 条规则)`;

    code = `// 由 AutoFlow 自动生成 (${new Date().toISOString().slice(0, 10)})\n${envHeader}${importLine}\n\ntest.describe(${jsStr(suiteName)}, () => {\n${ruleBlocks.join('\n\n')}\n});\n${helperCode}`;
  } else {
    code = `// 由 AutoFlow 自动生成 (${new Date().toISOString().slice(0, 10)})\n${envHeader}import { chromium } from 'playwright';\n\nasync function main() {\n  const browser = await chromium.launch({ headless: ${Boolean(opts.headless)} });\n  const context = await browser.newContext();\n  const page = await context.newPage();\n\n  try {\n${ruleBlocks.join('\n\n')}\n  } finally {\n    await browser.close();\n  }\n}\n\nmain().catch((err) => {\n  console.error(err);\n  process.exit(1);\n});\n${helperCode}`;
  }

  return { code, envKeys: Array.from(envKeys), warnings };
}

// ============================================================================
// PYTHON PLAYWRIGHT (SYNC API) CODE GENERATOR
// ============================================================================

function pyValueExpr(rawValue, helpers) {
  const text = String(rawValue ?? '');
  if (!hasTemplateTokens(text)) {
    return pyStr(text);
  }
  if (!hasDynamicTokens(text)) {
    const exactVar = text.match(/^\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}$/);
    if (exactVar) {
      return `vars_map.get(${pyStr(exactVar[1])}, "")`;
    }
  }
  helpers.add('resolve_template');
  return `resolve_template(${pyStr(text)}, vars_map, page.url)`;
}

function pyLocatorExpr(step, helpers) {
  const sel = String(step.selector || '').trim();
  const exact = Boolean(step.exactMatch || step.selectorMode === SelectorMode.TEXT_EXACT);
  const pyBool = exact ? 'True' : 'False';
  switch (step.selectorMode) {
    case SelectorMode.XPATH:
      return `page.locator(${pyStr(`xpath=${sel}`)})`;
    case SelectorMode.PLACEHOLDER:
      return `page.get_by_placeholder(${pyStr(sel)}, exact=${pyBool}).first`;
    case SelectorMode.TEXT_EXACT:
    case SelectorMode.TEXT_CONTAINS:
    case SelectorMode.TEXT: {
      helpers.add('re');
      const pattern = buildCjkFlexiblePattern(sel, exact);
      return `page.locator(${pyStr(BTN_SELECTOR)}).filter(has_text=re.compile(${pyStr(pattern)})).first`;
    }
    case SelectorMode.LABEL_AFTER:
      helpers.add('re');
      helpers.add('find_after_label');
      return `find_after_label(page, ${pyStr(sel)}, ${pyBool})`;
    case SelectorMode.PARENT_TEXT_BUTTON:
      helpers.add('re');
      helpers.add('find_parent_button');
      return `find_parent_button(page, ${pyStr(sel)}, ${pyBool})`;
    case SelectorMode.CSS:
    default:
      return `page.locator(${pyStr(sel)}).first`;
  }
}

function buildPyStepLines(step, idx, helpers, opts, indent) {
  const pad = ' '.repeat(indent);
  const timeout = Math.max(200, Number(step.waitTimeoutMs) || 5000);
  const delayMs = opts.includeDelays ? Math.max(0, Number(step.delayMs) || 0) : 0;
  const hasSel = Boolean(step.selector?.trim());
  const valExpr = pyValueExpr(step.value, helpers);

  const core = [];
  if (step.action === ActionType.WAIT) {
    if (hasSel) {
      const loc = pyLocatorExpr(step, helpers);
      core.push(`(${loc}).wait_for(state="visible", timeout=${timeout})`);
    }
    if (delayMs > 0) core.push(`page.wait_for_timeout(${delayMs})`);
  } else if (step.action === ActionType.SCREENSHOT) {
    const shotMode = step.screenshotMode || ScreenshotMode.VIEWPORT;
    const pathVal = step.value?.trim()
      ? pyValueExpr(ensureScreenshotPath(step.value, idx), helpers)
      : pyStr(ensureScreenshotPath('', idx));

    if (shotMode === ScreenshotMode.ELEMENT && hasSel) {
      const loc = pyLocatorExpr(step, helpers);
      core.push(`shot_target = ${loc}`);
      core.push(`shot_target.scroll_into_view_if_needed(timeout=${timeout})`);
      core.push(`shot_target.screenshot(path=${pathVal})`);
    } else if (shotMode === ScreenshotMode.FULL_PAGE) {
      if (hasSel) {
        helpers.add('screenshot_scrollable');
        const loc = pyLocatorExpr(step, helpers);
        core.push(`screenshot_scrollable(page, ${loc}, ${pathVal})`);
      } else {
        core.push(`page.screenshot(path=${pathVal}, full_page=True)`);
      }
    } else {
      core.push(`page.screenshot(path=${pathVal})`);
    }
    if (delayMs > 0) core.push(`page.wait_for_timeout(${delayMs})`);
  } else if (step.action === ActionType.SCROLL && !hasSel) {
    const raw = String(step.value || '').trim().toLowerCase();
    if (raw === 'top') {
      core.push(`page.evaluate("window.scrollTo({ top: 0, behavior: 'smooth' })")`);
    } else if (raw === 'bottom' || !raw) {
      core.push(`page.evaluate("window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' })")`);
    } else {
      const px = Number.isFinite(Number(raw)) ? Number(raw) : 500;
      core.push(`page.evaluate("window.scrollBy({ top: ${px}, behavior: 'smooth' })")`);
    }
    if (delayMs > 0) core.push(`page.wait_for_timeout(${delayMs})`);
  } else if (step.action === ActionType.KEYPRESS && !hasSel) {
    core.push(`page.keyboard.press(${valExpr} or "Enter")`);
    if (delayMs > 0) core.push(`page.wait_for_timeout(${delayMs})`);
  } else {
    const loc = pyLocatorExpr(step, helpers);
    core.push(`target = ${loc}`);
    if (step.action === ActionType.INPUT) {
      core.push(`target.wait_for(state="visible", timeout=${timeout})`);
      core.push(`target.fill(${valExpr})`);
    } else if (step.action === ActionType.CLICK) {
      core.push(`target.click(timeout=${timeout})`);
    } else if (step.action === ActionType.CHECK) {
      helpers.add('set_checked_smart');
      core.push(`set_checked_smart(target, ${step.checked ? 'True' : 'False'}, ${timeout})`);
    } else if (step.action === ActionType.SELECT) {
      helpers.add('re');
      helpers.add('select_option_smart');
      core.push(`select_option_smart(page, target, ${valExpr}, ${timeout})`);
    } else if (step.action === ActionType.KEYPRESS) {
      core.push(`target.press(${valExpr} or "Enter", timeout=${timeout})`);
    } else if (step.action === ActionType.SCROLL) {
      core.push(`target.scroll_into_view_if_needed(timeout=${timeout})`);
    }
    if (delayMs > 0) core.push(`page.wait_for_timeout(${delayMs})`);
  }

  let block = core;
  if (step.repeatCount > 1) {
    block = [`for _ in range(${step.repeatCount}):`, ...block.map((l) => `    ${l}`)];
  }

  const needsPolicy =
    (step.retryCount && step.retryCount > 0) ||
    step.onError === ErrorPolicy.SKIP ||
    step.onError === ErrorPolicy.RELOAD;

  if (needsPolicy) {
    helpers.add('run_with_policy');
    const retries = Math.max(0, Number(step.retryCount) || 0);
    const interval = Math.max(100, Number(step.retryIntervalMs) || 800);
    const policy = step.onError || ErrorPolicy.STOP;
    const fnName = `_step_${idx + 1}`;
    block = [
      `def ${fnName}():`,
      ...block.map((l) => `    ${l}`),
      `run_with_policy(page, ${fnName}, retries=${retries}, retry_interval_ms=${interval}, policy=${pyStr(policy)})`
    ];
  }

  if (step.when && step.when.type !== ConditionType.NONE) {
    helpers.add('check_condition');
    const expExpr = pyValueExpr(step.when.value || '', helpers);
    block = [
      `if check_condition(page, ${pyStr(step.when.type)}, ${pyStr(step.when.selector || '')}, ${expExpr}):`,
      ...block.map((l) => `    ${l}`)
    ];
  }

  return block.map((l) => `${pad}${l}`);
}

function buildPyHelpers(helpers) {
  const blocks = [];

  if (helpers.has('resolve_template')) {
    blocks.push(`def resolve_template(tpl: str, vars_map: dict, current_url: str) -> str:
    now = datetime.now()
    def _replace(match):
        k = match.group(1).strip()
        if k == "$date":
            return now.strftime("%Y-%m-%d")
        if k == "$time":
            return now.strftime("%H:%M:%S")
        if k == "$timestamp":
            return str(int(now.timestamp() * 1000))
        if k == "$rand" or k.startswith("$rand:"):
            size = int(k.split(":")[1]) if ":" in k else 6
            size = min(32, max(1, size))
            return "".join(random.choices(string.ascii_lowercase + string.digits, k=size))
        if k == "$host":
            return urlparse(current_url).netloc
        if k.startswith("$query:"):
            qs = parse_qs(urlparse(current_url).query)
            return (qs.get(k[7:]) or [""])[0]
        return str(vars_map.get(k, ""))
    return re.sub(r"\\{\\{\\s*([^}]+?)\\s*\\}\\}", _replace, str(tpl or ""))`);
  }

  if (helpers.has('find_after_label')) {
    blocks.push(`def find_after_label(page, label_text: str, exact: bool):
    by_label = page.get_by_label(label_text, exact=exact).first
    if by_label.count() > 0:
        return by_label
    escaped = re.escape(label_text)
    pat = re.compile(rf"^\\s*{escaped}\\s*[:：*]?\\s*$" if exact else escaped)
    container = page.locator(${pyStr(FORM_CONTAINER_SELECTOR)}).filter(has_text=pat).first
    if container.count() > 0:
        ctrl = container.locator(${pyStr(FORM_CONTROL_SELECTOR)}).first
        if ctrl.count() > 0:
            return ctrl
    return page.locator(f'xpath=(//*[self::label or self::th or self::dt or self::span or self::div][contains(normalize-space(.), {json.dumps(label_text)})]/following::*[self::input or self::textarea or self::select][1])').first`);
  }

  if (helpers.has('find_parent_button')) {
    blocks.push(`def find_parent_button(page, expr: str, exact: bool):
    parts = [s.strip() for s in expr.split(">>") if s.strip()]
    container_text = parts[0] if parts else ""
    btn_text = parts[1] if len(parts) > 1 else ""
    container = page.locator('[role="dialog"], .ant-modal, .el-dialog, .arco-modal, dialog, section, article, .card, div').filter(has_text=re.compile(re.escape(container_text))).last
    if btn_text:
        pat = re.compile(rf"^\\s*{re.escape(btn_text)}\\s*$" if exact else re.escape(btn_text))
        return container.locator(${pyStr(BTN_SELECTOR)}).filter(has_text=pat).first
    return container.locator(${pyStr(BTN_SELECTOR)}).first`);
  }

  if (helpers.has('set_checked_smart')) {
    blocks.push(`def set_checked_smart(target, desired: bool, timeout: int):
    target.wait_for(state="visible", timeout=timeout)
    tag = target.evaluate("el => el.tagName.toLowerCase()")
    input_type = target.get_attribute("type")
    if tag == "input" and input_type in ("checkbox", "radio"):
        if desired:
            target.check(timeout=timeout)
        else:
            target.uncheck(timeout=timeout)
        return
    aria = target.get_attribute("aria-checked")
    if aria in ("true", "false"):
        if (aria == "true") != desired:
            target.click(timeout=timeout)
        return
    inner = target.locator('input[type="checkbox"], input[type="radio"]').first
    if inner.count() > 0:
        if inner.is_checked() != desired:
            target.click(timeout=timeout)
        return
    target.click(timeout=timeout)`);
  }

  if (helpers.has('select_option_smart')) {
    blocks.push(`def select_option_smart(page, target, value: str, timeout: int):
    target.wait_for(state="visible", timeout=timeout)
    tag = target.evaluate("el => el.tagName.toLowerCase()")
    if tag == "select":
        try:
            target.select_option(label=value, timeout=timeout)
            return
        except Exception:
            target.select_option(value, timeout=timeout)
            return
    use_mousedown = target.evaluate("el => Boolean((el.closest('.ant-select') && !el.closest('nz-select')) || el.closest('.MuiSelect-select'))")
    if use_mousedown:
        target.dispatch_event("mousedown", {"button": 0, "bubbles": True})
    else:
        target.click(timeout=timeout)
    esc = re.escape(value)
    for sel in (${pyStr(OPTION_SPECIFIC_SELECTOR)}, ${pyStr(OPTION_GENERIC_SELECTOR)}):
        exact_opt = page.locator(sel).filter(has_text=re.compile(rf"^\\s*{esc}\\s*$")).first
        if exact_opt.is_visible():
            exact_opt.click(timeout=timeout)
            return
        loose_opt = page.locator(sel).filter(has_text=re.compile(esc)).first
        if loose_opt.is_visible():
            loose_opt.click(timeout=timeout)
            return
    page.locator(${pyStr(`${OPTION_SPECIFIC_SELECTOR}, ${OPTION_GENERIC_SELECTOR}`)}).filter(has_text=value).first.click(timeout=timeout)`);
  }

  if (helpers.has('screenshot_scrollable')) {
    blocks.push(`def screenshot_scrollable(page, container, file_path: str):
    is_scrollable = container.evaluate("el => el.scrollHeight > el.clientHeight + 4")
    if not is_scrollable:
        container.screenshot(path=file_path)
        return
    prev_style = container.evaluate("""el => {
        const prev = { height: el.style.height, maxHeight: el.style.maxHeight, overflow: el.style.overflow };
        el.style.height = el.scrollHeight + 'px';
        el.style.maxHeight = 'none';
        el.style.overflow = 'visible';
        return prev;
    }""")
    try:
        container.screenshot(path=file_path)
    finally:
        container.evaluate("""(el, p) => {
            el.style.height = p.height;
            el.style.maxHeight = p.maxHeight;
            el.style.overflow = p.overflow;
        }""", prev_style)`);
  }

  if (helpers.has('check_condition')) {
    blocks.push(`def check_condition(page, cond_type: str, selector: str, expected: str) -> bool:
    if not selector:
        return True
    loc = page.locator(f"xpath={selector}").first if selector.startswith(("//", "(")) else page.locator(selector).first
    visible = loc.is_visible()
    if cond_type == "exists":
        return visible
    if cond_type == "not_exists":
        return not visible
    if not visible:
        return False
    if cond_type in ("checked", "unchecked"):
        aria = loc.get_attribute("aria-checked")
        is_chk = (aria == "true") if aria in ("true", "false") else loc.is_checked()
        return is_chk if cond_type == "checked" else (not is_chk)
    if cond_type in ("value_equals", "value_contains"):
        try:
            cur = loc.input_value()
        except Exception:
            cur = loc.text_content() or ""
        return cur == expected if cond_type == "value_equals" else expected in cur
    if cond_type == "text_contains":
        return expected in (loc.text_content() or "")
    return True`);
  }

  if (helpers.has('run_with_policy')) {
    blocks.push(`def run_with_policy(page, fn, retries: int = 0, retry_interval_ms: int = 800, policy: str = "stop"):
    last_err = None
    for attempt in range(retries + 1):
        try:
            fn()
            return
        except Exception as err:
            last_err = err
            if attempt < retries:
                page.wait_for_timeout(retry_interval_ms)
    if policy == "skip":
        return
    if policy == "reload":
        page.reload(wait_until="domcontentloaded")
        fn()
        return
    raise last_err`);
  }

  return blocks.length > 0 ? `\n# ---- AutoFlow Helpers ----\n${blocks.join('\n\n\n')}\n` : '';
}

function generatePython(rules, opts) {
  const helpers = new Set();
  const envKeys = new Set();
  const warnings = [];
  const fnDefs = [];
  const fnCalls = [];

  rules.forEach((rawRule, rIdx) => {
    const rule = normalizeRule(rawRule);
    const inferred = (rules.length === 1 && opts.startUrl?.trim()) || inferStartUrl(rule, opts.logs);
    const urlEnvKey = rules.length === 1 ? 'TARGET_URL' : `TARGET_URL_${rIdx + 1}`;
    if (!inferred) {
      envKeys.add(urlEnvKey);
      warnings.push(`规则「${rule.name}」的网址匹配为通配/网段/正则，请在运行时设置环境变量 ${urlEnvKey} 或修改脚本中的目标网址`);
    }

    const varEntries = [];
    for (const v of rule.variables) {
      if (v.secret && opts.secretMode === PlaywrightSecretMode.ENV) {
        const envKey = toEnvKey('AF', v.key);
        envKeys.add(envKey);
        varEntries.push(`        ${pyStr(v.key)}: os.getenv(${pyStr(envKey)}, ""),`);
      } else {
        varEntries.push(`        ${pyStr(v.key)}: ${pyStr(v.value)},`);
      }
    }

    const urlExpr = inferred
      ? `os.getenv(${pyStr(urlEnvKey)}, ${pyStr(inferred)})`
      : `os.getenv(${pyStr(urlEnvKey)}, "https://example.com")`;

    const stepBlocks = [];
    rule.steps.forEach((step, sIdx) => {
      const title = describeStep(step, sIdx);
      const lines = buildPyStepLines(step, sIdx, helpers, opts, 4);
      stepBlocks.push(`    # ${title}\n${lines.join('\n')}`);
    });

    const fnName = `run_rule_${rIdx + 1}`;
    const varsDecl =
      varEntries.length > 0
        ? `    vars_map = {\n${varEntries.join('\n')}\n    }\n`
        : '    vars_map = {}\n';

    fnDefs.push(
      `def ${fnName}(page):\n    """${rule.name.replace(/"""/g, "'''")}"""\n${varsDecl}    page.goto(${urlExpr}, wait_until="domcontentloaded")\n\n${stepBlocks.join('\n\n') || '    pass'}`
    );
    fnCalls.push(`            ${fnName}(page)`);
  });

  const stdImports = ['import os'];
  if (helpers.has('re') || helpers.has('resolve_template')) stdImports.push('import re');
  if (helpers.has('find_after_label')) stdImports.push('import json');
  if (helpers.has('resolve_template')) {
    stdImports.push('import random', 'import string', 'from datetime import datetime', 'from urllib.parse import parse_qs, urlparse');
  }

  const envHeader = envKeys.size > 0 ? `# 环境变量：${Array.from(envKeys).join(', ')}\n` : '';
  const helperCode = buildPyHelpers(helpers);

  const code = `# 由 AutoFlow 自动生成 (${new Date().toISOString().slice(0, 10)})\n${envHeader}${stdImports.join('\n')}\nfrom playwright.sync_api import sync_playwright\n${helperCode}\n\n${fnDefs.join('\n\n\n')}\n\n\ndef main():\n    with sync_playwright() as p:\n        browser = p.chromium.launch(headless=${opts.headless ? 'True' : 'False'})\n        context = browser.new_context()\n        page = context.new_page()\n        try:\n${fnCalls.join('\n')}\n        finally:\n            browser.close()\n\n\nif __name__ == "__main__":\n    main()\n`;

  return { code, envKeys: Array.from(envKeys), warnings };
}

// ============================================================================
// PUBLIC ENTRY
// ============================================================================

export function generatePlaywrightScript(rulesInput, options = {}) {
  const list = (Array.isArray(rulesInput) ? rulesInput : [rulesInput]).filter(Boolean);
  if (list.length === 0) {
    throw new Error('至少需要一条规则才能导出 Playwright 脚本');
  }

  const opts = {
    format: Object.values(PlaywrightFormat).includes(options.format)
      ? options.format
      : PlaywrightFormat.TS_TEST,
    secretMode: Object.values(PlaywrightSecretMode).includes(options.secretMode)
      ? options.secretMode
      : PlaywrightSecretMode.ENV,
    startUrl: String(options.startUrl || '').trim(),
    logs: Array.isArray(options.logs) ? options.logs : [],
    headless: Boolean(options.headless ?? false),
    includeDelays: options.includeDelays !== false
  };

  const result =
    opts.format === PlaywrightFormat.PYTHON_SYNC
      ? generatePython(list, opts)
      : generateJsOrTs(list, opts);

  const filename = suggestExportFilename(list, opts.format);
  let runCommand = '';
  if (opts.format === PlaywrightFormat.TS_TEST) {
    runCommand = `npx playwright test ${filename} --headed`;
  } else if (opts.format === PlaywrightFormat.NODE_SCRIPT) {
    runCommand = `node ${filename}`;
  } else {
    runCommand = `python ${filename}`;
  }

  return {
    code: result.code,
    filename,
    runCommand,
    envKeys: result.envKeys,
    warnings: result.warnings
  };
}
