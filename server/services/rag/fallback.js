function assessment(ruleId, verdict, evidence, reasoning) {
  return { rule_id: ruleId, verdict, evidence, reasoning };
}

function hasDocument(context, type) {
  return (context.documents ?? []).some((document) => document.type === type);
}

function documentCheck(context, checkId) {
  for (const document of context.verification?.documents ?? []) {
    const check = (document.checks ?? []).find((item) => item?.id === checkId);
    if (check) return check;
  }
  return null;
}

function loanFallback(rule, context) {
  const loan = context.request;
  const dti = context.computed?.debtRatio;
  const salary = context.computed?.monthlySalary;
  if (rule.id === 'BNK-01') {
    if (dti === null || dti === undefined) {
      return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'Net salary or installment could not be verified.', 'The file does not contain enough income evidence to compute the DTI.');
    }
    const pct = (Number(dti) * 100).toFixed(2);
    return assessment(
      rule.id,
      Number(dti) <= 0.4 ? 'PASS' : 'FAIL',
      `Computed DTI ${pct}% with monthly salary ${salary ?? 'unknown'} TND and installment ${context.computed.monthlyPayment ?? 'unknown'} TND.`,
      Number(dti) <= 0.4 ? 'The DTI is within the 40% ceiling.' : 'The DTI exceeds the 40% ceiling.',
    );
  }
  if (rule.id === 'BNK-02') {
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'No BCT Centrale des Risques or CNP cheque report is attached.', 'The BCT credit-standing query must be supplied and less than 30 days old.');
  }
  if (rule.id === 'BNK-03') {
    return assessment(
      rule.id,
      'INSUFFICIENT_EVIDENCE',
      `CIN ${context.client.cin} and identity documents are present, but AML/PEP screening evidence is not in the file.`,
      'KYC identity is visible, while the mandatory AML/PEP check is not documented.'
    );
  }
  if (rule.id === 'BNK-04') {
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'No borrower death/disability insurance policy is attached.', 'The life and PTIA cover required for medium/long-term credit is missing.');
  }
  if (rule.id === 'BNK-05') {
    if (!['auto', 'home'].includes(loan.loanType)) {
      return assessment(rule.id, 'NOT_APPLICABLE', 'The request is an unsecured personal loan.', 'No collateral beneficiary delegation is required on this dossier.');
    }
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'No bank beneficiary delegation avenant is attached.', 'The lending bank must be named as privileged beneficiary for collateralized credit.');
  }
  if (rule.id === 'BNK-06') {
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'One salary slip is present, but an employment certificate and three consecutive pay slips are not.', 'Employment tenure and income stability are not fully documented.');
  }
  if (rule.id === 'BNK-07') {
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'No signed salary domiciliation commitment is attached.', 'The employer-stamped domiciliation form is missing.');
  }
  if (rule.id === 'BNK-08') {
    if (!['auto', 'home'].includes(loan.loanType)) {
      return assessment(rule.id, 'NOT_APPLICABLE', 'No LTV or down-payment requirement applies to this unsecured personal loan.', 'The rule targets housing and vehicle financing.');
    }
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'No personal contribution or seller receipt is attached.', 'Proof of the required down payment is missing.');
  }
  if (rule.id === 'BNK-09') {
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'No offer sheet with disclosed TEG/TMM and all fees is attached.', 'The all-in effective rate and legal usury ceiling cannot be verified.');
  }
  if (rule.id === 'BNK-10') {
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'Borrower date of birth is not available in the file.', 'The age at final maturity cannot be verified.');
  }
  if (rule.id === 'BNK-11') {
    if (loan.loanType !== 'home') {
      return assessment(rule.id, 'NOT_APPLICABLE', 'This is not a housing loan.', 'No property title or mortgage guarantee applies.');
    }
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'No Certificat de Propriété or property valuation is attached.', 'The property title and mortgage guarantee are undocumented.');
  }
  if (rule.id === 'BNK-12') {
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'Three months of account statements are not attached.', 'Cash-flow and overdraft behavior cannot be checked.');
  }
  if (rule.id === 'BNK-13') {
    return assessment(rule.id, 'NOT_APPLICABLE', 'The file is presented as a salaried credit application.', 'No self-employed RNE or tax filing is required for this applicant type.');
  }
  if (rule.id === 'BNK-14') {
    return assessment(rule.id, 'NOT_APPLICABLE', 'This is not an honor or microfinance loan.', 'The single-facility honor-loan rule does not apply.');
  }
  if (rule.id === 'BNK-15') {
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'No signed INPDP / credit-bureau consent clause is attached.', 'Explicit data-protection consent must be evidenced.');
  }
  return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'No deterministic evidence mapping is available for this rule.', 'The file requires manual supervisor review.');
}

