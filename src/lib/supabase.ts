import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Variáveis de ambiente VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY são obrigatórias no arquivo .env'
  );
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'gmg_app_auth_session',
  },
});

/**
 * Busca paginada 100% Read-Only para evitar o bug de truncamento de 1.000 linhas do PostgREST
 * quando tabelas possuem mais de 1.000 registros (ex.: cobrancas = 2.046, pagamentos = 1.542).
 */
export async function fetchAllRowsReadOnly<T>(
  tableName: string,
  columns: string,
  filterFn?: (query: any) => any
): Promise<T[]> {
  const pageSize = 1000;
  let from = 0;
  const allRows: T[] = [];

  while (true) {
    let query = supabase
      .from(tableName)
      .select(columns)
      .range(from, from + pageSize - 1);

    if (filterFn) {
      query = filterFn(query);
    }

    const { data, error } = await query;
    if (error) {
      throw error;
    }

    const batch = (data ?? []) as T[];
    allRows.push(...batch);

    if (batch.length < pageSize) {
      break;
    }
    from += pageSize;
  }

  return allRows;
}
