import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.98.0';

interface SupabaseSchemaErrorLike {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
}

const MISSING_COLUMN_ERROR_CODES = new Set(['PGRST204', '42703']);

export function isMissingSupabaseColumnError(
  error: SupabaseSchemaErrorLike | null | undefined,
  columns: readonly string[],
): boolean {
  if (!error) {
    return false;
  }

  const haystack = [error.message, error.details, error.hint]
    .filter((value): value is string => typeof value === 'string' && value.length > 0)
    .join(' ')
    .toLowerCase();

  if (
    columns.length > 0 &&
    !columns.some((column) => haystack.includes(column.toLowerCase()))
  ) {
    return false;
  }

  if (error.code && MISSING_COLUMN_ERROR_CODES.has(error.code)) {
    return true;
  }

  return (
    haystack.includes('schema cache') ||
    haystack.includes('undefined column') ||
    haystack.includes('could not find')
  );
}

export async function insertWithOptionalColumns<Row extends Record<string, unknown>, FullRow extends Row>(
  supabase: SupabaseClient,
  table: string,
  payload: FullRow,
  fallbackPayload: Row,
  optionalColumns: readonly string[],
) {
  let { error } = await supabase.from(table).insert(payload);

  if (isMissingSupabaseColumnError(error, optionalColumns)) {
    ({ error } = await supabase.from(table).insert(fallbackPayload));
  }

  return { error };
}
