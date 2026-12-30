import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateInsurancePreVerification } from '../shared/ocr/insurance-rules.js';
import { evaluateLoanPreVerification } from '../shared/ocr/loan-rules.js';

const client = { firstName: 'Ahmed', lastName: 'Ben Ali', cin: '12345678' };
const now = new Date('2026-11-28T10:00:00Z');

function dateFR(offsetDays = 0) {
  const date = new Date(now);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}/${date.getUTCFullYear()}`;
}

function doc(slot, text, confidence = 93.5) {
  return {
    slot,
    fileName: `${slot}.pdf`,
    mimeType: 'application/pdf',
    size: 128000,
    text,
    confidence,
  };
}

const salaryText = [
  'FICHE DE PAIE - BULLETIN DE PAIE',
  'Nom: BEN ALI Ahmed',
  'CIN: 12345678',
  'Salaire net à payer: 3 500,000 TND',
  `Date: ${dateFR(-5)}`,
].join('\n');

const contractText = [
  'CONTRAT DE PRET',
  'Emprunteur: Ahmed BEN ALI',
  'CIN: 12345678',
  'Montant du prêt: 20 000,000 TND',
  `Date: ${dateFR(-7)}`,
].join('\n');

const loan = { amount: 20000, durationMonths: 48, loanType: 'personal' };

test('loan OCR rules pass for the demo salary slip and contract', () => {
  const report = evaluateLoanPreVerification({
    client,
    loan,
    now,
    documents: [doc('salary_slip', salaryText), doc('loan_contract', contractText)],
  });
  assert.equal(report.passed, true);
  assert.equal(report.extracted.netSalary, 3500);
  assert.equal(report.affordability.monthlyPayment > 0, true);
});

test('loan OCR rules fail when the salary slip is missing', () => {
  const report = evaluateLoanPreVerification({
    client,
    loan,
    now,
    documents: [doc('loan_contract', contractText)],
  });
  assert.equal(report.passed, false);
  assert.ok(report.summary.mandatoryFailed > 0);
});

test('loan OCR rules fail on a mismatched CIN', () => {
  const report = evaluateLoanPreVerification({
    client,
    loan,
    now,
    documents: [doc('salary_slip', salaryText.replace('12345678', '87654321')), doc('loan_contract', contractText)],
  });
  assert.equal(report.passed, false);
  assert.ok(report.documents[0].checks.find((check) => check.id === 'cin_match').status === 'fail');
});

test('loan OCR rules fail for a stale salary slip', () => {
  const report = evaluateLoanPreVerification({
    client,
    loan,
    now,
    documents: [doc('salary_slip', salaryText.replace(dateFR(-5), dateFR(-200))), doc('loan_contract', contractText)],
  });
  assert.equal(report.passed, false);
  assert.ok(report.documents[0].checks.find((check) => check.id === 'document_freshness').status === 'fail');
});

const motorData = {
  plate: '198 TUN 4521',
  vin: '1HGCM82633A004352',
  fiscalCv: 6,
  brand: 'Peugeot',
  model: '208',
  bonusClass: 4,
  coverageFormula: 'tiers_plus',
};

const motorDocs = [
  doc(
    'carte_grise',
    [
      'ROYAUME DE TUNISIE - CARTE GRISE',
      "Certificat d'immatriculation",
      'Titulaire: Ahmed BEN ALI',
      'CIN: 12345678',
      'Matricule: 198 TUN 4521',
      'Numéro de châssis (VIN): 1HGCM82633A004352',
      'Marque: Peugeot',
      'Modèle: 208',
      'Puissance fiscale: 6 CV',
    ].join('\n'),
  ),
  doc(
    'prior_attestation',
    [
      "ATTESTATION D'ASSURANCE AUTOMOBILE",
      'Assuré: Ahmed BEN ALI',
      'CIN: 12345678',
      'Immatriculation: 198 TUN 4521',
      'Bonus-Malus: Classe 4',
      `Validité: ${dateFR(90)}`,
    ].join('\n'),
  ),
];

test('motor insurance OCR rules pass with carte grise and attestation', () => {
  const report = evaluateInsurancePreVerification({
    client,
    insuranceType: 'motor',
    data: motorData,
    documents: motorDocs,
    now,
  });
  assert.equal(report.passed, true);
  assert.equal(report.extracted.plate, '198 TUN 4521');
});

test('motor insurance OCR rules fail without the prior attestation', () => {
  const report = evaluateInsurancePreVerification({
    client,
    insuranceType: 'motor',
    data: motorData,
    documents: [motorDocs[0]],
    now,
  });
  assert.equal(report.passed, false);
});

const healthData = {
  cnamId: '98765432',
  regime: 'complementaire_cnam',
  beneficiaryType: 'family_children',
  dependents: 2,
  apci: false,
};

test('health insurance OCR rules pass with a CNAM attestation', () => {
  const report = evaluateInsurancePreVerification({
    client,
    insuranceType: 'health',
    data: healthData,
    documents: [
      doc(
        'health_document',
        [
          "CNAM - ATTESTATION D'AFFILIATION",
          'Nom: BEN ALI Ahmed',
          'CIN: 12345678',
          'Matricule social: 98765432',
          `Date d'affiliation: ${dateFR(-30)}`,
        ].join('\n'),
      ),
    ],
    now,
  });
  assert.equal(report.passed, true);
  assert.equal(report.extracted.cnamId, '98765432');
});

const workData = {
  employer: 'Sahelny Demo SARL',
  fiscalId: '1234567A',
  jobTitle: 'Développeur Full-Stack',
  sector: 'office_admin',
  annualSalary: 42000,
  contractStartDate: '2024-02-01',
};

test('work insurance OCR rules pass with a work contract', () => {
  const report = evaluateInsurancePreVerification({
    client,
    insuranceType: 'work',
    data: workData,
    documents: [
      doc(
        'work_contract',
        [
          'CONTRAT DE TRAVAIL',
          'Employeur: Sahelny Demo SARL',
          'Matricule fiscal: 1234567A',
          'Employé: Ahmed BEN ALI',
          'CIN: 12345678',
          'Poste: Développeur Full-Stack',
          'Date de début: 01/02/2024',
          'Salaire annuel brut: 42 000,000 TND',
        ].join('\n'),
      ),
    ],
    now,
  });
  assert.equal(report.passed, true);
  assert.equal(report.extracted.employer, 'Sahelny Demo SARL');
});
