import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const truths = JSON.parse(fs.readFileSync(new URL('../data/golden_truths.json', import.meta.url), 'utf8')).golden_truths;
const benchmark = JSON.parse(fs.readFileSync(new URL('../data/rag_benchmark_cases.json', import.meta.url), 'utf8'));
const rulesById = new Map(truths.map((rule) => [rule.id, rule]));
const validVerdicts = new Set(['PASS', 'FAIL', 'NOT_APPLICABLE', 'INSUFFICIENT_EVIDENCE']);
const validRecommendations = new Set(['APPROVE', 'REFER', 'REJECT']);

test('RAG benchmark cases have unique IDs and valid labelled rules', () => {
  assert.equal(benchmark.cases.length, 12);
  assert.equal(new Set(benchmark.cases.map((item) => item.id)).size, benchmark.cases.length);
  for (const item of benchmark.cases) {
    assert.ok(['loan', 'insurance'].includes(item.kind), item.id);
    assert.ok(validRecommendations.has(item.expected.recommendation), item.id);
    const domain = item.kind === 'loan' ? 'BANKING' : 'INSURANCE';
    for (const [ruleId, verdict] of Object.entries(item.expected.verdicts)) {
      const rule = rulesById.get(ruleId);
      assert.ok(rule, `${item.id}: missing rule ${ruleId}`);
      assert.equal(rule.domain, domain, `${item.id}: wrong domain for ${ruleId}`);
      assert.ok(rule.category === 'ALL' || rule.category === item.category, `${item.id}: wrong category for ${ruleId}`);
      assert.ok(validVerdicts.has(verdict), `${item.id}: invalid verdict for ${ruleId}`);
    }
  }
});

test('RAG benchmark covers every result domain and both critical recommendations', () => {
  const categories = new Set(benchmark.cases.map((item) => item.category));
  assert.deepEqual([...categories].sort(), ['HEALTH', 'LOAN', 'MOTOR', 'WORK']);
  const recommendations = new Set(benchmark.cases.map((item) => item.expected.recommendation));
  assert.ok(recommendations.has('REFER'));
  assert.ok(recommendations.has('REJECT'));
});
