import test from 'node:test';
import assert from 'node:assert/strict';
import { isSupervisorOverride, scoreAssessments } from '../shared/rag-scoring.js';

const rules = [
  { id: 'BNK-01', severity: 'BLOCKER', weight: 15, title: 'DTI', legal_ref: 'BCT', category: 'LOAN', domain: 'BANKING' },
  { id: 'BNK-06', severity: 'MAJOR', weight: 10, title: 'Tenure', legal_ref: 'Policy', category: 'LOAN', domain: 'BANKING' },
  { id: 'BNK-12', severity: 'MINOR', weight: 5, title: 'Statements', legal_ref: 'Policy', category: 'LOAN', domain: 'BANKING' },
];

test('all-pass assessment recommends approval', () => {
  const result = scoreAssessments(rules, rules.map((rule) => ({ rule_id: rule.id, verdict: 'PASS', evidence: 'ok', reasoning: 'ok' })));
  assert.equal(result.recommendation, 'APPROVE');
  assert.equal(result.score, 100);
});

test('a blocker failure recommends rejection', () => {
  const result = scoreAssessments(rules, [
    { rule_id: 'BNK-01', verdict: 'FAIL', evidence: 'DTI 55%', reasoning: 'over limit' },
    { rule_id: 'BNK-06', verdict: 'PASS' },
    { rule_id: 'BNK-12', verdict: 'PASS' },
  ]);
  assert.equal(result.recommendation, 'REJECT');
  assert.equal(result.blocker_count, 1);
});

test('a severe evidence gap recommends referral', () => {
  const result = scoreAssessments(rules, [
    { rule_id: 'BNK-01', verdict: 'PASS' },
    { rule_id: 'BNK-06', verdict: 'INSUFFICIENT_EVIDENCE' },
    { rule_id: 'BNK-12', verdict: 'PASS' },
  ]);
  assert.equal(result.recommendation, 'REFER');
  assert.equal(result.insufficient_count, 1);
});

test('override detection only fires on contradictory approve/reject recommendations', () => {
  assert.equal(isSupervisorOverride('APPROVE', 'REJECT'), true);
  assert.equal(isSupervisorOverride('REJECT', 'APPROVE'), true);
  assert.equal(isSupervisorOverride('REFER', 'APPROVE'), false);
  assert.equal(isSupervisorOverride('APPROVE', 'APPROVE'), false);
});
