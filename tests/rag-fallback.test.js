import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFallback } from '../server/services/rag/fallback.js';

const loanRules = [
  { id: 'BNK-01', severity: 'BLOCKER', weight: 15, title: 'DTI', legal_ref: 'BCT', category: 'LOAN', domain: 'BANKING' },
  { id: 'BNK-06', severity: 'MAJOR', weight: 10, title: 'Tenure', legal_ref: 'Policy', category: 'LOAN', domain: 'BANKING' },
];

function loanContext(overrides = {}) {
  return {
    kind: 'loan',
    request: { loanType: 'personal' },
    client: { cin: '12345678' },
    computed: { debtRatio: 0.3, monthlySalary: 3500, monthlyPayment: 1000 },
    verification: { passed: true, documents: [] },
    documents: [],
    ...overrides,
  };
}

test('fallback passes DTI within 40% and flags missing employment evidence', () => {
  const result = evaluateFallback(loanRules, loanContext());
  assert.equal(result.find((item) => item.rule_id === 'BNK-01').verdict, 'PASS');
  assert.equal(result.find((item) => item.rule_id === 'BNK-06').verdict, 'INSUFFICIENT_EVIDENCE');
});

test('fallback fails DTI above 40%', () => {
  const result = evaluateFallback(loanRules, loanContext({ computed: { debtRatio: 0.51 } }));
  assert.equal(result.find((item) => item.rule_id === 'BNK-01').verdict, 'FAIL');
});

const motorRules = [
  { id: 'INS-07', severity: 'BLOCKER', weight: 15, title: 'RC', legal_ref: 'Art 110', category: 'MOTOR', domain: 'INSURANCE' },
  { id: 'INS-08', severity: 'MAJOR', weight: 10, title: 'Bonus', legal_ref: 'Decree', category: 'MOTOR', domain: 'INSURANCE' },
  { id: 'INS-09', severity: 'MAJOR', weight: 10, title: 'Vehicle', legal_ref: 'Road code', category: 'MOTOR', domain: 'INSURANCE' },
];

function motorContext(overrides = {}) {
  return {
    kind: 'insurance',
    request: { insuranceType: 'motor', data: { coverageFormula: 'tiers_plus', bonusClass: 4 } },
    client: { cin: '12345678' },
    verification: {
      passed: true,
      documents: [{ checks: [{ id: 'plate_match', status: 'pass' }, { id: 'vin_match', status: 'pass' }] }],
    },
    documents: [{ type: 'carte_grise' }, { type: 'prior_attestation' }],
    computed: {},
    ...overrides,
  };
}

test('fallback passes motor RC, Bonus-Malus and identity when documents match', () => {
  const result = evaluateFallback(motorRules, motorContext());
  assert.equal(result.find((item) => item.rule_id === 'INS-07').verdict, 'PASS');
  assert.equal(result.find((item) => item.rule_id === 'INS-08').verdict, 'PASS');
  assert.equal(result.find((item) => item.rule_id === 'INS-09').verdict, 'PASS');
});
