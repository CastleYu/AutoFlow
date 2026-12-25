import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchType } from '../src/shared/constants.js';
import { findMatchingRules, interpolate, matchUrl } from '../src/shared/matcher.js';

test('matchUrl supports wildcard, prefix, exact, and regex', () => {
  assert.equal(
    matchUrl('http://192.168.3.23:8080/login?next=/app', {
      type: MatchType.WILDCARD,
      pattern: 'http://192.168.3.*:8080/login*'
    }),
    true
  );
  assert.equal(
    matchUrl('http://10.0.0.5:8080/login', {
      type: MatchType.WILDCARD,
      pattern: 'http://192.168.3.*:8080/login*'
    }),
    false
  );
  assert.equal(
    matchUrl('https://erp.local/forms/release', {
      type: MatchType.PREFIX,
      pattern: 'https://erp.local/forms/'
    }),
    true
  );
  assert.equal(
    matchUrl('http://10.1.2.3/login', {
      type: MatchType.EXACT,
      pattern: 'http://10.1.2.3/login'
    }),
    true
  );
  assert.equal(
    matchUrl('http://192.168.10.42:9000/auth', {
      type: MatchType.REGEX,
      pattern: '^http://192\\.168\\.10\\.\\d+:9000/auth$'
    }),
    true
  );
  // Invalid regex returns false safely
  assert.equal(
    matchUrl('http://192.168.10.42', {
      type: MatchType.REGEX,
      pattern: '[unclosed'
    }),
    false
  );
});

test('interpolate replaces {{key}} variables, dynamic tokens, and preserves unknown placeholders', () => {
  const vars = [
    { key: 'username', value: 'ops_admin' },
    { key: 'password', value: 'P@ss#123' }
  ];
  assert.equal(interpolate('{{username}} / {{ password }}', vars), 'ops_admin / P@ss#123');
  assert.equal(interpolate('{{unknown}}', vars), '{{unknown}}');

  const fixedNow = new Date(2026, 11, 26, 9, 5, 3);
  const ctx = { url: 'http://192.168.3.23:8080/form?env=prod&ticket=T99', now: fixedNow };
  assert.equal(interpolate('{{$date}} {{$time}} {{$host}} {{$query:env}}', vars, ctx), '2026-12-26 09:05:03 192.168.3.23:8080 prod');
  assert.match(interpolate('ID-{{$rand:8}}', vars, ctx), /^ID-[a-z0-9]{8}$/);
});

test('findMatchingRules respects onlyEnabled flag', () => {
  const rules = [
    { id: '1', enabled: true, urlMatch: { type: MatchType.PREFIX, pattern: 'http://192.168.' } },
    { id: '2', enabled: false, urlMatch: { type: MatchType.PREFIX, pattern: 'http://192.168.' } }
  ];
  assert.equal(findMatchingRules('http://192.168.1.10/', rules).length, 1);
  assert.equal(findMatchingRules('http://192.168.1.10/', rules, { onlyEnabled: false }).length, 2);
});
