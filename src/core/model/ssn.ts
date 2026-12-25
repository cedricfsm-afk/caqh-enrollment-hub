export const maskSsn = (last4: string): string => (last4 ? `***-**-${last4}` : '');

/** Returns 9 digits for a plausible SSN, or null. Area 000/666/9xx, group 00 and serial 0000 are invalid. */
export function normalizeSsn(input: string): string | null {
  const d = input.replace(/[\s-]/g, '');
  if (!/^\d{9}$/.test(d)) return null;
  const area = d.slice(0, 3);
  if (area === '000' || area === '666' || area[0] === '9') return null;
  if (d.slice(3, 5) === '00' || d.slice(5) === '0000') return null;
  return d;
}

/** Tax ID / SSN as digits only (dashes and spaces stripped), for input, copy, exports and form fill. */
export const digitsOnly = (s: string | undefined | null): string => (s ?? '').replace(/\D/g, '');
