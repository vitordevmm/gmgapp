import React, { useEffect, useMemo, useRef, useState } from 'react';
import LoadingSkeleton from './LoadingSkeleton';
import { describeChargeError } from '../lib/cobrancaError';
import { Calculator, Check, Eye, FileSpreadsheet, Loader2, Printer, Save, Search, Trash2, X } from 'lucide-react';
import { fetchAllRowsReadOnly, supabase } from '../lib/supabase';
import { calculateCobranca, type CalculatedFueling, type CreditMode, type FuelPrices } from '../lib/cobrancaCalculation';
import { loadSavedPrices, savePrice, suggestCreditMode, type PriceMode } from '../lib/cobrancaPreferences';
import { findIpirangaCompanies, normalizeCompanyName, parseIpirangaFile, type FuelType, type ImportedFueling } from '../lib/ipirangaImport';
import { printFullReportElement } from '../lib/printReport';
import type { EmpresaRow, PostoName, VeiculoRow } from '../types/database';
import { SingleDatePicker } from './CustomCalendar';
import { CustomFileInput, CustomSelect, type CustomSelectOption } from './CustomUI';

interface NovaCobrancaProps { selectedPosto: PostoName }
const fuels: FuelType[] = ['S10', 'S500', 'ARLA'];
const fuelLabels: Record<FuelType, string> = { S10: 'Diesel S10', S500: 'Diesel S500', ARLA: 'Arla 32' };
const creditOptions: CustomSelectOption<CreditMode>[] = [
  { value: 'nenhum', label: 'Sem crédito' },
  { value: 'litros', label: 'Crédito em litros' },
  { value: 'reais', label: 'Crédito em reais' },
  { value: 'placa', label: 'Crédito da placa' },
  { value: 'todos', label: 'Todos os créditos', description: 'Litros, placa e reais, nessa ordem' },
];
const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
const money3 = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(value);
const quantity = (value: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 }).format(value);
const todayISO = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const dateBR = (iso: string) => iso ? iso.split('-').reverse().join('/') : '—';
const numberFromInput = (value: string) => {
  const clean = value.trim().replace(/\s/g, '');
  if (!clean) return 0;
  return Number(clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean);
};
const itemKey = (item: ImportedFueling) => [
  normalizeCompanyName(item.empresa), item.placa, item.data_hora,
  item.tipo_combustivel, item.litros.toFixed(3),
].join('|');

