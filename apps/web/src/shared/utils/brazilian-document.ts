export function normalizeDocument(value: string): string {
  return value.replace(/\D/g, '');
}

function hasAllRepeatedDigits(digits: string): boolean {
  return /^(\d)\1+$/.test(digits);
}

function calculateCpfCheckDigit(digits: string, length: number): number {
  let sum = 0;
  for (let i = 0; i < length; i++) {
    sum += Number(digits[i]) * (length + 1 - i);
  }
  const remainder = (sum * 10) % 11;
  return remainder === 10 ? 0 : remainder;
}

export function isValidCpf(value: string): boolean {
  const digits = normalizeDocument(value);
  if (digits.length !== 11 || hasAllRepeatedDigits(digits)) {
    return false;
  }

  const firstCheck = calculateCpfCheckDigit(digits, 9);
  if (firstCheck !== Number(digits[9])) {
    return false;
  }

  const secondCheck = calculateCpfCheckDigit(digits, 10);
  return secondCheck === Number(digits[10]);
}

function calculateCnpjCheckDigit(digits: string, weights: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < weights.length; i++) {
    sum += Number(digits[i]) * weights[i];
  }
  const remainder = sum % 11;
  return remainder < 2 ? 0 : 11 - remainder;
}

const CNPJ_FIRST_WEIGHTS = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;
const CNPJ_SECOND_WEIGHTS = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;

export function isValidCnpj(value: string): boolean {
  const digits = normalizeDocument(value);
  if (digits.length !== 14 || hasAllRepeatedDigits(digits)) {
    return false;
  }

  const firstCheck = calculateCnpjCheckDigit(digits, CNPJ_FIRST_WEIGHTS);
  if (firstCheck !== Number(digits[12])) {
    return false;
  }

  const secondCheck = calculateCnpjCheckDigit(digits, CNPJ_SECOND_WEIGHTS);
  return secondCheck === Number(digits[13]);
}

export function isValidBrazilianDocument(value: string): boolean {
  const digits = normalizeDocument(value);
  if (digits.length === 11) {
    return isValidCpf(digits);
  }
  if (digits.length === 14) {
    return isValidCnpj(digits);
  }
  return false;
}

export function formatBrazilianDocument(value: string): string {
  const digits = normalizeDocument(value);

  if (digits.length === 11) {
    return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  }

  if (digits.length === 14) {
    return digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  }

  return value;
}
