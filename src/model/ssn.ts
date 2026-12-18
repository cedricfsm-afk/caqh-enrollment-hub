export const maskSsn = (last4: string): string => (last4 ? `***-**-${last4}` : '');
