import { AppliedFilter } from './dalgo.config';

/** Escapes a string as a Rison string literal (`'` -> `!'`, `!` -> `!!`). */
export function toRisonString(value: string): string {
  return `'${value.replace(/!/g, '!!').replace(/'/g, "!'")}'`;
}

/**
 * Builds Superset's `native_filters` URL param (Rison). Must stay a single-line string.
 * Shape matches the one used by the existing cityfinance Dalgo embeds, with values escaped.
 * A filter with several values (multi-select) lists them all; a filter with none is left out.
 */
export function buildNativeFilters(filters: AppliedFilter[]): string {
  const body = filters
    .map(({ id, column, value }) => {
      const values = (typeof value === 'string' ? [value] : [...value]).filter((v) => v.trim());
      if (!values.length) return '';
      const label = toRisonString(values.join(', '));
      const list = values.map(toRisonString).join(',');
      return `${id}:(__cache:(label:${label},validateStatus:!f,value:!(${list})),extraFormData:(filters:!((col:${column},op:IN,val:!(${list})))),filterState:(label:${label},validateStatus:!f,value:!(${list})),id:${id},ownState:())`;
    })
    .filter(Boolean)
    .join(',');
  return body ? `(${body})` : '';
}
