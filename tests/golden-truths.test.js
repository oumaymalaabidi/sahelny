import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const payload = JSON.parse(fs.readFileSync(new URL('../data/golden_truths.json', import.meta.url), 'utf8'));
const rules = payload.golden_truths;

test('golden truths contains exactly the 30 requested rules', () => {
  assert.equal(rules.length, 30);
  assert.equal(rules.filter((rule) => rule.domain === 'INSURANCE').length, 15);
  assert.equal(rules.filter((rule) => rule.domain === 'BANKING').length, 15);
  assert.equal(new Set(rules.map((rule) => rule.id)).size, 30);
});

test('golden truths use the supported categories and severities', () => {
  const categories = new Set(['ALL', 'MOTOR', 'HEALTH', 'WORK', 'LOAN']);
  const severities = new Set(['BLOCKER', 'MAJOR', 'MINOR']);
  for (const rule of rules) {
    assert.ok(categories.has(rule.category), rule.id);
    assert.ok(severities.has(rule.severity), rule.id);
    assert.ok(Number.isInteger(rule.weight) && rule.weight > 0, rule.id);
    assert.ok(rule.legal_ref && rule.rule && rule.pass_condition && rule.fail_condition, rule.id);
  }
  assert.ok(rules.some((rule) => rule.category === 'ALL'));
  assert.ok(rules.some((rule) => rule.category === 'MOTOR'));
  assert.ok(rules.some((rule) => rule.category === 'HEALTH'));
  assert.ok(rules.some((rule) => rule.category === 'WORK'));
  assert.ok(rules.some((rule) => rule.category === 'LOAN'));
});
