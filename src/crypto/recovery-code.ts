import { randomBytes } from './b64';

/** 32 characters without I, L, O or U, so a printed code can't be misread. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LENGTH = 24; // 5 bits each: 120 random bits

export const formatCode = (code: string): string => code.match(/.{1,4}/g)?.join('-') ?? '';

export const newRecoveryCode = (): string =>
  formatCode([...randomBytes(LENGTH)].map((b) => ALPHABET[b % ALPHABET.length]).join(''));

/** What the person typed, without dashes, spaces, case or look-alike letters. */
export const normalizeCode = (typed: string): string =>
  typed.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
