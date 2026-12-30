import { formatTND } from './finance.js';

export const LOAN_TYPES = Object.freeze(['personal', 'auto', 'home']);
export const LOAN_TYPE_LABELS = Object.freeze({
  personal: 'Personal',
  auto: 'Auto',
  home: 'Home',
});

export const INSURANCE_TYPES = Object.freeze(['motor', 'health', 'work']);
export const INSURANCE_TYPE_LABELS = Object.freeze({
  motor: 'Motor',
  health: 'Health',
  work: 'Work',
});

export const COVERAGE_FORMULAS = Object.freeze(['rc', 'tiers_plus', 'tous_risques']);
export const COVERAGE_LABELS = Object.freeze({
  rc: 'Responsabilité Civile (RC)',
  tiers_plus: 'Tiers Plus (Vol / Incendie)',
  tous_risques: 'Tous Risques',
});

export const BONUS_CLASSES = Object.freeze(Array.from({ length: 11 }, (_, i) => i + 1));

export const HEALTH_REGIMES = Object.freeze(['complementaire_cnam', 'premier_dinar']);
export const HEALTH_REGIME_LABELS = Object.freeze({
  complementaire_cnam: 'Complémentaire CNAM',
  premier_dinar: 'Au Premier Dinar',
});

export const BENEFICIARY_TYPES = Object.freeze(['individual', 'employee_spouse', 'family_children']);
export const BENEFICIARY_LABELS = Object.freeze({
  individual: 'Individual',
  employee_spouse: 'Employee + Spouse',
  family_children: 'Family with Children',
});

export const RISK_SECTORS = Object.freeze(['office_admin', 'commercial_transport', 'construction_industrial']);
export const RISK_SECTOR_LABELS = Object.freeze({
  office_admin: 'Office / Admin',
  commercial_transport: 'Commercial / Transport',
  construction_industrial: 'Construction / Industrial',
});

export const MIN_LOAN_AMOUNT = 100;
export const MAX_LOAN_AMOUNT = 500000;
export const MIN_LOAN_DURATION = 6;
export const MAX_LOAN_DURATION = 360;
export const MAX_UPLOAD_MB = 5;

export const ALLOWED_UPLOAD_TYPES = Object.freeze(['application/pdf', 'image/jpeg', 'image/png']);
export const ALLOWED_UPLOAD_EXTENSIONS = Object.freeze(['pdf', 'jpg', 'jpeg', 'png']);

export function normalizeAmountString(value) {
  return String(value ?? '')
    .trim()
    .replace(/[\s\u00A0\u202F]/g, '')
    .replace(',', '.');
}

export function parseMoney(value) {
  const raw = normalizeAmountString(value);
  if (!/^\d+(?:\.\d{1,3})?$/.test(raw)) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

export function parseInteger(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  if (!/^-?\d+$/.test(String(value).trim())) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}

export function validateCin(value) {
  const cin = String(value ?? '').trim();
  if (!/^\d{8}$/.test(cin)) return 'CIN must be exactly 8 digits.';
  return null;
}

export function validatePositiveAmount(value) {
  const amount = parseMoney(value);
  if (amount === null) return 'Enter a valid amount (numbers only, maximum 3 decimals).';
  if (amount <= 0) return 'Amount must be greater than 0.';
  return null;
}

export function validateDepositAmount(value) {
  return validatePositiveAmount(value);
}

export function validateWithdrawAmount(value, balance) {
  const basic = validatePositiveAmount(value);
  if (basic) return basic;
  const amount = parseMoney(value);
  const available = Number(balance);
  if (Number.isFinite(available) && amount > available) {
    return `Insufficient balance. Maximum available: ${formatTND(available)}.`;
  }
  return null;
}

export function validateLoanInput({ amount, durationMonths, loanType }) {
  const errors = {};
  const parsedAmount = parseMoney(amount);
  const parsedDuration = parseInteger(durationMonths);

  if (parsedAmount === null || parsedAmount <= 0) {
    errors.amount = 'Enter a valid loan amount greater than 0.';
  } else if (parsedAmount < MIN_LOAN_AMOUNT || parsedAmount > MAX_LOAN_AMOUNT) {
    errors.amount = `Loan amount must be between ${MIN_LOAN_AMOUNT} and ${MAX_LOAN_AMOUNT} TND.`;
  }

  if (parsedDuration === null || parsedDuration < MIN_LOAN_DURATION || parsedDuration > MAX_LOAN_DURATION) {
    errors.durationMonths = `Duration must be a whole number between ${MIN_LOAN_DURATION} and ${MAX_LOAN_DURATION} months.`;
  }

  if (!LOAN_TYPES.includes(loanType)) {
    errors.loanType = 'Select a valid loan type.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: {
      amount: parsedAmount,
      durationMonths: parsedDuration,
      loanType,
    },
  };
}

function requireText(value, label, { min = 2, max = 80 } = {}) {
  const text = String(value ?? '').trim();
  if (text.length < min) return `${label} is required.`;
  if (text.length > max) return `${label} must be ${max} characters or fewer.`;
  return null;
}

function validateDateField(value, label, { allowFuture = false } = {}) {
  const text = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return `${label} is required.`;
  const date = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return `${label} is invalid.`;
  if (!allowFuture) {
    const today = new Date();
    const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    if (date > todayUtc) return `${label} cannot be in the future.`;
  }
  return null;
}

