import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateMonthlyPayment } from '../shared/finance.js';
import {
  maskAccount,
  parseMoney,
  validateCin,
  validateDepositAmount,
  validateHealthData,
  validateLoanInput,
  validateMotorData,
  validateWithdrawAmount,
  validateWorkData,
} from '../shared/validators.js';

test('CIN validation requires exactly eight digits', () => {
  assert.equal(validateCin('12345678'), null);
  assert.match(validateCin('1234567'), /8 digits/);
  assert.match(validateCin('1234567A'), /8 digits/);
});

test('money parser handles French decimals and spaces', () => {
  assert.equal(parseMoney('1 200,500'), 1200.5);
  assert.equal(parseMoney('12.345'), 12.345);
  assert.equal(parseMoney('0'), 0);
  assert.equal(parseMoney('1.2345'), null);
  assert.equal(parseMoney('abc'), null);
  assert.equal(parseMoney('-10'), null);
});

test('withdraw validation blocks insufficient balance with a clear message', () => {
  assert.equal(validateWithdrawAmount('500', 1250), null);
  assert.match(validateWithdrawAmount('2000', 1250), /Insufficient balance/);
  assert.match(validateWithdrawAmount('2000', 1250), /1.?250,000 TND/);
});

test('deposit validation rejects zero, negatives, and invalid values', () => {
  assert.equal(validateDepositAmount('250,500'), null);
  assert.match(validateDepositAmount('0'), /greater than 0/);
  assert.match(validateDepositAmount('-3'), /valid amount/);
  assert.match(validateDepositAmount('NaN'), /valid amount/);
});

test('loan validation normalizes valid data', () => {
  const result = validateLoanInput({ amount: '20 000,500', durationMonths: '48', loanType: 'personal' });
  assert.equal(result.valid, true);
  assert.equal(result.data.amount, 20000.5);
  assert.equal(result.data.durationMonths, 48);
});

test('loan validation rejects out-of-range duration and amount', () => {
  assert.equal(validateLoanInput({ amount: 20, durationMonths: 48, loanType: 'personal' }).valid, false);
  assert.equal(validateLoanInput({ amount: 20000, durationMonths: 2, loanType: 'personal' }).valid, false);
  assert.equal(validateLoanInput({ amount: 20000, durationMonths: 48, loanType: 'unknown' }).valid, false);
});

test('motor insurance validation accepts the demo vehicle', () => {
  const result = validateMotorData({
    plate: '198 TUN 4521',
    vin: '1HGCM82633A004352',
    fiscalCv: '6',
    brand: 'Peugeot',
    model: '208',
    bonusClass: '4',
    coverageFormula: 'tiers_plus',
  });
  assert.equal(result.valid, true);
  assert.equal(result.data.plate, '198 TUN 4521');
  assert.equal(result.data.bonusClass, 4);
});

test('motor insurance validation rejects a bad VIN and plate', () => {
  const result = validateMotorData({
    plate: 'ABC',
    vin: '123',
    fiscalCv: 0,
    brand: '',
    model: '',
    bonusClass: 12,
    coverageFormula: 'bad',
  });
  assert.equal(result.valid, false);
  assert.ok(result.errors.plate);
  assert.ok(result.errors.vin);
  assert.ok(result.errors.bonusClass);
});

test('health validation enforces individual dependents rule', () => {
  const base = {
    cnamId: '98765432',
    regime: 'complementaire_cnam',
    beneficiaryType: 'individual',
    dependents: 0,
    apci: false,
  };
  assert.equal(validateHealthData(base).valid, true);
  assert.equal(validateHealthData({ ...base, dependents: 2 }).valid, false);
});

test('work validation accepts the demo contract', () => {
  const result = validateWorkData({
    employer: 'Sahelny Demo SARL',
    fiscalId: '1234567A',
    jobTitle: 'Développeur Full-Stack',
    sector: 'office_admin',
    annualSalary: '42 000,000',
    contractStartDate: '2024-02-01',
  });
  assert.equal(result.valid, true);
  assert.equal(result.data.annualSalary, 42000);
});

test('account masking shows first four digits and eight stars', () => {
  assert.equal(maskAccount('123456789012'), '1234********');
});

test('monthly payment uses amortization', () => {
  const payment = estimateMonthlyPayment(20000, 9.5, 48);
  assert.ok(payment > 480 && payment < 530, `unexpected payment ${payment}`);
});
