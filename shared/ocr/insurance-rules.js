import {
  containsAnyKeyword,
  dateAgeDays,
  extractBonusClass,
  extractCins,
  extractDates,
  fuzzyTokenPresent,
  identifierPresent,
  latestDate,
  normalizeIdentifier,
  normalizePlate,
  normalizeVin,
} from './normalize.js';
import {
  baseDocumentChecks,
  documentEntry,
  makeCheck,
  missingDocumentEntry,
  safeConfidence,
  summarizeDocumentChecks,
} from './common.js';

export const INSURANCE_DOCUMENT_SLOTS = Object.freeze({
  motor: [
    {
      slot: 'carte_grise',
      label: 'Carte Grise',
      hint: 'Certificat d’immatriculation',
      required: true,
      sampleFile: 'carte_grise_demo.pdf',
    },
    {
      slot: 'prior_attestation',
      label: 'Previous Insurance Attestation',
      hint: 'Proof for the Bonus-Malus class',
      required: true,
      sampleFile: 'attestation_assurance_demo.pdf',
    },
  ],
  health: [
    {
      slot: 'health_document',
      label: 'CNAM Card / Attestation or Medical Document',
      hint: 'Attestation d’affiliation, bulletin de soins, or medical certificate',
      required: true,
      sampleFile: 'cnam_attestation_demo.pdf',
    },
  ],
  work: [
    {
      slot: 'work_contract',
      label: 'Work Contract',
      hint: 'Contrat de travail',
      required: true,
      sampleFile: 'contrat_travail_demo.pdf',
    },
  ],
});

const COMMON_KEYWORDS = {
  carteGrise: ['carte grise', 'certificat d immatriculation', 'royaume de tunisie', 'immatriculation'],
  priorAttestation: ['attestation', 'assurance', 'police', 'bonus malus', 'validite'],
  cnam: ['cnam', 'affiliation', 'carte cnam', 'matricule social'],
  medical: ['bulletin de soins', 'certificat medical', 'medical', 'soins', 'ordonnance'],
  workContract: ['contrat de travail', 'contrat d embauche', 'contrat', 'employeur', 'salarie'],
};

function evaluateCarteGrise({ document, client, data, now }) {
  const checks = baseDocumentChecks({ document, client });
  const text = String(document?.text ?? '');
  const normalizedText = normalizeIdentifier(text);
  const typeMatch = containsAnyKeyword(text, COMMON_KEYWORDS.carteGrise);

  checks.push(
    makeCheck({
      id: 'document_type',
      label: 'Carte grise identified',
      status: typeMatch ? 'pass' : 'fail',
      detail: typeMatch
        ? 'Carte grise / registration certificate keywords were found.'
        : 'No carte grise keywords were found.',
    }),
  );

  const plateMatch = normalizedText.includes(normalizePlate(data.plate));
  checks.push(
    makeCheck({
      id: 'plate_match',
      label: 'Plate matches the form',
      status: plateMatch ? 'pass' : 'fail',
      detail: plateMatch
        ? `Plate ${data.plate} was found in the document.`
        : `Plate ${data.plate} was not found in the document.`,
    }),
  );

  const vinMatch = normalizedText.includes(normalizeVin(data.vin));
  checks.push(
    makeCheck({
      id: 'vin_match',
      label: 'Chassis / VIN matches the form',
      status: vinMatch ? 'pass' : 'fail',
      detail: vinMatch
        ? 'The chassis number was found in the document.'
        : 'The chassis number was not found in the document.',
    }),
  );

  const documentDate = latestDate(text);
  checks.push(
    makeCheck({
      id: 'document_date',
      label: 'Document date detected',
      status: documentDate ? 'pass' : 'warn',
      detail: documentDate
        ? `Detected date ${documentDate.toISOString().slice(0, 10)}.`
        : 'No date was detected on the carte grise.',
      mandatory: false,
    }),
  );

  return documentEntry({
    slot: 'carte_grise',
    label: 'Carte Grise',
    docType: 'carte_grise',
    document,
    checks,
    extracted: {
      plate: plateMatch ? data.plate : null,
      vin: vinMatch ? data.vin : null,
      documentDate: documentDate ? documentDate.toISOString().slice(0, 10) : null,
      cins: extractCins(text),
      confidence: safeConfidence(document?.confidence),
    },
  });
}

