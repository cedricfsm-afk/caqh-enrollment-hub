/** Splits camelCase, snake_case, dotted names into lower-case words. */
export const normalize = (name: string): string =>
  name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^A-Za-z0-9]+/g, ' ').trim().toLowerCase();
