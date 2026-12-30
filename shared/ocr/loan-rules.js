import { estimateLoan, debtRatio } from '../finance.js';
import {
  amountMatches,
  containsAnyKeyword,
  dateAgeDays,
  extractCins,
  extractCurrencyAmounts,
  extractSalary,
  latestDate,
} from './normalize.js';
import {
  OCR_CONFIG,
  baseDocumentChecks,
  documentEntry,
  makeCheck,
  missingDocumentEntry,
  safeConfidence,
  summarizeDocumentChecks,
} from './common.js';

export const LOAN_DOCUMENT_LABELS = Object.freeze({
  salary_slip: 'Fiche de paie / Salary Slip',
  loan_contract: 'Contrat de prêt / Loan Contract',
});

const SALARY_KEYWORDS = [
  'fiche de paie',
  'bulletin de paie',
  'bulletin de salaire',
  'salaire',
  'net a payer',
  'paie',
];

const CONTRACT_KEYWORDS = [
  'contrat de pret',
  'contrat de credit',
  'offre de pret',
  'pret bancaire',
  'credit',
  'emprunteur',
  'montant du pret',
];

function evaluateSalarySlip({ document, client, loan, now }) {
  const checks = baseDocumentChecks({ document, client });
  const text = String(document?.text ?? '');
  const keywordMatch = containsAnyKeyword(text, SALARY_KEYWORDS);

  checks.push(
    makeCheck({
      id: 'document_type',
      label: 'Salary slip identified',
      status: keywordMatch ? 'pass' : 'fail',
      detail: keywordMatch
        ? 'Salary-slip keywords were found.'
        : 'No salary-slip keywords were found (fiche de paie, salaire, net à payer).',
    }),
  );

  const salary = extractSalary(text);
  checks.push(
    makeCheck({
      id: 'salary_detected',
      label: 'Net salary detected',
      status: salary ? 'pass' : 'fail',
      detail: salary
        ? `Detected ${salary.value.toFixed(3)} TND${salary.keyword ? ` from "${salary.keyword}"` : ''}.`
        : 'Could not detect a net salary amount.',
    }),
  );

  const documentDate = latestDate(text);
  const ageDays = documentDate ? dateAgeDays(documentDate, now) : null;
  let dateDetail = 'No valid document date could be detected.';
  let dateStatus = 'fail';
  if (documentDate && ageDays !== null) {
    if (ageDays < 0) {
      dateDetail = 'The detected document date is in the future.';
    } else if (ageDays > OCR_CONFIG.salaryFreshDays) {
      dateDetail = `Document is ${ageDays} days old; a salary slip must be less than ${OCR_CONFIG.salaryFreshDays} days old.`;
    } else {
      dateStatus = 'pass';
      dateDetail = `Document dated ${documentDate.toISOString().slice(0, 10)} (${ageDays} days old).`;
    }
  }

  checks.push(
    makeCheck({
      id: 'document_freshness',
      label: 'Salary slip is recent',
      status: dateStatus,
      detail: dateDetail,
    }),
  );

  const loanEstimate = estimateLoan(loan.amount, loan.loanType, loan.durationMonths);
  const ratio = salary && loanEstimate.monthlyPayment
    ? debtRatio(loanEstimate.monthlyPayment, salary.value)
    : null;

  if (salary && ratio !== null) {
    const dtiPct = Math.round(ratio * 1000) / 10;
    const affordStatus = ratio <= 0.4 ? 'pass' : 'warn';
    checks.push(
      makeCheck({
        id: 'affordability',
        label: 'Indicative affordability',
        status: affordStatus,
        detail: `Estimated installment ${loanEstimate.monthlyPayment.toFixed(3)} TND is ${dtiPct}% of the detected monthly salary (guideline ≤ 40%).`,
        mandatory: false,
      }),
    );
  }

  return documentEntry({
    slot: 'salary_slip',
    label: LOAN_DOCUMENT_LABELS.salary_slip,
    docType: 'salary_slip',
    document,
    checks,
    extracted: {
      salary: salary?.value ?? null,
      salaryKeyword: salary?.keyword ?? null,
      documentDate: documentDate ? documentDate.toISOString().slice(0, 10) : null,
      cins: extractCins(text),
      confidence: safeConfidence(document?.confidence),
    },
  });
}

