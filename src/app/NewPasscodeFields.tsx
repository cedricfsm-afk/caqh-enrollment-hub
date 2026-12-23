export const MIN_PASSCODE = 8;

/** Why this new passcode can't be used, or ''. */
export const passcodeProblem = (pass: string, confirm: string): string =>
  pass.length < MIN_PASSCODE ? `Use at least ${MIN_PASSCODE} characters.` : pass !== confirm ? 'Passcodes do not match.' : '';

export function NewPasscodeFields({ pass, confirm, onPass, onConfirm }: {
  pass: string; confirm: string; onPass: (v: string) => void; onConfirm: (v: string) => void;
}) {
  return (
    <>
      <label>New passcode<input type="password" autoComplete="new-password" value={pass} onChange={(e) => onPass(e.target.value)} /></label>
      <label>Confirm passcode<input type="password" autoComplete="new-password" value={confirm} onChange={(e) => onConfirm(e.target.value)} /></label>
    </>
  );
}
