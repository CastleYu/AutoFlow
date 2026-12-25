import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchType } from '../src/shared/constants.js';
import { findMatchingRules, interpolate, matchRuleUrl, matchUrl } from '../src/shared/matcher.js';

test('matchUrl supports wildcard, prefix, exact, regex, keyword, and IP/CIDR/range', () => {
  assert.equal(
    matchUrl('http://192.168.3.23:8080/login?next=/app', {
      type: MatchType.WILDCARD,
      pattern: 'http://192.168.3.*:8080/login*'
    }),
    true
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
  assert.equal(
    matchUrl('http://192.168.10.42', {
      type: MatchType.REGEX,
      pattern: '[unclosed'
    }),
    false
  );

  // Keyword matching (single and && multi-keyword)
  assert.equal(
    matchUrl('http://192.168.3.23:8080/admin/login?env=test', {
      type: MatchType.KEYWORD,
      pattern: 'admin && login'
    }),
    true
  );
  assert.equal(
    matchUrl('http://192.168.3.23:8080/admin/home', {
      type: MatchType.KEYWORD,
      pattern: 'admin && login'
    }),
    false
  );

  // IP matching: exact, wildcard, CIDR, range, with/without port
  assert.equal(
    matchUrl('http://192.168.3.23:8080/login', {
      type: MatchType.IP,
      pattern: '192.168.3.23:8080'
    }),
    true
  );
  assert.equal(
    matchUrl('http://192.168.3.23:9090/login', {
      type: MatchType.IP,
      pattern: '192.168.3.23:8080'
    }),
    false
  );
  assert.equal(
    matchUrl('http://192.168.3.88:8080/app', {
      type: MatchType.IP,
      pattern: '192.168.3.0/24:8080'
    }),
    true
  );
  assert.equal(
    matchUrl('http://192.168.3.25/app', {
      type: MatchType.IP,
      pattern: '192.168.3.10-192.168.3.50'
    }),
    true
  );
  assert.equal(
    matchUrl('http://192.168.3.99/app', {
      type: MatchType.IP,
      pattern: '192.168.3.10-192.168.3.50'
    }),
    false
  );
  assert.equal(
    matchUrl('http://10.0.5.12/dashboard', {
      type: MatchType.IP,
      pattern: '10.0.*.*'
    }),
    true
  );
});

test('matchRuleUrl matches if ANY entry in urlMatches hits', () => {
  const rule = {
    id: 'multi',
    enabled: true,
    urlMatches: [
      { type: MatchType.IP, pattern: '192.168.3.0/24:8080' },
      { type: MatchType.KEYWORD, pattern: 'demo && index' }
    ]
  };
  assert.equal(matchRuleUrl('http://192.168.3.15:8080/login', rule), true);
  assert.equal(matchRuleUrl('http://127.0.0.1:4179/demo/index.html', rule), true);
  assert.equal(matchRuleUrl('https://example.com/other', rule), false);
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
  assert.equal(
    interpolate('{{$date}} {{$time}} {{$host}} {{$query:env}}', vars, ctx),
    '2026-12-26 09:05:03 192.168.3.23:8080 prod'
  );
  assert.match(interpolate('ID-{{$rand:8}}', vars, ctx), /^ID-[a-z0-9]{8}$/);
});

test('findMatchingRules respects onlyEnabled flag', () => {
  const rules = [
    { id: '1', enabled: true, urlMatches: [{ type: MatchType.PREFIX, pattern: 'http://192.168.' }] },
    { id: '2', enabled: false, urlMatches: [{ type: MatchType.PREFIX, pattern: 'http://192.168.' }] }
  ];
  assert.equal(findMatchingRules('http://192.168.1.10/', rules).length, 1);
  assert.equal(findMatchingRules('http://192.168.1.10/', rules, { onlyEnabled: false }).length, 2);
});