function evaluateLoanContract({ document, client, loan, now }) {
  const checks = baseDocumentChecks({ document, client });
  const text = String(document?.text ?? '');
  const keywordMatch = containsAnyKeyword(text, CONTRACT_KEYWORDS);

  checks.push(
    makeCheck({
      id: 'document_type',
      label: 'Loan contract identified',
      status: keywordMatch ? 'pass' : 'fail',
      detail: keywordMatch
        ? 'Loan-contract keywords were found.'
        : 'No loan-contract keywords were found (contrat de prêt, crédit, montant du prêt).',
    }),
  );

  const amounts = extractCurrencyAmounts(text);
  const amountOk = amountMatches(amounts, loan.amount, 1);
  checks.push(
    makeCheck({
      id: 'loan_amount_match',
      label: 'Requested amount found in contract',
      status: amountOk ? 'pass' : 'warn',
      detail: amountOk
        ? `The requested amount ${loan.amount.toFixed(3)} TND appears in the contract.`
        : 'The requested amount was not detected in the contract; verify manually.',
      mandatory: false,
    }),
  );

  const documentDate = latestDate(text);
  checks.push(
    makeCheck({
      id: 'contract_date',
      label: 'Contract date detected',
      status: documentDate ? 'pass' : 'warn',
      detail: documentDate
        ? `Detected contract date ${documentDate.toISOString().slice(0, 10)}.`
        : 'No contract date was detected.',
      mandatory: false,
    }),
  );

  return documentEntry({
    slot: 'loan_contract',
    label: LOAN_DOCUMENT_LABELS.loan_contract,
    docType: 'loan_contract',
    document,
    checks,
    extracted: {
      amounts,
      documentDate: documentDate ? documentDate.toISOString().slice(0, 10) : null,
      confidence: safeConfidence(document?.confidence),
    },
  });
}

export function evaluateLoanPreVerification({ client, loan, documents = [], now = new Date() }) {
  const normalizedLoan = {
    amount: Number(loan.amount),
    durationMonths: Number(loan.durationMonths),
    loanType: loan.loanType,
  };
  const salaryDocument = documents.find((doc) => doc.slot === 'salary_slip');
  const contractDocument = documents.find((doc) => doc.slot === 'loan_contract');

  const reportDocuments = [];
  reportDocuments.push(
    salaryDocument
      ? evaluateSalarySlip({ document: salaryDocument, client, loan: normalizedLoan, now })
      : missingDocumentEntry({
          slot: 'salary_slip',
          label: LOAN_DOCUMENT_LABELS.salary_slip,
        }),
  );

  if (contractDocument) {
    reportDocuments.push(
      evaluateLoanContract({ document: contractDocument, client, loan: normalizedLoan, now }),
    );
  }

  const evaluation = summarizeDocumentChecks(reportDocuments);
  const salaryEntry = reportDocuments.find((doc) => doc.slot === 'salary_slip');
  const contractEntry = reportDocuments.find((doc) => doc.slot === 'loan_contract');
  const netSalary = salaryEntry?.extracted?.salary ?? null;
  const loanEstimate = estimateLoan(normalizedLoan.amount, normalizedLoan.loanType, normalizedLoan.durationMonths);
  const ratio = netSalary ? debtRatio(loanEstimate.monthlyPayment, netSalary) : null;

  return {
    passed: evaluation.passed,
    engine: 'Tesseract.js OCR + Sahelny document rules',
    checkedAt: now.toISOString(),
    summary: evaluation.summary,
    documents: reportDocuments,
    extracted: {
      netSalary,
      salaryDocumentDate: salaryEntry?.extracted?.documentDate ?? null,
      contractDate: contractEntry?.extracted?.documentDate ?? null,
      contractAmounts: contractEntry?.extracted?.amounts ?? [],
    },
    affordability: {
      annualRate: loanEstimate.annualRate,
      monthlyPayment: loanEstimate.monthlyPayment,
      monthlySalary: netSalary,
      debtRatio: ratio === null ? null : Math.round(ratio * 10000) / 10000,
      guideline: 0.4,
    },
  };
}
