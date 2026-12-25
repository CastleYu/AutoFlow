import test from 'node:test';
import assert from 'node:assert/strict';
import { ExportMode, ImportMode, MatchType } from '../src/shared/constants.js';
import {
  cloneRuleForInstance,
  createScenarioTemplates,
  exportRulesPayload,
  importRulesPayload,
  validateRule
} from '../src/shared/schema.js';

test('templates validate cleanly and clone produces distinct IDs', () => {
  const templates = createScenarioTemplates();
  assert.equal(templates.length, 2);
  for (const tpl of templates) {
    assert.deepEqual(validateRule(tpl), []);
  }
  const cloned = cloneRuleForInstance(templates[0], { name: '实例 B' });
  assert.notEqual(cloned.id, templates[0].id);
  assert.equal(cloned.name, '实例 B');
});

test('export redacts secret variables in REDACTED mode and preserves in FULL mode', () => {
  const [loginTpl] = createScenarioTemplates();
  const redacted = exportRulesPayload([loginTpl], ExportMode.REDACTED);
  const pwRedacted = redacted.rules[0].variables.find((v) => v.key === 'password');
  const userRedacted = redacted.rules[0].variables.find((v) => v.key === 'username');
  assert.equal(pwRedacted.value, '');
  assert.equal(userRedacted.value, 'admin');

  const full = exportRulesPayload([loginTpl], ExportMode.FULL);
  const pwFull = full.rules[0].variables.find((v) => v.key === 'password');
  assert.equal(pwFull.value, 'demo-pass-123');
});

test('importRulesPayload merges by ID and supports replace mode', () => {
  const [r1, r2] = createScenarioTemplates();
  const merged = importRulesPayload([r1], { rules: [{ ...r1, name: '更新后' }, r2] }, ImportMode.MERGE);
  assert.equal(merged.rules.length, 2);
  assert.equal(merged.updated, 1);
  assert.equal(merged.added, 1);
  assert.equal(merged.rules.find((r) => r.id === r1.id).name, '更新后');

  const replaced = importRulesPayload([r1, r2], { rules: [r2] }, ImportMode.REPLACE);
  assert.equal(replaced.rules.length, 1);
  assert.equal(replaced.rules[0].id, r2.id);
});

test('validateRule catches invalid regex and missing steps', () => {
  const errs = validateRule({
    name: '',
    urlMatch: { type: MatchType.REGEX, pattern: '(bad' },
    steps: []
  });
  assert.equal(errs.length, 3);
});
