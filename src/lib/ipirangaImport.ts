import * as XLSX from 'xlsx';
import type { EmpresaRow } from '../types/database';

export type FuelType = 'S10' | 'S500' | 'ARLA';

export interface ImportedFueling {
  empresa: string;
  placa: string;
  data_hora: string;
  litros: number;
  tipo_combustivel: FuelType;
  frentista: string;
  posto: string;
}

export interface ImportResult {
  items: ImportedFueling[];
  warnings: string[];
}

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 10000;
const normalize = (value: unknown) => String(value ?? '').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').trim();

function parseDelimited(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] || '';
  const separator = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const char = clean[i];
    if (char === '"') {
      if (quoted && clean[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (char === separator && !quoted) {
      row.push(cell); cell = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
    } else cell += char;
  }
  if (quoted) throw new Error('O arquivo de texto tem aspas sem fechamento.');
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

function parseVolume(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  const text = String(raw ?? '').replace(/\s/g, '').trim();
  if (!text) return NaN;
  let normalized = text;
  if (text.includes(',') && text.includes('.')) {
    normalized = text.lastIndexOf(',') > text.lastIndexOf('.')
      ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (text.includes(',')) normalized = text.replace(',', '.');
  return Number(normalized);
}

function fuelFrom(...values: unknown[]): FuelType | null {
  const text = normalize(values.join(' '));
  if (/\barla(?:\s*32)?\b/.test(text)) return 'ARLA';
  if (/\bs[ -]?500\b|diesel comum/.test(text)) return 'S500';
  if (/\bs[ -]?10\b/.test(text)) return 'S10';
  return null;
}

function parseRows(rows: unknown[][], source: string): ImportResult {
  if (rows.length < 2) throw new Error(`${source}: não há abastecimentos no arquivo.`);
  if (rows.length > MAX_ROWS + 1) throw new Error(`${source}: limite de ${MAX_ROWS} linhas excedido.`);
  const headers = rows[0].map(normalize);
  const find = (...names: string[]) => headers.findIndex((header) => names.some((name) => header === name));
  const column = {
    company: find('empresa', 'descricao', 'cliente', 'agregado'),
    plate: find('placa'),
    volume: find('volume', 'volume (l)', 'volume (l.)', 'litros', 'quantidade'),
    date: find('data/hora inicio', 'data/hora', 'data/hora final'),
    fuel: find('combustivel', 'produto'),
    tank: find('tanque'),
    pump: find('bomba'),
    attendant: find('frentista'),
    station: find('posto'),
  };
  if (column.company < 0 || column.plate < 0 || column.volume < 0 || column.date < 0) {
    throw new Error(`${source}: faltam colunas de empresa, placa, volume ou data/hora.`);
  }
  const items: ImportedFueling[] = [];
  const warnings: string[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row?.some((value) => String(value ?? '').trim())) continue;
    const company = String(row[column.company] ?? '').trim();
    const plate = String(row[column.plate] ?? '').trim().toUpperCase();
    const volume = parseVolume(row[column.volume]);
    const date = String(row[column.date] ?? '').trim();
    const fuel = fuelFrom(
      column.fuel >= 0 ? row[column.fuel] : '',
      column.tank >= 0 ? row[column.tank] : '',
      column.pump >= 0 ? row[column.pump] : ''
    );
    if (!company || !plate || !date || !fuel || !Number.isFinite(volume) || volume <= 0) {
      warnings.push(`Linha ${i + 1}: empresa, placa, data, combustível ou volume inválido.`);
      continue;
    }
    items.push({
      empresa: company,
      placa: plate,
      data_hora: date,
      litros: volume,
      tipo_combustivel: fuel,
      frentista: column.attendant >= 0 ? String(row[column.attendant] || 'Não informado').trim() : 'Não informado',
      posto: column.station >= 0 ? String(row[column.station] || '').trim() : '',
    });
  }
  if (!items.length) throw new Error(`${source}: nenhuma linha válida encontrada. ${warnings[0] || ''}`);
  return { items, warnings };
}

export async function parseIpirangaFile(file: File): Promise<ImportResult> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (!['txt', 'csv', 'xls', 'xlsx'].includes(ext || '')) {
    throw new Error('Selecione um arquivo .txt, .csv, .xls ou .xlsx.');
  }
  if (file.size > MAX_FILE_BYTES) throw new Error('O arquivo deve ter no máximo 5 MB.');
  if (!file.size) throw new Error('O arquivo está vazio.');
  if (ext === 'txt' || ext === 'csv') return parseRows(parseDelimited(await file.text()), file.name);
  const bytes = await file.arrayBuffer();
  const workbook = XLSX.read(bytes, { type: 'array', cellDates: false });
  const results = workbook.SheetNames.map((name) => {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], {
      header: 1, defval: '', raw: false, blankrows: false,
    });
    if (!rows.length) return { items: [], warnings: [] };
    return parseRows(rows, `${file.name} — ${name}`);
  });
  const items = results.flatMap((result) => result.items);
  if (!items.length) throw new Error('A planilha não contém abastecimentos válidos.');
  return { items, warnings: results.flatMap((result) => result.warnings) };
}

export const normalizeCompanyName = (value: unknown) => normalize(value)
  .replace(/[^a-z0-9]+/g, ' ').trim();
const normalizeCompanyNameWithSpelling = (value: unknown) => normalizeCompanyName(value).replace(/z/g, 's');
const isNamePrefix = (left: string, right: string) =>
  left.startsWith(`${right} `) || right.startsWith(`${left} `);

/** Um nome abreviado da Ipiranga só serve quando identifica uma empresa única. */
export function findIpirangaCompanies(names: string[], companies: EmpresaRow[]): EmpresaRow[] {
  const matchesForEachName = names.map((name) => {
    const source = normalizeCompanyName(name);
    if (!source) return [];
    const exact = companies.filter((company) =>
      [company.nome, ...(company.apelidos || '').split(',')]
        .some((candidate) => normalizeCompanyName(candidate) === source)
    );
    if (exact.length) return exact;
    const tolerantSource = normalizeCompanyNameWithSpelling(name);
    const spelling = companies.filter((company) =>
      [company.nome, ...(company.apelidos || '').split(',')]
        .some((candidate) => normalizeCompanyNameWithSpelling(candidate) === tolerantSource)
    );
    if (spelling.length) return spelling;
    const prefix = companies.filter((company) => {
      if (company.apelidos?.trim()) return false;
      const official = normalizeCompanyName(company.nome);
      return isNamePrefix(official, source);
    });
    if (prefix.length) return prefix;
    return companies.filter((company) => {
      if (company.apelidos?.trim()) return false;
      const official = normalizeCompanyNameWithSpelling(company.nome);
      return isNamePrefix(official, tolerantSource);
    });
  });
  return companies.filter((company) => matchesForEachName.every((matches) =>
    matches.some((match) => match.id === company.id)
  ));
}
