const FRENCH_MONTHS = Object.freeze({
  janvier: 0,
  fevrier: 1,
  mars: 2,
  avril: 3,
  mai: 4,
  juin: 5,
  juillet: 6,
  aout: 7,
  septembre: 8,
  octobre: 9,
  novembre: 10,
  decembre: 11,
});

export function stripDiacritics(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function normalizeText(value) {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeForMatch(value) {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeIdentifier(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function normalizePlate(value) {
  return normalizeIdentifier(value);
}

export function normalizeVin(value) {
  return normalizeIdentifier(value);
}

export function levenshtein(a, b) {
  const left = String(a ?? '');
  const right = String(b ?? '');
  if (left === right) return 0;
  if (!left.length) return right.length;
  if (!right.length) return left.length;

  let previous = Array.from({ length: right.length + 1 }, (_, i) => i);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[right.length];
}

export function similarity(a, b) {
  const left = normalizeForMatch(a);
  const right = normalizeForMatch(b);
  if (!left && !right) return 1;
  if (!left || !right) return 0;
  if (left === right) return 1;
  const distance = levenshtein(left, right);
  return 1 - distance / Math.max(left.length, right.length);
}

export function fuzzyTokenPresent(text, token, threshold = 0.84) {
  const needle = normalizeForMatch(token);
  if (!needle) return false;
  const haystack = normalizeForMatch(text);
  if (!haystack) return false;
  if (haystack.includes(needle)) return true;

  const hayTokens = haystack.split(' ').filter(Boolean);
  const needleTokens = needle.split(' ').filter(Boolean);
  return needleTokens.every((needleToken) => {
    if (needleToken.length <= 2) return hayTokens.includes(needleToken);
    return hayTokens.some((hayToken) => {
      if (hayToken === needleToken) return true;
      if (Math.abs(hayToken.length - needleToken.length) > 2) return false;
      return similarity(hayToken, needleToken) >= threshold;
    });
  });
}

export function nameMatch(text, firstName, lastName) {
  return {
    firstName: fuzzyTokenPresent(text, firstName, 0.84),
    lastName: fuzzyTokenPresent(text, lastName, 0.84),
  };
}

export function extractCins(text) {
  const source = String(text ?? '');
  const found = new Set();
  const pattern = /(?<!\d)(?:\d[\s.\-]?){8}(?!\d)/g;
  for (const match of source.matchAll(pattern)) {
    const digits = match[0].replace(/\D/g, '');
    if (digits.length === 8) found.add(digits);
  }
  return [...found];
}

export function cinPresent(text, cin) {
  const expected = String(cin ?? '').replace(/\D/g, '');
  if (expected.length !== 8) return false;
  return extractCins(text).includes(expected);
}

export function extractDigitIdentifiers(text, minLength = 8, maxLength = 12) {
  const source = String(text ?? '');
  const found = new Set();
  const quantifier = `{${minLength},${maxLength}}`;
  const pattern = new RegExp(`(?<!\\d)(?:\\d[\\s.\\-]?)${quantifier}(?!\\d)`, 'g');
  for (const match of source.matchAll(pattern)) {
    const digits = match[0].replace(/\D/g, '');
    if (digits.length >= minLength && digits.length <= maxLength) found.add(digits);
  }
  return [...found];
}

export function identifierPresent(text, identifier, minLength = 8, maxLength = 12) {
  const expected = String(identifier ?? '').replace(/\D/g, '');
  if (expected.length < minLength || expected.length > maxLength) return false;
  return extractDigitIdentifiers(text, minLength, maxLength).includes(expected);
}

export function parseNumberToken(raw) {
  let cleaned = stripDiacritics(String(raw ?? '')).replace(/[^\d.,]/g, '');
  if (!cleaned) return null;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    const decimalIndex = Math.max(lastComma, lastDot);
    const integerPart = cleaned.slice(0, decimalIndex).replace(/[.,]/g, '');
    const decimalPart = cleaned.slice(decimalIndex + 1).replace(/[.,]/g, '');
    cleaned = `${integerPart || '0'}.${decimalPart}`;
  } else if (lastComma >= 0) {
    const pieces = cleaned.split(',');
    if (pieces.length > 2) cleaned = `${pieces.slice(0, -1).join('')}.${pieces.at(-1)}`;
    else cleaned = `${pieces[0]}.${pieces[1] || '0'}`;
  } else if (lastDot >= 0) {
    const pieces = cleaned.split('.');
    if (pieces.length > 2) cleaned = `${pieces.slice(0, -1).join('')}.${pieces.at(-1)}`;
  }

  cleaned = cleaned.replace(/^[.,]+|[.,]+$/g, '');
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

export function extractCurrencyAmounts(text) {
  const source = String(text ?? '');
  const values = [];
  const seen = new Set();

  const patterns = [
    /(\d[\d\s\u00A0\u202F.,]*\d|\d)\s*(?:TND|DT|DINARS?|DINAR)\b/gi,
    /(?:TND|DT|DINARS?|DINAR)\s*:?\s*(\d[\d\s\u00A0\u202F.,]*\d|\d)/gi,
  ];

  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const value = parseNumberToken(match[1]);
      if (value !== null && value > 0 && value < 100000000) {
        const key = value.toFixed(3);
        if (!seen.has(key)) {
          seen.add(key);
          values.push(value);
        }
      }
    }
  }
  return values;
}

function numbersInLine(line) {
  const values = [];
  for (const match of String(line).matchAll(/(?:\d[\d\s\u00A0\u202F.,]*\d|\d)/g)) {
    const value = parseNumberToken(match[0]);
    if (value !== null && value > 0 && value < 100000000) values.push(value);
  }
  return values;
}

export function extractSalary(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const keywordGroups = [
    ['net a payer', 'net à payer', 'salaire net', 'net mensuel', 'net a paye'],
    ['salaire brut', 'salaire de base', 'salaire mensuel', 'salaire'],
  ];

  for (const group of keywordGroups) {
    for (let i = 0; i < lines.length; i += 1) {
      const line = normalizeText(lines[i]);
      if (!group.some((keyword) => line.includes(normalizeText(keyword)))) continue;

      const sameLine = extractCurrencyAmounts(lines[i]);
      if (sameLine.length) return { value: sameLine[0], keyword: group[0], line: lines[i].trim() };
      const lineNumbers = numbersInLine(lines[i]);
      if (lineNumbers.length) return { value: lineNumbers[0], keyword: group[0], line: lines[i].trim() };

      const nextLine = lines[i + 1];
      if (nextLine) {
        const nextAmounts = extractCurrencyAmounts(nextLine);
        if (nextAmounts.length) return { value: nextAmounts[0], keyword: group[0], line: nextLine.trim() };
      }
    }
  }

  const allCurrency = extractCurrencyAmounts(text);
  if (allCurrency.length) {
    return { value: Math.max(...allCurrency), keyword: 'largest currency amount', line: null };
  }
  return null;
}

export function parseDateParts(year, month, day) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date;
}

export function extractDates(text) {
  const source = String(text ?? '');
  const dates = [];
  const seen = new Set();

  for (const match of source.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const date = parseDateParts(match[1], match[2], match[3]);
    if (date && !seen.has(date.toISOString())) {
      seen.add(date.toISOString());
      dates.push(date);
    }
  }

  for (const match of source.matchAll(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})\b/g)) {
    const date = parseDateParts(match[3], match[2], match[1]);
    if (date && !seen.has(date.toISOString())) {
      seen.add(date.toISOString());
      dates.push(date);
    }
  }

  const monthNames = Object.keys(FRENCH_MONTHS).join('|');
  const monthPattern = new RegExp(`\\b(\\d{1,2})\\s+(${monthNames})\\s+(\\d{4})\\b`, 'gi');
  for (const match of source.matchAll(monthPattern)) {
    const month = FRENCH_MONTHS[normalizeText(match[2])];
    const date = parseDateParts(match[3], month + 1, match[1]);
    if (date && !seen.has(date.toISOString())) {
      seen.add(date.toISOString());
      dates.push(date);
    }
  }

  return dates.sort((a, b) => a - b);
}