export function validateMotorData(input = {}) {
  const errors = {};
  const plate = String(input.plate ?? '').trim().toUpperCase();
  const vin = String(input.vin ?? '').trim().toUpperCase().replace(/\s+/g, '');
  const cv = parseInteger(input.fiscalCv);
  const bonusClass = parseInteger(input.bonusClass);
  const brand = String(input.brand ?? '').trim();
  const model = String(input.model ?? '').trim();

  if (!/^\d{1,3}\s?TUN\s?\d{1,4}$/.test(plate)) {
    errors.plate = 'Enter a valid plate, for example 198 TUN 4521.';
  }
  if (!/^[A-Z0-9]{11,17}$/.test(vin)) {
    errors.vin = 'Chassis / VIN must contain 11 to 17 letters and digits.';
  }
  if (cv === null || cv < 1 || cv > 20) {
    errors.fiscalCv = 'Fiscal horsepower must be a whole number between 1 and 20.';
  }
  if (!brand || brand.length > 40) errors.brand = 'Vehicle brand is required.';
  if (!model || model.length > 40) errors.model = 'Vehicle model is required.';
  if (bonusClass === null || bonusClass < 1 || bonusClass > 11) {
    errors.bonusClass = 'Bonus-Malus class must be between 1 and 11.';
  }
  if (!COVERAGE_FORMULAS.includes(input.coverageFormula)) {
    errors.coverageFormula = 'Select a coverage formula.';
  }

  const valid = Object.keys(errors).length === 0;
  return {
    valid,
    errors,
    data: {
      plate,
      vin,
      fiscalCv: cv,
      brand,
      model,
      bonusClass,
      coverageFormula: input.coverageFormula,
    },
  };
}

export function validateHealthData(input = {}) {
  const errors = {};
  const cnamId = String(input.cnamId ?? '').trim();
  const dependents = parseInteger(input.dependents);
  const apci = input.apci === true || input.apci === 'true' || input.apci === 'yes';

  if (!/^\d{8,12}$/.test(cnamId)) {
    errors.cnamId = 'CNAM identifier must contain 8 to 12 digits.';
  }
  if (!HEALTH_REGIMES.includes(input.regime)) {
    errors.regime = 'Select a coverage regime.';
  }
  if (!BENEFICIARY_TYPES.includes(input.beneficiaryType)) {
    errors.beneficiaryType = 'Select a beneficiary type.';
  }
  if (dependents === null || dependents < 0 || dependents > 10) {
    errors.dependents = 'Number of dependents must be between 0 and 10.';
  } else if (input.beneficiaryType === 'individual' && dependents !== 0) {
    errors.dependents = 'An individual policy must have 0 dependents.';
  }

  const valid = Object.keys(errors).length === 0;
  return {
    valid,
    errors,
    data: {
      cnamId,
      regime: input.regime,
      beneficiaryType: input.beneficiaryType,
      dependents,
      apci,
    },
  };
}

export function validateWorkData(input = {}) {
  const errors = {};
  const employerError = requireText(input.employer, 'Employer / company name', { min: 2, max: 80 });
  const fiscalId = String(input.fiscalId ?? '').trim().toUpperCase();
  const jobTitleError = requireText(input.jobTitle, 'Job title', { min: 2, max: 80 });
  const salary = parseMoney(input.annualSalary);
  const startDateError = validateDateField(input.contractStartDate, 'Contract start date');

  if (employerError) errors.employer = employerError;
  if (!/^[A-Z0-9/.\-]{6,20}$/.test(fiscalId)) {
    errors.fiscalId = 'Matricule Fiscal / CNSS employer ID is invalid.';
  }
  if (jobTitleError) errors.jobTitle = jobTitleError;
  if (!RISK_SECTORS.includes(input.sector)) {
    errors.sector = 'Select a risk sector.';
  }
  if (salary === null || salary <= 0 || salary > 10000000) {
    errors.annualSalary = 'Enter a valid annual gross salary greater than 0.';
  }
  if (startDateError) errors.contractStartDate = startDateError;

  const valid = Object.keys(errors).length === 0;
  return {
    valid,
    errors,
    data: {
      employer: String(input.employer ?? '').trim(),
      fiscalId,
      jobTitle: String(input.jobTitle ?? '').trim(),
      sector: input.sector,
      annualSalary: salary,
      contractStartDate: String(input.contractStartDate ?? '').trim(),
    },
  };
}

export function validateInsuranceData(type, input = {}) {
  if (type === 'motor') return validateMotorData(input);
  if (type === 'health') return validateHealthData(input);
  if (type === 'work') return validateWorkData(input);
  return { valid: false, errors: { type: 'Select a valid insurance type.' }, data: null };
}

export function validateUploadFile(file, maxMb = MAX_UPLOAD_MB) {
  if (!file) return 'Choose a file.';
  const size = Number(file.size);
  if (!Number.isFinite(size) || size <= 0) return 'The selected file is empty.';
  if (size > maxMb * 1024 * 1024) return `File must be smaller than ${maxMb} MB.`;
  const name = String(file.name ?? '').toLowerCase();
  const extension = name.includes('.') ? name.split('.').pop() : '';
  if (!ALLOWED_UPLOAD_EXTENSIONS.includes(extension)) {
    return 'Only PDF, JPG, and PNG documents are accepted.';
  }
  if (file.type && !ALLOWED_UPLOAD_TYPES.includes(file.type)) {
    return 'Only PDF, JPG, and PNG documents are accepted.';
  }
  return null;
}

export function sanitizeText(value, maxLength = 5000) {
  return String(value ?? '').replace(/\u0000/g, '').slice(0, maxLength);
}

export function maskAccount(accountNumber) {
  const digits = String(accountNumber ?? '').replace(/\D/g, '');
  return `${digits.slice(0, 4)}${'*'.repeat(8)}`;
}