export const NovaCobranca: React.FC<NovaCobrancaProps> = ({ selectedPosto }) => {
  const [companies, setCompanies] = useState<EmpresaRow[]>([]);
  const [vehicles, setVehicles] = useState<VeiculoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [companyId, setCompanyId] = useState('');
  const [companyQuery, setCompanyQuery] = useState('');
  const [companySearchOpen, setCompanySearchOpen] = useState(false);
  const [highlightedCompany, setHighlightedCompany] = useState(0);
  const companySearchRef = useRef<HTMLDivElement>(null);
  const companySuggestionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [chargeDate, setChargeDate] = useState(todayISO);
  const [creditMode, setCreditMode] = useState<CreditMode>('nenhum');
  const [creditModeOverridden, setCreditModeOverridden] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [items, setItems] = useState<ImportedFueling[]>([]);
  const [manualPlate, setManualPlate] = useState('');
  const [manualVolumes, setManualVolumes] = useState<Record<FuelType, string>>({ S10: '', S500: '', ARLA: '' });
  const [priceMode, setPriceMode] = useState<PriceMode>('vista');
  const [vistaPriceInputs, setVistaPriceInputs] = useState<Record<FuelType, string>>(() => loadSavedPrices(selectedPosto, 'vista'));
  const [prazoPriceInputs, setPrazoPriceInputs] = useState<Record<FuelType, string>>(() => loadSavedPrices(selectedPosto, 'prazo'));
  const priceInputs = priceMode === 'vista' ? vistaPriceInputs : prazoPriceInputs;
  const [reportOpen, setReportOpen] = useState(false);
  const [saveConfirmOpen, setSaveConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveIssue, setSaveIssue] = useState<ReturnType<typeof describeChargeError> | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const saveAttempt = useRef<{ fingerprint: string; key: string } | null>(null);
  // RPC validada no projeto de testes e instalada na produção em 14/12/2026.
  const saveEnabled = true;

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetchAllRowsReadOnly<EmpresaRow>('empresas', 'id,nome,cnpj,contato_whatsapp,posto,apelidos,credito,debito,credito_litros_s10,credito_litros_s500,credito_litros_arla'),
      fetchAllRowsReadOnly<VeiculoRow>('veiculos', 'id,placa,modelo,empresa_id,credito,debito,debito_litros_s10,debito_litros_s500,debito_litros_arla'),
    ]).then(([companyRows, vehicleRows]) => {
      if (!alive) return;
      setCompanies(companyRows); setVehicles(vehicleRows); setLoading(false);
    }).catch((cause) => {
      if (!alive) return;
      setError(cause instanceof Error ? cause.message : 'Não foi possível carregar as empresas.');
      setLoading(false);
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    setCompanyId(''); setCompanyQuery(''); setCompanySearchOpen(false);
    setItems([]); setFile(null); setManualPlate('');
    setCreditModeOverridden(false);
    setVistaPriceInputs(loadSavedPrices(selectedPosto, 'vista'));
    setPrazoPriceInputs(loadSavedPrices(selectedPosto, 'prazo'));
    setError(null); setMessage(null);
  }, [selectedPosto]);

  const visibleCompanies = useMemo(() => companies.filter((company) => {
    const posto = (company.posto || 'Tupaciguara').trim().toLocaleLowerCase('pt-BR');
    return posto === selectedPosto.toLocaleLowerCase('pt-BR') || posto === 'ambos' || posto === 'ambas';
  }).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')), [companies, selectedPosto]);
  const company = visibleCompanies.find((value) => value.id === companyId) || null;
  const companyVehicles = vehicles.filter((value) => value.empresa_id === companyId);
  const searchVehiclesByCompany = useMemo(() => {
    const grouped = new Map<string, VeiculoRow[]>();
    for (const vehicle of vehicles) {
      const list = grouped.get(vehicle.empresa_id);
      if (list) list.push(vehicle);
      else grouped.set(vehicle.empresa_id, [vehicle]);
    }
    return grouped;
  }, [vehicles]);
  const showAllCompanies = company && normalizeCompanyName(companyQuery) === normalizeCompanyName(company.nome);
  const matchingCompanies = visibleCompanies.filter((value) => {
    const query = normalizeCompanyName(companyQuery);
    if (!query || showAllCompanies) return true;
    return [value.nome, value.apelidos, value.cnpj, value.contato_whatsapp].some((field) => normalizeCompanyName(field).includes(query))
      || (searchVehiclesByCompany.get(value.id) || []).some((vehicle) =>
        [vehicle.placa, vehicle.modelo].some((field) => normalizeCompanyName(field).includes(query))
      );
  });
  useEffect(() => {
    if (company) setCompanyQuery(company.nome);
  }, [company?.id, company?.nome]);
  useEffect(() => { setHighlightedCompany(0); }, [companyQuery, selectedPosto]);
  useEffect(() => {
    if (!companySearchOpen) return;
    companySuggestionRefs.current[highlightedCompany]?.scrollIntoView({ block: 'nearest' });
  }, [companySearchOpen, highlightedCompany]);
  useEffect(() => {
    const closeOutside = (event: MouseEvent) => {
      if (!companySearchRef.current?.contains(event.target as Node)) setCompanySearchOpen(false);
    };
    document.addEventListener('mousedown', closeOutside);
    return () => document.removeEventListener('mousedown', closeOutside);
  }, []);
  const selectCompany = (id: string) => {
    setCompanyId(id);
    setCompanyQuery(visibleCompanies.find((value) => value.id === id)?.nome || '');
    setCompanySearchOpen(false);
    setItems([]); setFile(null); setManualPlate(''); setCreditModeOverridden(false);
  };
  const handleCompanySearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!companySearchOpen) {
        setCompanySearchOpen(true);
        setHighlightedCompany(event.key === 'ArrowUp' ? Math.max(0, matchingCompanies.length - 1) : 0);
      } else if (matchingCompanies.length) {
        setHighlightedCompany((previous) => event.key === 'ArrowDown'
          ? (previous + 1) % matchingCompanies.length
          : (previous - 1 + matchingCompanies.length) % matchingCompanies.length);
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (companySearchOpen && matchingCompanies[highlightedCompany]) selectCompany(matchingCompanies[highlightedCompany].id);
      else if (matchingCompanies.length === 1) selectCompany(matchingCompanies[0].id);
    } else if (event.key === 'Escape') setCompanySearchOpen(false);
  };
  const plateOptions: CustomSelectOption<string>[] = [
    { value: '', label: 'Sem placa vinculada' },
    ...companyVehicles.sort((a, b) => a.placa.localeCompare(b.placa)).map((value) => ({ value: value.placa, label: value.placa })),
  ];

  const handleFile = async (nextFile: File | null) => {
    setFile(nextFile);
    setError(null); setMessage(null);
    if (!nextFile) return;
    try {
      const parsed = await parseIpirangaFile(nextFile);
      if (parsed.warnings.length) throw new Error(`${parsed.warnings.length} linha(s) inválida(s). ${parsed.warnings.slice(0, 3).join(' ')} Nenhuma linha foi importada.`);
      const wrongPosto = parsed.items.find((item) => item.posto && !normalizeCompanyName(item.posto).includes(normalizeCompanyName(selectedPosto)));
      if (wrongPosto) throw new Error(`O arquivo contém abastecimentos de outro posto: ${wrongPosto.posto}.`);
      const names = Array.from(new Set([...items, ...parsed.items].map((item) => item.empresa)));
      const candidates = findIpirangaCompanies(names, visibleCompanies);
      const matched = items.length
        ? candidates.find((value) => value.id === companyId)
        : candidates.length === 1 ? candidates[0] : null;
      if (!matched) {
        throw new Error(`Os nomes ${names.join(', ')} não identificam uma única empresa neste posto. Se houver empresas com nomes parecidos, cadastre o nome exato da Ipiranga nos apelidos da empresa correta ou envie um arquivo por empresa.`);
      }
      const existing = new Set(items.map(itemKey));
      if (parsed.items.some((item) => existing.has(itemKey(item)))) {
        throw new Error('O arquivo contém abastecimentos já importados. Confira a planilha e limpe a importação antes de tentar novamente.');
      }
      setCompanyId(matched.id);
      setCompanyQuery(matched.nome);
      if (!items.length) setCreditModeOverridden(false);
      setItems((previous) => [...previous, ...parsed.items]);
      setMessage(`${parsed.items.length} abastecimento(s) importado(s) para ${matched.nome}. Revise os preços e o cálculo antes de salvar.`);
    } catch (cause) {
      setFile(null);
      setError(cause instanceof Error ? cause.message : 'Não foi possível ler o arquivo.');
    }
  };

  const manualItems: ImportedFueling[] = items.length || !company ? [] : fuels.flatMap((fuel) => {
    const liters = numberFromInput(manualVolumes[fuel]);
    return Number.isFinite(liters) && liters > 0 ? [{
      empresa: company.nome,
      placa: manualPlate || 'SEM PLACA',
      data_hora: `${dateBR(chargeDate)} 12:00:00`,
      litros: liters,
      tipo_combustivel: fuel,
      frentista: 'Manual',
      posto: selectedPosto,
    }] : [];
  });
  const sourceItems = items.length ? items : manualItems;
  const diagnostic = saveIssue && [
    saveIssue.id, saveIssue.title, saveIssue.code, saveIssue.time,
    creditOptions.find(option => option.value === creditMode)?.label,
    sourceItems.length + ' abastecimento(s)', 'gmg_registrar_cobranca_v1',
  ].filter(Boolean).join(' · ');
  const platesInCharge = new Set(sourceItems.map((item) => item.placa.trim().toUpperCase()));
  if (manualPlate) platesInCharge.add(manualPlate.trim().toUpperCase());
  const availablePlateCredits = companyVehicles.filter((vehicle) =>
    platesInCharge.has(vehicle.placa.trim().toUpperCase()) && Number(vehicle.credito || 0) > 0
  );
  const availableLiterCredits = fuels.filter((fuel) => Number(company?.[`credito_litros_${fuel.toLowerCase()}` as keyof EmpresaRow] || 0) > 0);
  const suggestedCreditMode = suggestCreditMode(company, companyVehicles, sourceItems, manualPlate);
  useEffect(() => {
    if (!creditModeOverridden) setCreditMode(suggestedCreditMode);
  }, [creditModeOverridden, suggestedCreditMode]);
  const changePrice = (fuel: FuelType, value: string) => {
    const update = (previous: Record<FuelType, string>) => ({ ...previous, [fuel]: value });
    if (priceMode === 'vista') setVistaPriceInputs(update);
    else setPrazoPriceInputs(update);
    savePrice(selectedPosto, fuel, value, priceMode);
  };
  const totals = fuels.reduce((result, fuel) => {
    result[fuel] = sourceItems.filter((item) => item.tipo_combustivel === fuel).reduce((sum, item) => sum + item.litros, 0);
    return result;
  }, { S10: 0, S500: 0, ARLA: 0 } as Record<FuelType, number>);
  const prices = fuels.reduce((result, fuel) => {
    result[fuel] = numberFromInput(priceInputs[fuel]);
    return result;
  }, { S10: 0, S500: 0, ARLA: 0 } as FuelPrices);
  const invalidInput = fuels.some((fuel) => !Number.isFinite(prices[fuel]) || prices[fuel] < 0)
    || sourceItems.some((item) => !Number.isFinite(item.litros) || item.litros <= 0)
    || (sourceItems.length > 0 && fuels.some((fuel) => totals[fuel] > 0 && prices[fuel] <= 0));
  const calculation = useMemo(() => {
    if (!company || !sourceItems.length || invalidInput) return null;
    try { return calculateCobranca(sourceItems, prices, company, companyVehicles, creditMode); }
    catch { return null; }
  }, [company, sourceItems, prices, companyVehicles, creditMode, invalidInput]);

  const grouped = useMemo(() => {
    const groups = new Map<string, CalculatedFueling[]>();
    if (!calculation) return groups;
    for (const item of calculation.items) groups.set(item.placa, [...(groups.get(item.placa) || []), item]);
    return new Map([...groups].sort(([a], [b]) => a.localeCompare(b)));
  }, [calculation]);
  const reportGross = calculation?.items.reduce((sum, item) => sum + item.litros * prices[item.tipo_combustivel], 0) || 0;
  const reportTotalFor = (inputs: Record<FuelType, string>): number | null => {
    if (!sourceItems.length) return null;
    let total = 0;
    for (const item of sourceItems) {
      const price = numberFromInput(inputs[item.tipo_combustivel]);
      if (!Number.isFinite(price) || price <= 0) return null;
      total += item.litros * price;
    }
    return total;
  };
  const reportVista = reportTotalFor(vistaPriceInputs);
  const reportPrazo = reportTotalFor(prazoPriceInputs);
  const previousDebt = Math.max(0, Number(company?.debito || 0));
  const totalOutstanding = calculation ? Math.round((previousDebt + calculation.valorLiquido) * 100) / 100 : previousDebt;
  const outstandingForPrices = (inputs: Record<FuelType, string>): number | null => {
    if (!company || !sourceItems.length) return null;
    const modePrices = fuels.reduce((result, fuel) => {
      result[fuel] = numberFromInput(inputs[fuel]);
      return result;
    }, { S10: 0, S500: 0, ARLA: 0 } as FuelPrices);
    if (sourceItems.some((item) => !Number.isFinite(modePrices[item.tipo_combustivel]) || modePrices[item.tipo_combustivel] <= 0)) return null;
    try {
      const result = calculateCobranca(sourceItems, modePrices, company, companyVehicles, creditMode);
      return Math.round((previousDebt + result.valorLiquido) * 100) / 100;
    } catch { return null; }
  };
  const totalVista = outstandingForPrices(vistaPriceInputs);
  const totalPrazo = outstandingForPrices(prazoPriceInputs);

  const volumePrecisionInvalid = sourceItems.some((item) => Math.abs(item.litros * 100 - Math.round(item.litros * 100)) > 0.000001);
  const pricePrecisionInvalid = fuels.some((fuel) => prices[fuel] > 0 && Math.abs(prices[fuel] * 100 - Math.round(prices[fuel] * 100)) > 0.000001);
  const canSave = Boolean(saveEnabled && calculation && company && chargeDate && !volumePrecisionInvalid && !pricePrecisionInvalid && !saving);
  const save = async () => {
    if (!canSave || !calculation || !company) return;
    setSaving(true); setError(null); setSaveIssue(null); setCopyStatus('');
    try {
      const args = {
        p_empresa_id: company.id,
        p_posto: selectedPosto,
        p_data: chargeDate,
        p_modo: creditMode,
        p_precos: prices,
        p_itens: sourceItems,
      };
      const fingerprint = JSON.stringify(args);
      if (!saveAttempt.current || saveAttempt.current.fingerprint !== fingerprint) {
        saveAttempt.current = { fingerprint, key: crypto.randomUUID() };
      }
      const { data, error: saveError } = await supabase.rpc('gmg_registrar_cobranca_v1', {
        ...args, p_chave: saveAttempt.current.key,
      });
      if (saveError) throw saveError;
      if (typeof data !== 'string' || !data) throw new Error('O banco não confirmou o número da cobrança.');
      saveAttempt.current = null;
      setSaveConfirmOpen(false);
      setItems([]); setFile(null);
      setManualVolumes({ S10: '', S500: '', ARLA: '' });
      setCreditModeOverridden(false);
      setMessage(`Cobrança registrada com sucesso. Identificador: ${data}.`);
      try {
        const [companyRows, vehicleRows] = await Promise.all([
          fetchAllRowsReadOnly<EmpresaRow>('empresas', 'id,nome,cnpj,contato_whatsapp,posto,apelidos,credito,debito,credito_litros_s10,credito_litros_s500,credito_litros_arla'),
          fetchAllRowsReadOnly<VeiculoRow>('veiculos', 'id,placa,modelo,empresa_id,credito,debito,debito_litros_s10,debito_litros_s500,debito_litros_arla'),
        ]);
        setCompanies(companyRows); setVehicles(vehicleRows);
      } catch {
        setMessage(`Cobrança ${data} registrada. Atualize a tela para consultar os saldos novos.`);
      }
    } catch (cause) {
      setSaveIssue(describeChargeError(cause, { destinationId: company.id, companies, vehicles }));
    } finally { setSaving(false); }
  };

  if (loading) return <LoadingSkeleton kind="form" label="Carregando dados da nova cobrança" />;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="sticky top-0 z-40 rounded-b-2xl border-b border-slate-200 bg-[#F8FAFC] py-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-extrabold tracking-tight text-slate-900">Nova Cobrança</h1>
          <p className="text-sm text-slate-500 mt-1">Abastecimentos e créditos do posto {selectedPosto}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => { setItems([]); setFile(null); setMessage(null); setCreditModeOverridden(false); }} disabled={!items.length}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"><Trash2 className="w-4 h-4" /> Limpar importação</button>
          <button type="button" onClick={() => setReportOpen(true)} disabled={!calculation}
            className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-sm font-bold text-blue-700 hover:bg-blue-50 disabled:opacity-50 cursor-pointer"><Eye className="w-4 h-4" /> Ver Planilha ({sourceItems.length})</button>
          <button type="button" disabled={!canSave} onClick={() => { setSaveIssue(null); setSaveConfirmOpen(true); }}
            title={!saveEnabled ? 'Gravação disponível após validação do banco' : undefined}
            className="inline-flex items-center gap-2 rounded-xl bg-[#1D63FF] px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"><Save className="w-4 h-4" /> Salvar Cobrança</button>
        </div>
      </div>

      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {message && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{message}</div>}
      {!saveEnabled && <p className="text-xs text-amber-700">A prévia está disponível. O salvamento será habilitado após validar a gravação dos saldos no banco.</p>}
      {volumePrecisionInvalid && <div role="alert" className="text-xs text-amber-700">O banco atual registra litros com duas casas decimais. Revise linhas com mais precisão antes de salvar.</div>}
      {pricePrecisionInvalid && <div role="alert" className="text-xs text-amber-700">Informe preços com no máximo duas casas decimais.</div>}
      {loading && <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Carregando empresas...</div>}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-5 items-start">
        <div className="space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
            <div><h2 className="font-extrabold text-slate-900">Dados da cobrança</h2><p className="text-xs text-slate-500 mt-1">Selecione a empresa e como usar o crédito disponível.</p></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div ref={companySearchRef} className="relative z-30"><label htmlFor="nova-cobranca-empresa" className="block text-xs font-bold text-slate-700 mb-1.5">Empresa destino</label>
                <div className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-500/20">
                  <Search className="w-4 h-4 shrink-0 text-slate-400" />
                  <input id="nova-cobranca-empresa" type="text" role="combobox" aria-expanded={companySearchOpen}
                    aria-controls="nova-cobranca-empresas-listbox" aria-autocomplete="list"
                    aria-activedescendant={companySearchOpen && matchingCompanies[highlightedCompany] ? `nova-cobranca-empresa-${matchingCompanies[highlightedCompany].id}` : undefined}
                    value={companyQuery} onFocus={() => { setCompanySearchOpen(true); setHighlightedCompany(Math.max(0, matchingCompanies.findIndex((value) => value.id === companyId))); }}
                    onChange={(event) => {
                      setCompanyQuery(event.target.value); setCompanySearchOpen(true);
                      if (companyId) { setCompanyId(''); setItems([]); setFile(null); setManualPlate(''); setCreditModeOverridden(false); }
                    }}
                    onKeyDown={handleCompanySearchKeyDown} placeholder="Nome, apelido, CNPJ, WhatsApp ou placa · ↑ ↓ Enter"
                    className="w-full min-w-0 py-2.5 text-sm font-bold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:outline-none" />
                  {companyQuery && <button type="button" aria-label="Limpar empresa" onClick={() => selectCompany('')} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>}
                </div>
                {companySearchOpen && !loading && <div id="nova-cobranca-empresas-listbox" role="listbox" className="absolute left-0 right-0 mt-1.5 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl z-50">
                  <div className="px-2 py-1 text-[11px] font-semibold text-slate-400">{matchingCompanies.length} empresa(s) · ↑ ↓ para navegar · Enter para selecionar</div>
                  {matchingCompanies.length === 0 ? <p className="px-3 py-4 text-sm text-slate-500">Nenhuma empresa encontrada.</p> : matchingCompanies.map((option, index) => <button
                    key={option.id} id={`nova-cobranca-empresa-${option.id}`} type="button" role="option"
                    aria-selected={option.id === companyId} ref={(element) => { companySuggestionRefs.current[index] = element; }}
                    onMouseEnter={() => setHighlightedCompany(index)} onClick={() => selectCompany(option.id)}
                    className={`w-full rounded-lg px-3 py-2.5 text-left text-sm cursor-pointer ${index === highlightedCompany ? 'bg-blue-50 text-blue-950' : 'text-slate-700 hover:bg-slate-50'}`}>
                    <span className="flex items-center justify-between gap-2 font-bold"><span className="truncate">{option.nome}</span>{option.id === companyId && <Check className="w-4 h-4 text-blue-600 shrink-0" />}</span>
                    {(Number(option.debito || 0) > 0 || Number(option.credito || 0) > 0) && <span className="mt-1 flex flex-wrap gap-2 text-[11px] font-semibold">
                      {Number(option.debito || 0) > 0 && <span className="text-red-700">Débito {money(Number(option.debito))}</span>}
                      {Number(option.credito || 0) > 0 && <span className="text-emerald-700">Crédito {money(Number(option.credito))}</span>}
                    </span>}
                  </button>)}
                </div>}
              </div>
              <div><label className="block text-xs font-bold text-slate-700 mb-1.5">Data da cobrança</label><SingleDatePicker value={chargeDate} onChange={setChargeDate} /></div>
            </div>
            {!items.length && <div className="max-w-xs"><label className="block text-xs font-bold text-slate-700 mb-1.5">Veículo / placa (lançamento manual)</label><CustomSelect value={manualPlate} onChange={setManualPlate} options={plateOptions} /></div>}
            {company && <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="text-xs font-extrabold text-slate-900">Saldos da empresa e das placas da cobrança</div>
              <div className="flex flex-wrap gap-2 text-xs">
                {Number(company.debito || 0) > 0 && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700"><span className="block">Débito atual</span><strong className="tabular-nums">{money(Number(company.debito))}</strong></div>}
                {Number(company.credito || 0) > 0 && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-700"><span className="block">Crédito em reais</span><strong className="tabular-nums">{money(Number(company.credito))}</strong></div>}
                {availableLiterCredits.map((fuel) => <div key={fuel} className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-700"><span className="block">Crédito {fuel}</span><strong className="tabular-nums">{quantity(Number(company[`credito_litros_${fuel.toLowerCase()}` as keyof EmpresaRow]))} L</strong></div>)}
                {availablePlateCredits.map((vehicle) => <div key={vehicle.id} className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-700"><span className="block">Crédito placa {vehicle.placa}</span><strong className="tabular-nums">{money(Number(vehicle.credito))}</strong></div>)}
                {Number(company.debito || 0) <= 0 && Number(company.credito || 0) <= 0 && availableLiterCredits.length === 0 && availablePlateCredits.length === 0 && <p className="text-slate-500">Nenhum débito ou crédito disponível para esta cobrança.</p>}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-[220px_1fr] gap-3 items-center">
                <CustomSelect value={creditMode} onChange={(mode) => { setCreditMode(mode); setCreditModeOverridden(true); }} options={creditOptions} />
                <p className="text-xs text-slate-600">Em “Todos”, primeiro são usados os litros, depois o crédito de cada placa e por último o crédito em reais.</p>
              </div>
              {(creditMode === 'placa' || creditMode === 'todos') && <p className="text-xs text-slate-600">Crédito de placa só é usado nas linhas da própria placa vinculada. Placas sem cadastro ficam sem esse abatimento.</p>}
            </div>}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
            <div><h2 className="font-extrabold text-slate-900">Consumo e preços</h2><p className="text-xs text-slate-500 mt-1">Importe a planilha Ipiranga ou informe os litros manualmente. O último preço válido de cada produto fica salvo neste navegador para o posto selecionado.</p></div>
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1" role="group" aria-label="Tipo de preço">
              {(['vista', 'prazo'] as const).map((mode) => <button key={mode} type="button" onClick={() => setPriceMode(mode)} aria-pressed={priceMode === mode}
                className={`rounded-lg px-4 py-2 text-sm font-bold cursor-pointer ${priceMode === mode ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                {mode === 'vista' ? 'À vista' : 'A prazo'}
              </button>)}
            </div>
            <CustomFileInput value={file} onChange={(selected) => { void handleFile(selected); }} accept=".txt,.csv,.xls,.xlsx" placeholder="Arraste ou selecione um arquivo TXT ou Excel (até 5 MB)" />
            {items.length > 0 && <p className="text-xs text-blue-700 font-semibold"><FileSpreadsheet className="inline w-4 h-4 mr-1" />{items.length} linha(s) importada(s). Os litros abaixo são a soma das linhas.</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {fuels.map((fuel) => <React.Fragment key={fuel}>
                <div><label className="block text-xs font-bold text-slate-700 mb-1.5">{fuelLabels[fuel]} (L)</label>
                  <input inputMode="decimal" value={items.length ? quantity(totals[fuel]) : manualVolumes[fuel]} readOnly={items.length > 0}
                    onChange={(event) => setManualVolumes((prev) => ({ ...prev, [fuel]: event.target.value }))} placeholder="0,00"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 read-only:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500" /></div>
                <div><label className="block text-xs font-bold text-slate-700 mb-1.5">Preço por litro {fuel} (R$)</label>
                  <input inputMode="decimal" value={priceInputs[fuel]} onChange={(event) => changePrice(fuel, event.target.value)} placeholder="0,00"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500" /></div>
              </React.Fragment>)}
            </div>
          </section>
        </div>

        <aside className="rounded-2xl border border-blue-200 bg-white overflow-hidden shadow-sm xl:sticky xl:top-28">
          <div className="bg-[#1D63FF] text-white p-5"><div className="flex items-center gap-2 font-extrabold"><Calculator className="w-5 h-5" /> Resumo do cálculo</div><p className="text-xs text-blue-100 mt-2">{dateBR(chargeDate)} · {company?.nome || 'Selecione a empresa'}</p></div>
          <div className="p-5 space-y-4 text-sm">
            {!calculation ? <p className="text-slate-500">Selecione a empresa, informe os litros e os preços para ver a conta.</p> : <>
              {fuels.filter((fuel) => calculation.totalLitros[fuel] > 0).map((fuel) => <div key={fuel} className="border-b border-slate-100 pb-3">
                <div className="flex justify-between font-bold text-slate-900"><span>{fuelLabels[fuel]}</span><span>{quantity(calculation.totalLitros[fuel])} L</span></div>
                <div className="text-xs mt-1 space-x-1">
                  {calculation.litrosCreditoUsados[fuel] > 0 && <span className="font-semibold text-emerald-700">{quantity(calculation.litrosCreditoUsados[fuel])} L abatidos</span>}
                  {calculation.litrosCreditoUsados[fuel] > 0 && calculation.litrosFaturados[fuel] > 0 && <span className="text-slate-400">·</span>}
                  {calculation.litrosFaturados[fuel] > 0 && <span className="text-slate-600">{quantity(calculation.litrosFaturados[fuel])} L após crédito em litros</span>}
                </div>
                {calculation.creditoLitrosRestante[fuel] > 0 && <div className="text-xs font-semibold text-emerald-700 mt-1">Crédito restante: {quantity(calculation.creditoLitrosRestante[fuel])} L</div>}
              </div>)}
              <div className="space-y-2 text-xs text-slate-600">
                <div className="flex justify-between"><span>Valor dos litros</span><strong>{money(calculation.valorBruto)}</strong></div>
                {calculation.valorCreditoLitros > 0 && <div className="flex justify-between font-semibold text-emerald-700"><span>Abatido em litros</span><strong>- {money(calculation.valorCreditoLitros)}</strong></div>}
                {calculation.valorCreditoPlaca > 0 && <div className="flex justify-between font-semibold text-emerald-700"><span>Abatido por placa</span><strong>- {money(calculation.valorCreditoPlaca)}</strong></div>}
                {calculation.valorCreditoReais > 0 && <div className="flex justify-between font-semibold text-emerald-700"><span>Abatido em reais</span><strong>- {money(calculation.valorCreditoReais)}</strong></div>}
                {calculation.creditoReaisRestante > 0 && <div className="flex justify-between border-t border-slate-200 pt-2 font-semibold text-emerald-700"><span>Crédito em reais restante</span><strong>{money(calculation.creditoReaisRestante)}</strong></div>}
                {Object.entries(calculation.creditoPlacaUsado).filter(([, used]) => used > 0).map(([plate, used]) => <div className="flex justify-between gap-2 font-semibold text-emerald-700" key={plate}><span>Placa {plate}: {money(used)} abatidos</span>{calculation.creditoPlacaRestante[plate] > 0 && <strong>{money(calculation.creditoPlacaRestante[plate])} restam</strong>}</div>)}
              </div>
              {previousDebt > 0 && <div className="flex justify-between border-t border-slate-200 pt-3 text-xs font-semibold text-red-700"><span>Débito anterior</span><strong>{money(previousDebt)}</strong></div>}
              <div className="flex justify-between text-xs font-semibold text-slate-700"><span>Esta cobrança após créditos</span><strong>{money(calculation.valorLiquido)}</strong></div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label="Totais por condição de pagamento">
                {([['vista', 'Total à vista', totalVista], ['prazo', 'Total a prazo', totalPrazo]] as const).map(([mode, label, total]) => <div key={mode} className={`rounded-xl border p-3 ${priceMode === mode ? 'border-blue-300 bg-blue-50' : 'border-slate-200 bg-slate-50'}`}><div className="text-xs font-bold text-slate-600">{label}</div><div className={`mt-1 text-xl font-extrabold tabular-nums ${total !== null && total > 0 ? 'text-red-700' : 'text-emerald-700'}`}>{total === null ? <span className="text-xs font-semibold text-slate-500">Informe os preços {mode === 'vista' ? 'à vista' : 'a prazo'}</span> : money(total)}</div></div>)}
              </div>
              <p className="text-[11px] text-slate-500">Ambos incluem o débito anterior e descontam os créditos selecionados.</p>
            </>}
          </div>
        </aside>
      </div>

      {saveConfirmOpen && calculation && company && <div className="fixed inset-0 z-[75] bg-slate-950/65 flex items-center justify-center p-4">
        <div role="dialog" aria-modal="true" aria-label="Confirmar cobrança" className="w-full max-w-md max-h-full overflow-y-auto bg-white rounded-2xl shadow-2xl">
          <div className="bg-[#0B1120] text-white px-5 py-4 font-extrabold">Confirmar cobrança</div>
          <div className="p-5 text-sm text-slate-700 space-y-2">
            <p><strong>{company.nome}</strong> · {dateBR(chargeDate)} · {calculation.items.length} abastecimento(s)</p>
            <p>Valor dos litros: <strong>{money(calculation.valorBruto)}</strong></p>
            <p>Créditos abatidos: <strong>{money(calculation.valorCreditoLitros + calculation.valorCreditoPlaca + calculation.valorCreditoReais)}</strong></p>
            {previousDebt > 0 && <p>Débito anterior da empresa: <strong>{money(previousDebt)}</strong></p>}
            <p>Esta cobrança após créditos: <strong>{money(calculation.valorLiquido)}</strong></p>
            <p className="text-lg font-extrabold text-red-800">Total em aberto: {money(totalOutstanding)}</p>
            {saveIssue && diagnostic && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-900 space-y-2">
              <p className="font-bold">{saveIssue.title}</p>
              <p>{saveIssue.action}</p>
              <p className="text-xs font-mono select-text break-words">{saveIssue.id} {saveIssue.code && '· ' + saveIssue.code}</p>
              <button type="button" className="text-xs font-bold underline cursor-pointer" onClick={async () => {
                try { await navigator.clipboard.writeText(diagnostic); setCopyStatus('Diagnóstico copiado.'); }
                catch { setCopyStatus(diagnostic); }
              }}>Copiar diagnóstico</button>
              {copyStatus && <p className="text-xs break-words select-all">{copyStatus}</p>}
            </div>}
          </div>
          <div className="bg-slate-50 border-t border-slate-200 p-4 flex justify-end gap-2">
            <button type="button" onClick={() => setSaveConfirmOpen(false)} disabled={saving} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 cursor-pointer">{saveIssue ? 'Voltar e revisar' : 'Cancelar'}</button>
            <button type="button" onClick={() => { void save(); }} disabled={saving} className="rounded-xl bg-[#1D63FF] px-4 py-2 text-xs font-bold text-white disabled:opacity-50 cursor-pointer">{saving ? 'Salvando...' : 'Confirmar e salvar'}</button>
          </div>
        </div>
      </div>}

      {reportOpen && calculation && <div className="fixed inset-0 z-[70] bg-slate-950/65 flex items-center justify-center p-3 sm:p-6">
        <div id="gmg-nova-cobranca-planilha" className="gmg-printable-report bg-white rounded-2xl border border-slate-200 max-w-6xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
          <div className="gmg-no-print p-4 border-b border-slate-200 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => printFullReportElement('gmg-nova-cobranca-planilha', 'Planilha de Cobrança GMG')} className="rounded-lg bg-[#1D63FF] text-white px-3 py-2 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"><Printer className="w-4 h-4" /> Imprimir / PDF</button>
            <button type="button" onClick={() => setReportOpen(false)} className="rounded-lg bg-slate-100 text-slate-700 px-3 py-2 text-xs font-bold cursor-pointer">Fechar</button>
          </div>
          <div className="gmg-printable-scroll-body overflow-y-auto p-5 sm:p-8">
            <div className="border-b-2 border-[#13345B] pb-3 mb-5"><h2 className="text-2xl font-black text-[#13345B]">GMG CONTROLE · PLANILHA DE COBRANÇA</h2><p className="text-xs text-slate-600 mt-1">CLIENTE: <strong>{company?.nome}</strong> | DATA: <strong>{dateBR(chargeDate)}</strong> | ABASTECIMENTOS: <strong>{calculation.items.length}</strong></p></div>
            <div className="overflow-x-auto rounded-xl border border-slate-200"><table className="min-w-[830px] w-full text-xs text-left"><thead className="bg-[#13345B] text-white"><tr>{['Data/Hora', 'Empresa', 'Placa', 'Combustível', 'Volume (L)', 'Frentista', 'Preço Unit.', 'Valor Total'].map((label) => <th key={label} className="px-2 py-3">{label}</th>)}</tr></thead><tbody>
              {[...grouped].map(([plate, group]) => <React.Fragment key={plate}>
                <tr className="bg-blue-50 text-blue-900 font-bold"><td colSpan={8} className="px-2 py-2">PLACA: {plate} · {group.length} abastecimento(s)</td></tr>
                {group.map((item, index) => <tr key={`${plate}-${index}`} className="border-b border-slate-100 text-slate-700"><td className="px-2 py-2 whitespace-nowrap">{item.data_hora}</td><td className="px-2 py-2">{item.empresa}</td><td className="px-2 py-2 font-bold">{item.placa}</td><td className="px-2 py-2">{item.tipo_combustivel}</td><td className="px-2 py-2 text-right">{quantity(item.litros)}</td><td className="px-2 py-2">{item.frentista}</td><td className="px-2 py-2 text-right">{money(prices[item.tipo_combustivel])}</td><td className="px-2 py-2 text-right font-bold">{money3(item.litros * prices[item.tipo_combustivel])}</td></tr>)}
                <tr className="bg-slate-50 font-bold text-slate-800"><td colSpan={4} className="px-2 py-2 text-right">SUBTOTAL PLACA {plate}</td><td className="px-2 py-2 text-right">{quantity(group.reduce((sum, item) => sum + item.litros, 0))} L</td><td colSpan={2}></td><td className="px-2 py-2 text-right">{money3(group.reduce((sum, item) => sum + item.litros * prices[item.tipo_combustivel], 0))}</td></tr>
              </React.Fragment>)}
              <tr className="bg-slate-100 font-extrabold text-slate-900"><td colSpan={4} className="px-2 py-3">TOTAL DE CONSUMO GERAL</td><td className="px-2 py-3 text-right">{quantity(Object.values(calculation.totalLitros).reduce((sum, value) => sum + value, 0))} L</td><td colSpan={2}></td><td className="px-2 py-3 text-right">{money3(reportGross)}</td></tr>
            </tbody></table></div>
            <div className="mt-5 ml-auto max-w-md rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm"><h3 className="font-extrabold text-[#13345B]">Resumo da planilha</h3><p className="mt-2 flex justify-between"><span>Abastecimentos</span><strong>{calculation.items.length}</strong></p><p className="mt-1 flex justify-between"><span>Volume total</span><strong>{quantity(Object.values(calculation.totalLitros).reduce((sum, value) => sum + value, 0))} L</strong></p><div className="mt-2 border-t border-slate-200 pt-2 space-y-1"><p className="flex justify-between gap-3 font-extrabold"><span>Valor total à vista</span><strong>{reportVista === null ? 'Informe os preços à vista' : money3(reportVista)}</strong></p><p className="flex justify-between gap-3 font-extrabold"><span>Valor total a prazo</span><strong>{reportPrazo === null ? 'Informe os preços a prazo' : money3(reportPrazo)}</strong></p></div><p className="mt-2 text-xs text-slate-500">A tabela usa os preços {priceMode === 'vista' ? 'à vista' : 'a prazo'} selecionados acima.</p></div>
          </div>
        </div>
      </div>}
    </div>
  );
};