function evaluatePriorAttestation({ document, client, data, now }) {
  const checks = baseDocumentChecks({ document, client });
  const text = String(document?.text ?? '');
  const normalizedText = normalizeIdentifier(text);
  const typeMatch = containsAnyKeyword(text, COMMON_KEYWORDS.priorAttestation);

  checks.push(
    makeCheck({
      id: 'document_type',
      label: 'Insurance attestation identified',
      status: typeMatch ? 'pass' : 'fail',
      detail: typeMatch
        ? 'Insurance attestation keywords were found.'
        : 'No insurance attestation keywords were found.',
    }),
  );

  const plateMatch = normalizedText.includes(normalizePlate(data.plate));
  checks.push(
    makeCheck({
      id: 'plate_match',
      label: 'Vehicle plate found',
      status: plateMatch ? 'pass' : 'fail',
      detail: plateMatch
        ? `Plate ${data.plate} was found in the attestation.`
        : `Plate ${data.plate} was not found in the attestation.`,
    }),
  );

  const dates = extractDates(text);
  const validityDate = dates.length ? dates[dates.length - 1] : null;
  const age = validityDate ? dateAgeDays(validityDate, now) : null;
  checks.push(
    makeCheck({
      id: 'attestation_validity',
      label: 'Previous policy validity detected',
      status: age !== null && age < 0 ? 'warn' : validityDate ? 'pass' : 'warn',
      detail: validityDate
        ? `Detected validity/issue date ${validityDate.toISOString().slice(0, 10)}${age < 0 ? ' (appears expired).' : '.'}`
        : 'No validity date was detected; verify manually.',
      mandatory: false,
    }),
  );

  const bonusClass = extractBonusClass(text);
  const bonusMatches = bonusClass !== null && Number(bonusClass) === Number(data.bonusClass);
  checks.push(
    makeCheck({
      id: 'bonus_class',
      label: 'Bonus-Malus proof',
      status: bonusMatches ? 'pass' : 'warn',
      detail: bonusClass === null
        ? 'No Bonus-Malus class was detected; verify the attestation manually.'
        : bonusMatches
          ? `Detected Bonus-Malus class ${bonusClass}, matching the form.`
          : `Document shows class ${bonusClass}, form says ${data.bonusClass}.`,
      mandatory: false,
    }),
  );

  return documentEntry({
    slot: 'prior_attestation',
    label: 'Previous Insurance Attestation',
    docType: 'prior_attestation',
    document,
    checks,
    extracted: {
      bonusClass,
      validityDate: validityDate ? validityDate.toISOString().slice(0, 10) : null,
      plate: plateMatch ? data.plate : null,
      confidence: safeConfidence(document?.confidence),
    },
  });
}

function evaluateHealthDocument({ document, client, data, now }) {
  const checks = baseDocumentChecks({ document, client });
  const text = String(document?.text ?? '');
  const cnamMatch = containsAnyKeyword(text, COMMON_KEYWORDS.cnam);
  const medicalMatch = containsAnyKeyword(text, COMMON_KEYWORDS.medical);
  const typeMatch = cnamMatch || medicalMatch;

  checks.push(
    makeCheck({
      id: 'document_type',
      label: 'CNAM or medical document identified',
      status: typeMatch ? 'pass' : 'fail',
      detail: typeMatch
        ? `${cnamMatch ? 'CNAM affiliation' : 'Medical'} document keywords were found.`
        : 'No CNAM affiliation or medical document keywords were found.',
    }),
  );

  if (cnamMatch) {
    const cnamPresent = identifierPresent(text, data.cnamId, 8, 12);
    checks.push(
      makeCheck({
        id: 'cnam_match',
        label: 'CNAM identifier matches the form',
        status: cnamPresent ? 'pass' : 'fail',
        detail: cnamPresent
          ? `CNAM identifier ${data.cnamId} was found.`
          : `CNAM identifier ${data.cnamId} was not found.`,
      }),
    );
  } else if (medicalMatch) {
    const documentDate = latestDate(text);
    checks.push(
      makeCheck({
        id: 'medical_date',
        label: 'Medical document date detected',
        status: documentDate ? 'pass' : 'warn',
        detail: documentDate
          ? `Detected date ${documentDate.toISOString().slice(0, 10)}.`
          : 'No medical document date was detected.',
        mandatory: false,
      }),
    );
  }

  const documentDate = latestDate(text);
  return documentEntry({
    slot: 'health_document',
    label: 'CNAM Card / Attestation or Medical Document',
    docType: cnamMatch ? 'cnam_attestation' : medicalMatch ? 'medical_certificate' : 'health_document',
    document,
    checks,
    extracted: {
      cnamId: cnamMatch ? data.cnamId : null,
      documentDate: documentDate ? documentDate.toISOString().slice(0, 10) : null,
      cins: extractCins(text),
      confidence: safeConfidence(document?.confidence),
    },
  });
}

