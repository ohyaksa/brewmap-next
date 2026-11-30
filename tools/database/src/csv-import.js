import { parse } from "csv-parse/sync";

/**
 * Parses legacy CSV as rows only. It deliberately does not infer BeanMaster,
 * PurchaseRecord, CoffeeNote or other domain mappings from column names.
 */
export function parseLegacyCsv(text, { delimiter = ",", bom = true } = {}) {
  if (typeof text !== "string") throw new TypeError("CSV input must be text");
  const rows = parse(text, {
    bom,
    columns: true,
    skip_empty_lines: true,
    delimiter,
    relax_quotes: false,
    relax_column_count: false,
    trim: false
  });
  return Object.freeze(rows.map((row) => Object.freeze({ ...row })));
}
