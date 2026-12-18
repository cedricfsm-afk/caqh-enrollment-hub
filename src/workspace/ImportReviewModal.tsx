import type { ImportPlanItem } from '../import/import-batch';

export function ImportReviewModal(_: {
  plan: ImportPlanItem[]; onCancel: () => void; onApply: (accepted: Record<string, string[]>) => Promise<void>;
}) {
  return null;
}