export function latestDate(text) {
  const dates = extractDates(text);
  return dates.length ? dates[dates.length - 1] : null;
}

export function dateAgeDays(date, now = new Date()) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  return Math.floor((end - start) / 86400000);
}

export function containsAnyKeyword(text, keywords) {
  const haystack = normalizeText(text);
  return keywords.some((keyword) => haystack.includes(normalizeText(keyword)));
}

export function matchedKeywords(text, keywords) {
  const haystack = normalizeText(text);
  return keywords.filter((keyword) => haystack.includes(normalizeText(keyword)));
}

export function extractBonusClass(text) {
  const haystack = normalizeText(text);
  const patterns = [
    /(?:bonus[\s-]*malus|classe|class)\s*[:#-]?\s*(\d{1,2})/i,
    /(?:bonus[\s-]*malus|classe|class)[^\d]{0,24}(\d{1,2})/i,
  ];
  for (const pattern of patterns) {
    const match = haystack.match(pattern);
    if (match) {
      const value = Number(match[1]);
      if (value >= 1 && value <= 11) return value;
    }
  }
  return null;
}

export function extractCnamIdentifier(text) {
  const haystack = String(text ?? '');
  const focused = haystack.match(/(?:cnam|matricule(?:\s+social)?|affiliation)[^\d]{0,30}(\d[\d\s.\-]{6,15}\d)/i);
  if (focused) {
    const digits = focused[1].replace(/\D/g, '');
    if (digits.length >= 8 && digits.length <= 12) return digits;
  }
  const identifiers = extractDigitIdentifiers(haystack, 8, 12);
  return identifiers[0] ?? null;
}

export function amountMatches(amounts, expected, tolerance = 1) {
  const target = Number(expected);
  if (!Number.isFinite(target)) return false;
  return amounts.some((value) => Math.abs(Number(value) - target) <= tolerance);
}

export function splitLines(text) {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}