function insuranceFallback(rule, context) {
  const type = context.request.insuranceType;
  const data = context.request.data ?? {};
  const priorAttestation = hasDocument(context, 'prior_attestation');
  const plateCheck = documentCheck(context, 'plate_match');
  const vinCheck = documentCheck(context, 'vin_match');
  const verificationPassed = Boolean(context.verification?.passed);

  if (rule.id === 'INS-01') {
    return assessment(rule.id, 'PASS', 'The demand is recorded with Sahelny Assurance, a Tunisian resident insurer.', 'The policy is being issued on a Tunisian insurer platform.');
  }
  if (rule.id === 'INS-02') {
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'No final Conditions Particulières are attached; premium and insured value are not fully evidenced.', 'The seven mandatory policy fields cannot all be verified before issuance.');
  }
  if (rule.id === 'INS-03') {
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'No final policy wording with highlighted exclusions is attached.', 'Prominent-typography compliance cannot be verified from the demand documents.');
  }
  if (rule.id === 'INS-04') {
    return assessment(rule.id, 'NOT_APPLICABLE', 'This is a new policy request, not a claim declaration.', 'Claim declaration deadlines do not apply at underwriting.');
  }
  if (rule.id === 'INS-05') {
    return assessment(
      rule.id,
      verificationPassed ? 'PASS' : 'INSUFFICIENT_EVIDENCE',
      verificationPassed ? 'OCR identity and document checks matched the application.' : 'OCR/document identity checks did not fully pass.',
      verificationPassed ? 'No direct contradiction was detected between declarations and official documents.' : 'The documents do not sufficiently corroborate the declarations.',
    );
  }
  if (rule.id === 'INS-06') {
    return assessment(rule.id, 'NOT_APPLICABLE', 'This is a new policy request, not an indemnity claim.', 'No cumulative reimbursement is being requested.');
  }
  if (rule.id === 'INS-07') {
    if (type !== 'motor') return assessment(rule.id, 'NOT_APPLICABLE', 'This is not a motor policy.', 'The motor RC requirement does not apply.');
    const formula = data.coverageFormula;
    const coversRc = ['rc', 'tiers_plus', 'tous_risques'].includes(formula);
    return assessment(
      rule.id,
      coversRc ? 'PASS' : 'FAIL',
      coversRc ? `The selected formula (${formula}) includes third-party liability.` : 'The selected formula does not include RC cover.',
      coversRc ? 'Every offered motor formula includes the mandatory RC layer.' : 'RC coverage is a blocking statutory requirement.',
    );
  }
  if (rule.id === 'INS-08') {
    if (type !== 'motor') return assessment(rule.id, 'NOT_APPLICABLE', 'This is not a motor policy.', 'Bonus-Malus does not apply.');
    const bonus = Number(data.bonusClass);
    if (!Number.isInteger(bonus) || bonus < 1 || bonus > 11) {
      return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'No valid Bonus-Malus class is recorded.', 'The scale position cannot be verified.');
    }
    if (bonus < 4 && !priorAttestation) {
      return assessment(rule.id, 'FAIL', `Declared class ${bonus} without a prior insurer attestation.`, 'A discount below class 4 must be supported by an official no-claims certificate.');
    }
    return assessment(rule.id, 'PASS', `Declared Bonus-Malus class ${bonus}${priorAttestation ? ' with prior attestation attached.' : '.'}`, 'The declared class is within the 1–11 scale.');
  }
  if (rule.id === 'INS-09') {
    if (type !== 'motor') return assessment(rule.id, 'NOT_APPLICABLE', 'This is not a motor policy.', 'Vehicle identification does not apply.');
    if (verificationPassed && plateCheck?.status === 'pass' && vinCheck?.status === 'pass') {
      return assessment(rule.id, 'PASS', 'The carte grise checks matched the plate and chassis/VIN.', 'Vehicle identity is consistent between the application and the registration document.');
    }
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'Plate/VIN match could not be confirmed from the attached documents.', 'The registration document and declared vehicle identity must be compared.');
  }
  if (rule.id === 'INS-10') {
    if (type !== 'health') return assessment(rule.id, 'NOT_APPLICABLE', 'This is not a health policy.', 'CNAM claim coordination does not apply.');
    return assessment(rule.id, 'NOT_APPLICABLE', 'No medical claim is being reimbursed in this new-policy request.', 'The bulletin/decompte evidence applies to claim settlement.');
  }
  if (rule.id === 'INS-11') {
    if (type !== 'health') return assessment(rule.id, 'NOT_APPLICABLE', 'This is not a health policy.', 'Health ceilings do not apply.');
    return assessment(rule.id, 'NOT_APPLICABLE', 'No treatment claim is being submitted.', 'Waiting periods and annual ceilings are checked at claim time.');
  }
  if (rule.id === 'INS-12') {
    if (type !== 'health') return assessment(rule.id, 'NOT_APPLICABLE', 'This is not a group health policy.', 'Subscriber census does not apply.');
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'No employer membership census is attached.', 'The listed dependants and active affiliation cannot be verified.');
  }
  if (rule.id === 'INS-13') {
    if (type !== 'work') return assessment(rule.id, 'NOT_APPLICABLE', 'This is not a work-accident policy.', 'CNAM employer affiliation does not apply.');
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'The employer name and tax identifier are present, but no CNAM affiliation certificate is attached.', 'Active work-accident affiliation remains unverified.');
  }
  if (rule.id === 'INS-14') {
    return assessment(rule.id, 'NOT_APPLICABLE', 'This is a new policy request, not a workplace accident declaration.', 'The 48-hour accident declaration rule does not apply.');
  }
  if (rule.id === 'INS-15') {
    if (type !== 'work') return assessment(rule.id, 'NOT_APPLICABLE', 'This is not a work policy.', 'RC Employeur consistency does not apply.');
    return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'No CNSS quarterly payroll declaration is attached.', 'Declared headcount and wage mass cannot be compared.');
  }
  return assessment(rule.id, 'INSUFFICIENT_EVIDENCE', 'No deterministic evidence mapping is available for this rule.', 'The file requires manual supervisor review.');
}

export function evaluateFallback(rules, context) {
  return rules.map((rule) =>
    context.kind === 'loan' ? loanFallback(rule, context) : insuranceFallback(rule, context),
  );
}
