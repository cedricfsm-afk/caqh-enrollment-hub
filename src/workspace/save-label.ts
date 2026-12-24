export const plural = (n: number) => `${n} location${n === 1 ? '' : 's'}`;
/** "Add 1 location, update 2" */
export const saveLabel = (added: number, updated: number) =>
  [added || !updated ? `Add ${plural(added)}` : '', updated ? `${added ? 'update' : 'Update'} ${added ? updated : plural(updated)}` : ''].filter(Boolean).join(', ');
