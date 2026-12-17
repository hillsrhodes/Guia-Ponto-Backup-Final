/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export function stripCnpjDigits(value: string): string {
  return String(value || '').replace(/\D/g, '').slice(0, 14);
}

export function formatCnpj(value: string): string {
  const digits = stripCnpjDigits(value);
  if (digits.length <= 2) return digits;
  if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  if (digits.length <= 8) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
  if (digits.length <= 12) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  }
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;
}

/**
 * Validates a Brazilian CNPJ (14 digits + official Modulo 11 check digits).
 */
export function isValidCnpj(value: string): boolean {
  const digits = stripCnpjDigits(value);
  if (digits.length !== 14) return false;

  // Reject known invalid sequences with all identical digits
  if (/^(\d)\1{13}$/.test(digits)) return false;

  const calcDigit = (base: string, weights: number[]): number => {
    let sum = 0;
    for (let i = 0; i < weights.length; i++) {
      sum += Number(base[i]) * weights[i];
    }
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };

  const firstWeights = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const secondWeights = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  const d1 = calcDigit(digits.slice(0, 12), firstWeights);
  const d2 = calcDigit(digits.slice(0, 13), secondWeights);

  return Number(digits[12]) === d1 && Number(digits[13]) === d2;
}
