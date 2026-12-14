import type { EmpresaRow, VeiculoRow } from '../types/database';
import type { FuelType, ImportedFueling } from './ipirangaImport';

export type CreditMode = 'nenhum' | 'litros' | 'reais' | 'placa' | 'todos';
export type FuelPrices = Record<FuelType, number>;

export interface CalculatedFueling extends ImportedFueling {
  valorBruto: number;
  litrosCreditoUsados: number;
  valorCreditoLitros: number;
  valorCreditoPlaca: number;
  valorCreditoReais: number;
  valorLiquido: number;
}

export interface CobrancaCalculation {
  items: CalculatedFueling[];
  totalLitros: Record<FuelType, number>;
  litrosCreditoUsados: Record<FuelType, number>;
  litrosFaturados: Record<FuelType, number>;
  creditoLitrosRestante: Record<FuelType, number>;
  creditoPlacaUsado: Record<string, number>;
  creditoPlacaRestante: Record<string, number>;
  valorBruto: number;
  valorCreditoLitros: number;
  valorCreditoPlaca: number;
  valorCreditoReais: number;
  valorLiquido: number;
  creditoReaisRestante: number;
}

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
const zeroFuel = (): Record<FuelType, number> => ({ S10: 0, S500: 0, ARLA: 0 });

export function calculateCobranca(
  sourceItems: ImportedFueling[],
  prices: FuelPrices,
  company: EmpresaRow | null,
  vehicles: VeiculoRow[],
  mode: CreditMode
): CobrancaCalculation {
  const useLiters = mode === 'litros' || mode === 'todos';
  const usePlate = mode === 'placa' || mode === 'todos';
  const useReais = mode === 'reais' || mode === 'todos';
  const totalLitros = zeroFuel();
  const litrosCreditoUsados = zeroFuel();
  const litrosFaturados = zeroFuel();
  const availableLiters: Record<FuelType, number> = {
    S10: Math.max(0, Number(company?.credito_litros_s10 || 0)),
    S500: Math.max(0, Number(company?.credito_litros_s500 || 0)),
    ARLA: Math.max(0, Number(company?.credito_litros_arla || 0)),
  };
  const vehicleByPlate = new Map(vehicles.map((v) => [v.placa.trim().toUpperCase(), v]));
  const availablePlate = new Map(vehicles.map((v) => [v.placa.trim().toUpperCase(), Math.max(0, Number(v.credito || 0))]));
  const creditoPlacaUsado: Record<string, number> = {};
  let availableReais = Math.max(0, Number(company?.credito || 0));
  let valorBruto = 0;
  let valorCreditoLitros = 0;
  let valorCreditoPlaca = 0;
  let valorCreditoReais = 0;

  const items = sourceItems.map((item): CalculatedFueling => {
    const fuel = item.tipo_combustivel;
    const price = prices[fuel];
    if (!Number.isFinite(price) || price <= 0) throw new Error(`Informe o preço por litro de ${fuel}.`);
    const plate = item.placa.trim().toUpperCase();
    const gross = round2(item.litros * price);
    const usedLiters = useLiters ? Math.min(item.litros, availableLiters[fuel]) : 0;
    availableLiters[fuel] = round3(availableLiters[fuel] - usedLiters);
    const literValue = round2(usedLiters * price);
    let remaining = round2(gross - literValue);
    const plateAvailable = vehicleByPlate.has(plate) ? availablePlate.get(plate) || 0 : 0;
    const plateUsed = usePlate ? round2(Math.min(remaining, plateAvailable)) : 0;
    availablePlate.set(plate, round2(plateAvailable - plateUsed));
    creditoPlacaUsado[plate] = round2((creditoPlacaUsado[plate] || 0) + plateUsed);
    remaining = round2(remaining - plateUsed);
    const reaisUsed = useReais ? round2(Math.min(remaining, availableReais)) : 0;
    availableReais = round2(availableReais - reaisUsed);
    remaining = round2(remaining - reaisUsed);

    totalLitros[fuel] = round3(totalLitros[fuel] + item.litros);
    litrosCreditoUsados[fuel] = round3(litrosCreditoUsados[fuel] + usedLiters);
    litrosFaturados[fuel] = round3(litrosFaturados[fuel] + item.litros - usedLiters);
    valorBruto = round2(valorBruto + gross);
    valorCreditoLitros = round2(valorCreditoLitros + literValue);
    valorCreditoPlaca = round2(valorCreditoPlaca + plateUsed);
    valorCreditoReais = round2(valorCreditoReais + reaisUsed);
    return {
      ...item,
      valorBruto: gross,
      litrosCreditoUsados: round3(usedLiters),
      valorCreditoLitros: literValue,
      valorCreditoPlaca: plateUsed,
      valorCreditoReais: reaisUsed,
      valorLiquido: remaining,
    };
  });

  return {
    items, totalLitros, litrosCreditoUsados, litrosFaturados,
    creditoLitrosRestante: availableLiters,
    creditoPlacaUsado,
    creditoPlacaRestante: Object.fromEntries(availablePlate),
    valorBruto, valorCreditoLitros, valorCreditoPlaca, valorCreditoReais,
    valorLiquido: round2(valorBruto - valorCreditoLitros - valorCreditoPlaca - valorCreditoReais),
    creditoReaisRestante: availableReais,
  };
}