function evaluateWorkContract({ document, client, data, now }) {
  const checks = baseDocumentChecks({ document, client });
  const text = String(document?.text ?? '');
  const typeMatch = containsAnyKeyword(text, COMMON_KEYWORDS.workContract);

  checks.push(
    makeCheck({
      id: 'document_type',
      label: 'Work contract identified',
      status: typeMatch ? 'pass' : 'fail',
      detail: typeMatch
        ? 'Work-contract keywords were found.'
        : 'No work-contract keywords were found.',
    }),
  );

  const employerMatch = fuzzyTokenPresent(text, data.employer, 0.8);
  checks.push(
    makeCheck({
      id: 'employer_match',
      label: 'Employer found in contract',
      status: employerMatch ? 'pass' : 'warn',
      detail: employerMatch
        ? `Employer "${data.employer}" was found.`
        : `Employer "${data.employer}" was not matched; verify manually.`,
      mandatory: false,
    }),
  );

  const dates = extractDates(text);
  const expectedDate = data.contractStartDate ? new Date(`${data.contractStartDate}T00:00:00Z`) : null;
  const startDateFound = expectedDate
    ? dates.some((date) => date.toISOString().slice(0, 10) === expectedDate.toISOString().slice(0, 10))
    : false;
  checks.push(
    makeCheck({
      id: 'start_date',
      label: 'Contract start date found',
      status: startDateFound ? 'pass' : 'warn',
      detail: startDateFound
        ? `Start date ${data.contractStartDate} was found.`
        : 'The declared start date was not detected; verify manually.',
      mandatory: false,
    }),
  );

  return documentEntry({
    slot: 'work_contract',
    label: 'Work Contract',
    docType: 'work_contract',
    document,
    checks,
    extracted: {
      employer: employerMatch ? data.employer : null,
      contractStartDate: startDateFound ? data.contractStartDate : null,
      dates: dates.map((date) => date.toISOString().slice(0, 10)),
      cins: extractCins(text),
      confidence: safeConfidence(document?.confidence),
    },
  });
}

export function evaluateInsurancePreVerification({
  client,
  insuranceType,
  data,
  documents = [],
  now = new Date(),
}) {
  const slots = INSURANCE_DOCUMENT_SLOTS[insuranceType] ?? [];
  const reportDocuments = [];

  for (const slotMeta of slots) {
    const document = documents.find((doc) => doc.slot === slotMeta.slot);
    if (!document) {
      reportDocuments.push(missingDocumentEntry(slotMeta));
      continue;
    }

    if (insuranceType === 'motor' && slotMeta.slot === 'carte_grise') {
      reportDocuments.push(evaluateCarteGrise({ document, client, data, now }));
    } else if (insuranceType === 'motor' && slotMeta.slot === 'prior_attestation') {
      reportDocuments.push(evaluatePriorAttestation({ document, client, data, now }));
    } else if (insuranceType === 'health') {
      reportDocuments.push(evaluateHealthDocument({ document, client, data, now }));
    } else if (insuranceType === 'work') {
      reportDocuments.push(evaluateWorkContract({ document, client, data, now }));
    }
  }

  const evaluation = summarizeDocumentChecks(reportDocuments);
  return {
    passed: evaluation.passed,
    engine: 'Tesseract.js OCR + Sahelny insurance rules',
    checkedAt: now.toISOString(),
    insuranceType,
    summary: evaluation.summary,
    documents: reportDocuments,
    extracted: {
      plate: reportDocuments.find((doc) => doc.slot === 'carte_grise')?.extracted?.plate ?? null,
      bonusClass: reportDocuments.find((doc) => doc.slot === 'prior_attestation')?.extracted?.bonusClass ?? null,
      cnamId: reportDocuments.find((doc) => doc.slot === 'health_document')?.extracted?.cnamId ?? null,
      employer: reportDocuments.find((doc) => doc.slot === 'work_contract')?.extracted?.employer ?? null,
    },
  };
}
