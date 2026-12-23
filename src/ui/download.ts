/** Saves text as a file on this device. */
export function downloadText(text: string, name: string, type = 'text/csv'): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Saves a finished file on this device. */
export function downloadBytes(bytes: Uint8Array, name: string, type: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
