import type { EmpresaRow, PostoName, VeiculoRow } from '../types/database';
import type { CreditMode } from './cobrancaCalculation';
import type { FuelType, ImportedFueling } from './ipirangaImport';

export type PriceInputs = Record<FuelType, string>;
export type PriceMode = 'vista' | 'prazo';

const emptyPrices = (): PriceInputs => ({ S10: '', S500: '', ARLA: '' });
const storageKey = (posto: PostoName, mode: PriceMode) => `gmg_nova_cobranca_precos_v1_${posto}${mode === 'prazo' ? '_prazo' : ''}`;
const validPrice = (value: string) => {
  if (!/^\d+(?:[,.]\d{1,2})?$/.test(value)) return false;
  const amount = Number(value.replace(',', '.'));
  return Number.isFinite(amount) && amount >= 0 && amount <= 10000;
};

export function loadSavedPrices(posto: PostoName, mode: PriceMode = 'vista'): PriceInputs {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey(posto, mode)) || '{}') as Partial<PriceInputs>;
    const prices = emptyPrices();
    for (const fuel of ['S10', 'S500', 'ARLA'] as const) {
      if (typeof stored[fuel] === 'string' && validPrice(stored[fuel])) prices[fuel] = stored[fuel];
    }
    return prices;
  } catch { return emptyPrices(); }
}

export function savePrice(posto: PostoName, fuel: FuelType, input: string, mode: PriceMode = 'vista'): void {
  const value = input.trim();
  if (!validPrice(value)) return;
  try {
    const prices = loadSavedPrices(posto, mode);
    prices[fuel] = value;
    localStorage.setItem(storageKey(posto, mode), JSON.stringify(prices));
  } catch { /* Armazenamento indisponível: o preço continua no formulário atual. */ }
}

export function suggestCreditMode(
  company: EmpresaRow | null,
  vehicles: VeiculoRow[],
  items: ImportedFueling[],
  manualPlate: string
): CreditMode {
  if (!company) return 'nenhum';
  const hasLiters = [company.credito_litros_s10, company.credito_litros_s500, company.credito_litros_arla]
    .some((value) => Number(value || 0) > 0);
  const hasReais = Number(company.credito || 0) > 0;
  const plates = new Set(items.length
    ? items.map((item) => item.placa.trim().toUpperCase())
    : manualPlate ? [manualPlate.trim().toUpperCase()] : []);
  const hasPlate = vehicles.some((vehicle) =>
    plates.has(vehicle.placa.trim().toUpperCase()) && Number(vehicle.credito || 0) > 0
  );
  const available = [hasLiters, hasPlate, hasReais].filter(Boolean).length;
  if (available > 1) return 'todos';
  if (hasLiters) return 'litros';
  if (hasPlate) return 'placa';
  if (hasReais) return 'reais';
  return 'nenhum';
}
