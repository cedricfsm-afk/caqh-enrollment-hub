import { useEffect, useId, useState } from 'react';

/**
 * A form problem tied to the boxes it is about: they turn red, read the message out, and the first one gets the focus.
 * Spread `mark(name)` on a box, call `fail(message, name)` when it can't be saved, and put `message` where the text goes.
 */
export function useFieldError() {
  const id = useId();
  const [problem, setProblem] = useState<{ text: string; fields: string[] } | null>(null);
  useEffect(() => {
    if (problem?.fields.length) document.querySelector<HTMLElement>(`[data-problem="${id}"]`)?.focus();
  }, [problem, id]);
  return {
    error: problem?.text ?? '',
    fail: (text: string, ...fields: string[]) => setProblem({ text, fields }),
    clear: () => setProblem(null),
    mark: (field: string) => (problem?.fields.includes(field) ? { 'aria-invalid': true, 'aria-describedby': id, 'data-problem': id } as const : {}),
    message: problem && <p id={id} role="alert" className="error">{problem.text}</p>,
  };
}
