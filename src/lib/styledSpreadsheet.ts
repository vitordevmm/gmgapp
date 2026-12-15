import XLSX from 'xlsx-js-style';

type Row = Record<string, string | number>;
type SheetSpec = { title: string; rows: Row[]; widths?: number[] };

const navy = '12345B';
const blue = '0873C5';
const red = 'C62828';
const green = '008F59';
const amber = 'A65D00';
const moneyFormat = '"R$" #,##0.00;[Red]("R$" #,##0.00);"R$" 0.00';
const decimalFormat = '#,##0.00;[Red](#,##0.00);0.00';

function category(header: string, value: string | number): 'debit' | 'credit' | 'income' | 'expense' | 'status' | 'normal' {
  const h = header.toLocaleLowerCase('pt-BR');
  if (/débito|devedor|a cobrar|saída|saídas|valor bruto|valor total/.test(h)) return 'debit';
  if (/crédito|saldo \(l\)/.test(h)) return 'credit';
  if (/entrada|recebido|valor pago|pagamento/.test(h)) return 'income';
  if (/diferença|líquido/.test(h)) return Number(value) < 0 ? 'expense' : 'income';
  if (/status|tipo/.test(h)) return 'status';
  return 'normal';
}

export function makeStyledSheet(rows: Row[], widths?: number[], title = '') {
  const sheet = XLSX.utils.json_to_sheet(rows);
  const headers = Object.keys(rows[0] || {});
  sheet['!cols'] = headers.map((header, index) => ({ wch: widths?.[index] || Math.min(48, Math.max(16, header.length + 5)) }));
  sheet['!rows'] = [{ hpt: 31 }, ...rows.map(() => ({ hpt: 25 }))];
  if (headers.length) {
    sheet['!autofilter'] = { ref: `A1:${XLSX.utils.encode_col(headers.length - 1)}${rows.length + 1}` };
    sheet['!freeze'] = { xSplit: 0, ySplit: 1 } as never;
  }
  for (let c = 0; c < headers.length; c++) {
    const address = XLSX.utils.encode_cell({ r: 0, c });
    const cell = sheet[address];
    if (cell) cell.s = { fill: { fgColor: { rgb: blue } }, font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 11 }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: { bottom: { style: 'medium', color: { rgb: navy } } } };
  }
  for (let r = 0; r < rows.length; r++) for (let c = 0; c < headers.length; c++) {
    const address = XLSX.utils.encode_cell({ r: r + 1, c });
    const cell = sheet[address];
    if (!cell) continue;
    const header = headers[c];
    const value = rows[r][header];
    const indicator = header === 'Valor' ? String(rows[r][headers[0]] || '') : '';
    let kind = category(indicator || header, value);
    if (/saídas/i.test(title) && /valor|preço/i.test(header)) kind = 'expense';
    if (/entradas/i.test(title) && /valor|preço/i.test(header)) kind = 'income';
    const isSummary = String(rows[r][headers[0]] || '').toLocaleUpperCase('pt-BR') === 'TOTAL';
    let color = kind === 'debit' || kind === 'expense' ? red : kind === 'credit' || kind === 'income' ? green : navy;
    if (kind === 'status') {
      const label = String(value).toLocaleLowerCase('pt-BR');
      color = /pago|cobrado|entrada/.test(label) ? green : /sem vínculo|devolvido|saída/.test(label) ? red : amber;
    }
    if (c === 0 && !isSummary && kind === 'normal') color = blue;
    cell.s = {
      fill: { fgColor: { rgb: isSummary ? 'DDEAF8' : r % 2 ? 'F3F7FC' : 'FFFFFF' } },
      font: { color: { rgb: color }, bold: isSummary || kind !== 'normal' || c === 0, sz: 10 },
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
      border: { bottom: { style: 'hair', color: { rgb: 'D8E2EF' } } },
    };
    if (typeof value === 'number') cell.z = /\(R\$\)|^Crédito$|^Entrada$|^Saída$|^Saldo devedor$/.test(header) || (header === 'Valor' && /R\$/.test(indicator)) ? moneyFormat : decimalFormat;
  }
  return sheet;
}

export function exportStyledBook(filename: string, sheets: SheetSpec[]) {
  const book = XLSX.utils.book_new();
  for (const spec of sheets) {
    const nameColumn = ['Empresa no Excel', 'Empresa no arquivo', 'Empresa', 'Nome'].find((key) => spec.rows.some((row) => Object.prototype.hasOwnProperty.call(row, key)));
    const rows = nameColumn ? [...spec.rows].sort((a, b) => {
      const first = String(a[nameColumn] || '').trim();
      const second = String(b[nameColumn] || '').trim();
      if (!first) return second ? 1 : 0;
      if (!second) return -1;
      return first.localeCompare(second, 'pt-BR', { sensitivity: 'base', numeric: true });
    }) : spec.rows;
    XLSX.utils.book_append_sheet(book, makeStyledSheet(rows, spec.widths, spec.title), spec.title);
  }
  XLSX.writeFile(book, filename);
}
