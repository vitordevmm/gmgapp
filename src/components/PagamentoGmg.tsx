import React, { useEffect, useMemo, useRef, useState } from 'react';
import LoadingSkeleton from './LoadingSkeleton';
import {
  Search,
  Building2,
  FileSpreadsheet,
  FilePlus2,
  DollarSign,
  Printer,
  Download,
  Pencil,
  Trash2,
  Paperclip,
  ExternalLink,
  CheckCircle2,
  Clock,
  AlertTriangle,
  RefreshCw,
  ArrowUpDown,
  CornerDownLeft,
  X,
  ChevronLeft,
  ChevronRight,
  Save,
  Loader2,
  FileText,
  Calculator,
} from 'lucide-react';
import { fetchAllRowsReadOnly, supabase } from '../lib/supabase';
import { formatBRL } from './EmpresaGerenciarView';
import {
  SingleDatePicker,
  RangeDatePicker,
  formatISODateBR,
  toISODateString,
} from './CustomCalendar';
import { CustomCheckbox, CustomFileInput } from './CustomUI';
import {
  ConfirmActionModal,
  TimedUndoToast,
  type PendingConfirmation,
  type UndoNotification,
} from './SafetyConfirmAndUndo';
import { printFullReportElement } from '../lib/printReport';
import type {
  EmpresaRow,
  NotaGmgRow,
  PagamentoGmgRow,
  PostoName,
} from '../types/database';

interface PagamentoGmgProps {
  selectedPosto: PostoName;
}

interface ExtraRecordMeta {
  observacao?: string;
  anexoUrl?: string;
  anexoNome?: string;
  dataNotaISO?: string;
}

const ITEMS_PER_PAGE = 10;
const LOCAL_META_STORAGE_KEY = 'gmg_pagamento_gmg_meta_v1';

function loadExtraMetaMap(): Record<string, ExtraRecordMeta> {
  try {
    const raw = localStorage.getItem(LOCAL_META_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

function saveExtraMetaMap(map: Record<string, ExtraRecordMeta>): void {
  try {
    localStorage.setItem(LOCAL_META_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeText(str: string | null | undefined): string {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function extractNotaISODate(
  nota: NotaGmgRow,
  metaMap: Record<string, ExtraRecordMeta>
): string {
  const customDate = metaMap[nota.id]?.dataNotaISO;
  if (customDate && /^\d{4}-\d{2}-\d{2}$/.test(customDate)) {
    return customDate;
  }
  if (nota.created_at && nota.created_at.length >= 10) {
    return nota.created_at.slice(0, 10);
  }
  return toISODateString(new Date());
}

async function uploadAttachmentFile(
  file: File,
  folder: 'notas-gmg' | 'pagamentos-gmg'
): Promise<{ url: string; name: string }> {
  const safeExt = (file.name.split('.').pop() || 'bin').replace(/[^a-zA-Z0-9]/g, '');
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${safeExt}`;

  const { error: upErr } = await supabase.storage
    .from('comprovantes')
    .upload(path, file, { upsert: false });

  if (!upErr) {
    const { data: pub } = supabase.storage.from('comprovantes').getPublicUrl(path);
    if (pub?.publicUrl) {
      return { url: pub.publicUrl, name: file.name };
    }
  }

  // Fallback para DataURL caso o bucket não aceite o arquivo diretamente
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo anexado.'));
    reader.readAsDataURL(file);
  });

  return { url: dataUrl, name: file.name };
}

export const PagamentoGmg: React.FC<PagamentoGmgProps> = ({ selectedPosto }) => {
  const [empresas, setEmpresas] = useState<EmpresaRow[]>([]);
  const [notas, setNotas] = useState<NotaGmgRow[]>([]);
  const [pagamentosGmg, setPagamentosGmg] = useState<PagamentoGmgRow[]>([]);
  const [extraMeta, setExtraMeta] = useState<Record<string, ExtraRecordMeta>>(() =>
    loadExtraMetaMap()
  );

  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Empresa selecionada e Barra de Pesquisa com Autocomplete (Setas ↑↓ e Enter)
  const [selectedEmpresaId, setSelectedEmpresaId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [autocompleteOpen, setAutocompleteOpen] = useState<boolean>(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(0);

  // Filtros do Histórico (Busca por nº da nota + Período no Calendário Customizado)
  const [notaSearchFilter, setNotaSearchFilter] = useState<string>('');
  const [rangeStart, setRangeStart] = useState<string | null>(null);
  const [rangeEnd, setRangeEnd] = useState<string | null>(null);

  // Paginação (10 por página)
  const [notasPage, setNotasPage] = useState<number>(1);
  const [pagamentosPage, setPagamentosPage] = useState<number>(1);

  // Pop-up 1: Lançar Nota
  const [lancarNotaOpen, setLancarNotaOpen] = useState<boolean>(false);
  const [notaData, setNotaData] = useState<string>(() => toISODateString(new Date()));
  const [notaNumero, setNotaNumero] = useState<string>('');
  const [notaValor, setNotaValor] = useState<string>('');
  const [notaObs, setNotaObs] = useState<string>('');
  const [notaFile, setNotaFile] = useState<File | null>(null);
  const [submittingNota, setSubmittingNota] = useState<boolean>(false);
  const [notaError, setNotaError] = useState<string | null>(null);

  // Pop-up 2: Registrar Pagamento da GMG
  const [registrarPagOpen, setRegistrarPagOpen] = useState<boolean>(false);
  const [pagData, setPagData] = useState<string>(() => toISODateString(new Date()));
  const [pagValor, setPagValor] = useState<string>('');
  const [pagObs, setPagObs] = useState<string>('');
  const [pagFile, setPagFile] = useState<File | null>(null);
  const [selectedPendingNotaIds, setSelectedPendingNotaIds] = useState<string[]>([]);
  const [submittingPag, setSubmittingPag] = useState<boolean>(false);
  const [pagError, setPagError] = useState<string | null>(null);

  // Pop-up 3: Editar Nota Existente
  const [editingNota, setEditingNota] = useState<NotaGmgRow | null>(null);
  const [editNotaData, setEditNotaData] = useState<string>('');
  const [editNotaNumero, setEditNotaNumero] = useState<string>('');
  const [editNotaValorPagar, setEditNotaValorPagar] = useState<string>('');
  const [editNotaValorPago, setEditNotaValorPago] = useState<string>('');
  const [editNotaObs, setEditNotaObs] = useState<string>('');
  const [editNotaFile, setEditNotaFile] = useState<File | null>(null);
  const [editNotaError, setEditNotaError] = useState<string | null>(null);

  // Pop-up 4: Editar Pagamento Existente
  const [editingPag, setEditingPag] = useState<PagamentoGmgRow | null>(null);
  const [editPagData, setEditPagData] = useState<string>('');
  const [editPagValor, setEditPagValor] = useState<string>('');
  const [editPagObs, setEditPagObs] = useState<string>('');
  const [editPagFile, setEditPagFile] = useState<File | null>(null);
  const [editPagError, setEditPagError] = useState<string | null>(null);

  // Pop-up 5: Relatório / Excel
  const [reportModalOpen, setReportModalOpen] = useState<boolean>(false);

  // Sistema Global de Confirmação + Notificação Temporizada 5s com Reverter e X
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const [confirmExecuting, setConfirmExecuting] = useState<boolean>(false);
  const [undoToast, setUndoToast] = useState<UndoNotification | null>(null);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const suggestionRefs = useRef<(HTMLDivElement | null)[]>([]);

  const updateRecordMeta = (id: string, patch: ExtraRecordMeta) => {
    setExtraMeta((prev) => {
      const next = {
        ...prev,
        [id]: { ...(prev[id] || {}), ...patch },
      };
      saveExtraMetaMap(next);
      return next;
    });
  };

  const triggerUndoNotification = (message: string, onUndo?: () => Promise<void>) => {
    setUndoToast({
      id: Date.now(),
      message,
      onUndo,
    });
  };

  const handleExecutePendingConfirmation = async () => {
    if (!pendingConfirmation || confirmExecuting) return;
    setConfirmExecuting(true);
    try {
      await pendingConfirmation.onConfirm();
      setPendingConfirmation(null);
    } catch (err: any) {
      setError(err?.message || 'Erro ao executar a ação confirmada.');
      setPendingConfirmation(null);
    } finally {
      setConfirmExecuting(false);
    }
  };

  const loadPagamentoGmgData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [empData, notasData, pagGmgData] = await Promise.all([
        fetchAllRowsReadOnly<EmpresaRow>(
          'empresas',
          'id,nome,contato_whatsapp,cnpj,credito,debito,credito_litros_s10,credito_litros_s500,credito_litros_arla,data_ultima_cobranca,posto,apelidos',
          (q) => q.order('nome', { ascending: true })
        ),
        fetchAllRowsReadOnly<NotaGmgRow>(
          'notas_gmg',
          'id,empresa_id,codigo_fiscal,quantidade,tipo_combustivel,valor_pagar,valor_pago,status,created_at',
          (q) => q.order('created_at', { ascending: false })
        ),
        fetchAllRowsReadOnly<PagamentoGmgRow>(
          'pagamentos_gmg',
          'id,empresa_id,valor,data_pagamento,created_at',
          (q) => q.order('data_pagamento', { ascending: false })
        ),
      ]);

      setEmpresas(empData);
      setNotas(notasData);
      setPagamentosGmg(pagGmgData);

      // Seleciona automaticamente a primeira empresa que já possui movimentação em notas_gmg (ex: WOLLACY)
      setSelectedEmpresaId((prevId) => {
        if (prevId && empData.some((e) => e.id === prevId)) return prevId;
        const withNotas = empData.find((e) =>
          notasData.some((n) => n.empresa_id === e.id)
        );
        if (withNotas) {
          setSearchQuery(withNotas.nome);
          return withNotas.id;
        }
        return empData[0]?.id || null;
      });
    } catch (err: any) {
      setError(err?.message || 'Não foi possível carregar os dados de Pagamento GMG.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPagamentoGmgData();
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setAutocompleteOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  /* ==========================================================================
     MAPA DE SALDOS POR EMPRESA (QUANTO ELE DEVE À GMG vs QUANTO A GMG DEVE A ELE)
     ========================================================================== */
  const saldosPorEmpresaMap = useMemo(() => {
    const map = new Map<
      string,
      {
        quantoEleDeveAGmg: number;
        quantoAGmgDeveAEle: number;
        totalNotasPagas: number;
        totalNotasLancadas: number;
        saldoLiquido: number; // positivo = A favor dele; negativo = A favor da GMG
        qtdNotas: number;
        qtdPagamentos: number;
      }
    >();

    for (const emp of empresas) {
      map.set(emp.id, {
        quantoEleDeveAGmg: Number(Number(emp.debito || 0).toFixed(2)),
        quantoAGmgDeveAEle: 0,
        totalNotasPagas: 0,
        totalNotasLancadas: 0,
        saldoLiquido: -Number(Number(emp.debito || 0).toFixed(2)),
        qtdNotas: 0,
        qtdPagamentos: 0,
      });
    }

    for (const n of notas) {
      const entry = map.get(n.empresa_id);
      if (!entry) continue;
      const vPagar = Number(n.valor_pagar || 0);
      const vPago = Number(n.valor_pago || 0);
      const pendente = Math.max(0, Number((vPagar - vPago).toFixed(2)));

      entry.totalNotasLancadas = Number((entry.totalNotasLancadas + vPagar).toFixed(2));
      entry.totalNotasPagas = Number((entry.totalNotasPagas + vPago).toFixed(2));
      entry.quantoAGmgDeveAEle = Number(
        (entry.quantoAGmgDeveAEle + pendente).toFixed(2)
      );
      entry.qtdNotas += 1;
    }

    for (const p of pagamentosGmg) {
      const entry = map.get(p.empresa_id);
      if (!entry) continue;
      entry.qtdPagamentos += 1;
    }

    for (const entry of map.values()) {
      entry.saldoLiquido = Number(
        (entry.quantoAGmgDeveAEle - entry.quantoEleDeveAGmg).toFixed(2)
      );
    }

    return map;
  }, [empresas, notas, pagamentosGmg]);

  // Empresas com movimentação em Pagamento GMG primeiro, seguidas das demais em ordem alfabética
  const empresasOrdenadas = useMemo(() => {
    const postoFiltered = empresas.filter((emp) => {
      const hasGmgData =
        (saldosPorEmpresaMap.get(emp.id)?.qtdNotas || 0) > 0 ||
        (saldosPorEmpresaMap.get(emp.id)?.qtdPagamentos || 0) > 0;
      if (hasGmgData) return true;
      const empPosto = (emp.posto || 'Tupaciguara').trim();
      return empPosto.toLowerCase() === selectedPosto.toLowerCase();
    });

    return [...postoFiltered].sort((a, b) => {
      const sa = saldosPorEmpresaMap.get(a.id);
      const sb = saldosPorEmpresaMap.get(b.id);
      const aHas = (sa?.qtdNotas || 0) + (sa?.qtdPagamentos || 0) > 0 ? 1 : 0;
      const bHas = (sb?.qtdNotas || 0) + (sb?.qtdPagamentos || 0) > 0 ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      return a.nome.localeCompare(b.nome, 'pt-BR');
    });
  }, [empresas, saldosPorEmpresaMap, selectedPosto]);

  const matchingEmpresas = useMemo(() => {
    const q = normalizeText(searchQuery);
    if (!q) return empresasOrdenadas;

    // Se o texto na busca é exatamente o nome da empresa selecionada e o usuário apenas clicou no campo, mostra todas com a selecionada no topo
    const selectedEmp = empresas.find((e) => e.id === selectedEmpresaId);
    if (selectedEmp && normalizeText(selectedEmp.nome) === q) {
      return empresasOrdenadas;
    }

    return empresasOrdenadas.filter((emp) => {
      return (
        normalizeText(emp.nome).includes(q) ||
        normalizeText(emp.apelidos).includes(q) ||
        normalizeText(emp.cnpj).includes(q) ||
        normalizeText(emp.contato_whatsapp).includes(q)
      );
    });
  }, [empresasOrdenadas, searchQuery, empresas, selectedEmpresaId]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [searchQuery]);

  useEffect(() => {
    if (!autocompleteOpen) return;
    const el = suggestionRefs.current[highlightedIndex];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex, autocompleteOpen]);

  const selectedEmpresa = useMemo(() => {
    if (!selectedEmpresaId) return null;
    return empresas.find((e) => e.id === selectedEmpresaId) || null;
  }, [empresas, selectedEmpresaId]);

  const selectedSaldo = useMemo(() => {
    if (!selectedEmpresa) {
      return {
        quantoEleDeveAGmg: 0,
        quantoAGmgDeveAEle: 0,
        totalNotasPagas: 0,
        totalNotasLancadas: 0,
        saldoLiquido: 0,
        qtdNotas: 0,
        qtdPagamentos: 0,
      };
    }
    return (
      saldosPorEmpresaMap.get(selectedEmpresa.id) || {
        quantoEleDeveAGmg: Number(selectedEmpresa.debito || 0),
        quantoAGmgDeveAEle: 0,
        totalNotasPagas: 0,
        totalNotasLancadas: 0,
        saldoLiquido: -Number(selectedEmpresa.debito || 0),
        qtdNotas: 0,
        qtdPagamentos: 0,
      }
    );
  }, [selectedEmpresa, saldosPorEmpresaMap]);

  const handleSelectEmpresa = (emp: EmpresaRow) => {
    setSelectedEmpresaId(emp.id);
    setSearchQuery(emp.nome);
    setAutocompleteOpen(false);
    setNotasPage(1);
    setPagamentosPage(1);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!autocompleteOpen) {
        setAutocompleteOpen(true);
        setHighlightedIndex(0);
        return;
      }
      if (matchingEmpresas.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % matchingEmpresas.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!autocompleteOpen) {
        setAutocompleteOpen(true);
        setHighlightedIndex(Math.max(0, matchingEmpresas.length - 1));
        return;
      }
      if (matchingEmpresas.length > 0) {
        setHighlightedIndex((prev) =>
          prev - 1 < 0 ? matchingEmpresas.length - 1 : prev - 1
        );
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (autocompleteOpen && matchingEmpresas[highlightedIndex]) {
        handleSelectEmpresa(matchingEmpresas[highlightedIndex]);
      } else if (matchingEmpresas.length > 0) {
        handleSelectEmpresa(matchingEmpresas[0]);
      }
    } else if (e.key === 'Escape') {
      setAutocompleteOpen(false);
    }
  };

  /* ==========================================================================
     LISTAS DE NOTAS E PAGAMENTOS DA EMPRESA SELECIONADA (COM FILTROS E PAGINAÇÃO)
     ========================================================================== */
  const notasDaEmpresa = useMemo(() => {
    if (!selectedEmpresaId) return [];
    return notas
      .filter((n) => n.empresa_id === selectedEmpresaId)
      .sort((a, b) => {
        const da = extractNotaISODate(a, extraMeta);
        const db = extractNotaISODate(b, extraMeta);
        if (da !== db) return db.localeCompare(da);
        return (b.created_at || '').localeCompare(a.created_at || '');
      });
  }, [notas, selectedEmpresaId, extraMeta]);

  const notasPendentesDaEmpresa = useMemo(() => {
    return notasDaEmpresa
      .filter((n) => {
        const rest = Number(n.valor_pagar || 0) - Number(n.valor_pago || 0);
        return rest > 0.009;
      })
      // Ordem cronológica (mais antiga primeiro) para abatimento FIFO
      .sort((a, b) => {
        const da = extractNotaISODate(a, extraMeta);
        const db = extractNotaISODate(b, extraMeta);
        if (da !== db) return da.localeCompare(db);
        return (a.created_at || '').localeCompare(b.created_at || '');
      });
  }, [notasDaEmpresa, extraMeta]);

  const filteredNotas = useMemo(() => {
    const q = notaSearchFilter.trim().toLowerCase();
    return notasDaEmpresa.filter((n) => {
      const isoDate = extractNotaISODate(n, extraMeta);
      const obs = extraMeta[n.id]?.observacao || '';
      const matchesText =
        !q ||
        (n.codigo_fiscal || '').toLowerCase().includes(q) ||
        obs.toLowerCase().includes(q);
      const matchesDate =
        !rangeStart ||
        (rangeStart && !rangeEnd && isoDate === rangeStart) ||
        (rangeStart && rangeEnd && isoDate >= rangeStart && isoDate <= rangeEnd);
      return matchesText && matchesDate;
    });
  }, [notasDaEmpresa, notaSearchFilter, rangeStart, rangeEnd, extraMeta]);

  const filteredPagamentosGmg = useMemo(() => {
    if (!selectedEmpresaId) return [];
    const q = notaSearchFilter.trim().toLowerCase();
    return pagamentosGmg
      .filter((p) => p.empresa_id === selectedEmpresaId)
      .filter((p) => {
        const isoDate = (p.data_pagamento || '').slice(0, 10);
        const obs = extraMeta[p.id]?.observacao || '';
        const matchesText =
          !q || obs.toLowerCase().includes(q) || String(p.valor).includes(q);
        const matchesDate =
          !rangeStart ||
          (rangeStart && !rangeEnd && isoDate === rangeStart) ||
          (rangeStart && rangeEnd && isoDate >= rangeStart && isoDate <= rangeEnd);
        return matchesText && matchesDate;
      })
      .sort((a, b) => (b.data_pagamento || '').localeCompare(a.data_pagamento || ''));
  }, [pagamentosGmg, selectedEmpresaId, notaSearchFilter, rangeStart, rangeEnd, extraMeta]);

  useEffect(() => {
    setNotasPage(1);
    setPagamentosPage(1);
  }, [notaSearchFilter, rangeStart, rangeEnd, selectedEmpresaId]);

  const totalNotasPages = Math.max(1, Math.ceil(filteredNotas.length / ITEMS_PER_PAGE));
  const paginatedNotas = useMemo(() => {
    const start = (notasPage - 1) * ITEMS_PER_PAGE;
    return filteredNotas.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredNotas, notasPage]);

  const totalPagamentosPages = Math.max(
    1,
    Math.ceil(filteredPagamentosGmg.length / ITEMS_PER_PAGE)
  );
  const paginatedPagamentosGmg = useMemo(() => {
    const start = (pagamentosPage - 1) * ITEMS_PER_PAGE;
    return filteredPagamentosGmg.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredPagamentosGmg, pagamentosPage]);

  /* ==========================================================================
     AÇÃO 1: LANÇAR NOVA NOTA (POP-UP COM DATA, Nº DA NOTA, VALOR, OBS E ANEXO)
     ========================================================================== */
  const handleOpenLancarNota = () => {
    setNotaData(toISODateString(new Date()));
    setNotaNumero('');
    setNotaValor('');
    setNotaObs('');
    setNotaFile(null);
    setNotaError(null);
    setLancarNotaOpen(true);
  };

  const handleSubmitLancarNota = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmpresa) return;

    const cleanNumero = notaNumero.trim();
    if (!cleanNumero) {
      setNotaError('Informe o número da nota.');
      return;
    }

    const parsedValor = Number(notaValor.replace(/\./g, '').replace(',', '.').trim());
    if (Number.isNaN(parsedValor) || parsedValor <= 0) {
      setNotaError('Informe um valor da nota válido maior que zero.');
      return;
    }

    const finalValor = Number(parsedValor.toFixed(2));
    setSubmittingNota(true);
    setNotaError(null);

    try {
      let anexoInfo: { url: string; name: string } | null = null;
      if (notaFile) {
        anexoInfo = await uploadAttachmentFile(notaFile, 'notas-gmg');
      }

      const isoTimestamp = `${notaData}T12:00:00.000Z`;
      const payload = {
        empresa_id: selectedEmpresa.id,
        codigo_fiscal: cleanNumero,
        quantidade: 1,
        tipo_combustivel: 'S10',
        valor_pagar: finalValor,
        valor_pago: 0,
        status: 'Pendente',
        created_at: isoTimestamp,
      };

      const { data: insertedNota, error: insErr } = await supabase
        .from('notas_gmg')
        .insert(payload)
        .select('*')
        .single();

      if (insErr) {
        throw new Error(insErr.message || 'Erro ao lançar nota no Supabase.');
      }

      const createdRow = insertedNota as NotaGmgRow;
      if (notaObs.trim() || anexoInfo || notaData) {
        updateRecordMeta(createdRow.id, {
          observacao: notaObs.trim() || undefined,
          anexoUrl: anexoInfo?.url,
          anexoNome: anexoInfo?.name,
          dataNotaISO: notaData,
        });
      }

      setNotas((prev) => [createdRow, ...prev]);
      setLancarNotaOpen(false);

      triggerUndoNotification(
        `Nota Nº ${cleanNumero} (${formatBRL(finalValor)}) lançada com sucesso!`,
        async () => {
          await supabase.from('notas_gmg').delete().eq('id', createdRow.id);
          setNotas((prev) => prev.filter((n) => n.id !== createdRow.id));
        }
      );
    } catch (err: any) {
      setNotaError(err?.message || 'Erro inesperado ao lançar a nota.');
    } finally {
      setSubmittingNota(false);
    }
  };

  /* ==========================================================================
     AÇÃO 2: REGISTRAR PAGAMENTO DA GMG (ABATE NAS NOTAS PENDENTES + HISTÓRICO)
     ========================================================================== */
  const handleOpenRegistrarPagamento = () => {
    setPagData(toISODateString(new Date()));
    setPagValor('');
    setPagObs('');
    setPagFile(null);
    setSelectedPendingNotaIds(notasPendentesDaEmpresa.map((n) => n.id));
    setPagError(null);
    setRegistrarPagOpen(true);
  };

  const toggleSelectPendingNota = (id: string) => {
    setSelectedPendingNotaIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllPendingNotas = () => {
    if (selectedPendingNotaIds.length === notasPendentesDaEmpresa.length) {
      setSelectedPendingNotaIds([]);
    } else {
      setSelectedPendingNotaIds(notasPendentesDaEmpresa.map((n) => n.id));
    }
  };

  const paymentPreview = useMemo(() => {
    const rawVal = Number(pagValor.replace(/\./g, '').replace(',', '.').trim());
    const valorDigitado = Number.isNaN(rawVal) || rawVal < 0 ? 0 : Number(rawVal.toFixed(2));

    const targetNotas =
      selectedPendingNotaIds.length > 0
        ? notasPendentesDaEmpresa.filter((n) => selectedPendingNotaIds.includes(n.id))
        : notasPendentesDaEmpresa;

    const totalAlvoPendente = Number(
      targetNotas
        .reduce(
          (acc, n) =>
            acc + Math.max(0, Number(n.valor_pagar || 0) - Number(n.valor_pago || 0)),
          0
        )
        .toFixed(2)
    );

    let budget = valorDigitado;
    const allocations: {
      nota: NotaGmgRow;
      restanteAntes: number;
      abatidoAgora: number;
      novoValorPago: number;
      novoRestante: number;
      novoStatus: 'Pago' | 'Pendente';
    }[] = [];

    for (const nota of targetNotas) {
      const vPagar = Number(nota.valor_pagar || 0);
      const vPagoAtual = Number(nota.valor_pago || 0);
      const restanteAntes = Math.max(0, Number((vPagar - vPagoAtual).toFixed(2)));
      const abatidoAgora = Math.min(restanteAntes, budget);
      budget = Math.max(0, Number((budget - abatidoAgora).toFixed(2)));

      const novoValorPago = Number((vPagoAtual + abatidoAgora).toFixed(2));
      const novoRestante = Math.max(0, Number((vPagar - novoValorPago).toFixed(2)));
      const novoStatus: 'Pago' | 'Pendente' =
        novoRestante <= 0.009 ? 'Pago' : 'Pendente';

      allocations.push({
        nota,
        restanteAntes,
        abatidoAgora,
        novoValorPago,
        novoRestante,
        novoStatus,
      });
    }

    const totalAbatidoNasNotas = Number(
      allocations.reduce((acc, a) => acc + a.abatidoAgora, 0).toFixed(2)
    );

    const novoQuantoAGmgDeve = Math.max(
      0,
      Number((selectedSaldo.quantoAGmgDeveAEle - totalAbatidoNasNotas).toFixed(2))
    );
    const novoSaldoLiquido = Number(
      (novoQuantoAGmgDeve - selectedSaldo.quantoEleDeveAGmg).toFixed(2)
    );

    return {
      valorDigitado,
      totalAlvoPendente,
      allocations,
      totalAbatidoNasNotas,
      novoQuantoAGmgDeve,
      novoSaldoLiquido,
    };
  }, [pagValor, selectedPendingNotaIds, notasPendentesDaEmpresa, selectedSaldo]);

  const handleSubmitRegistrarPagamento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmpresa) return;

    const { valorDigitado, allocations } = paymentPreview;
    if (valorDigitado <= 0) {
      setPagError('Informe um valor pago maior que zero.');
      return;
    }

    setSubmittingPag(true);
    setPagError(null);

    try {
      let anexoInfo: { url: string; name: string } | null = null;
      if (pagFile) {
        anexoInfo = await uploadAttachmentFile(pagFile, 'pagamentos-gmg');
      }

      // 1. Guarda snapshots das notas que serão abatidas para permitir reversão em 5 segundos
      const affectedNotas = allocations.filter((a) => a.abatidoAgora > 0);
      const snapshotsNotas = affectedNotas.map((a) => ({
        id: a.nota.id,
        valor_pago: Number(a.nota.valor_pago || 0),
        status: a.nota.status,
      }));

      // 2. Insere o pagamento em `pagamentos_gmg`
      const { data: insertedPag, error: insPagErr } = await supabase
        .from('pagamentos_gmg')
        .insert({
          empresa_id: selectedEmpresa.id,
          valor: valorDigitado,
          data_pagamento: pagData,
        })
        .select('*')
        .single();

      if (insPagErr) {
        throw new Error(insPagErr.message || 'Erro ao registrar pagamento da GMG.');
      }

      const createdPag = insertedPag as PagamentoGmgRow;

      // 3. Abate o valor nas notas pendentes no Supabase (`notas_gmg`)
      const updatedNotasMap = new Map<string, { valor_pago: number; status: string }>();
      for (const item of affectedNotas) {
        const patch = {
          valor_pago: item.novoValorPago,
          status: item.novoStatus,
        };
        const { error: upNotaErr } = await supabase
          .from('notas_gmg')
          .update(patch)
          .eq('id', item.nota.id);

        if (upNotaErr) {
          throw new Error(`Erro ao abater na nota ${item.nota.codigo_fiscal}: ${upNotaErr.message}`);
        }
        updatedNotasMap.set(item.nota.id, patch);
      }

      if (pagObs.trim() || anexoInfo) {
        updateRecordMeta(createdPag.id, {
          observacao: pagObs.trim() || undefined,
          anexoUrl: anexoInfo?.url,
          anexoNome: anexoInfo?.name,
        });
      }

      setPagamentosGmg((prev) => [createdPag, ...prev]);
      setNotas((prev) =>
        prev.map((n) =>
          updatedNotasMap.has(n.id) ? { ...n, ...updatedNotasMap.get(n.id)! } : n
        )
      );
      setRegistrarPagOpen(false);

      triggerUndoNotification(
        `Pagamento da GMG de ${formatBRL(valorDigitado)} registrado com sucesso!`,
        async () => {
          await supabase.from('pagamentos_gmg').delete().eq('id', createdPag.id);
          setPagamentosGmg((prev) => prev.filter((p) => p.id !== createdPag.id));

          for (const snap of snapshotsNotas) {
            await supabase
              .from('notas_gmg')
              .update({
                valor_pago: snap.valor_pago,
                status: snap.status,
              })
              .eq('id', snap.id);
          }

          setNotas((prev) =>
            prev.map((n) => {
              const found = snapshotsNotas.find((s) => s.id === n.id);
              return found
                ? { ...n, valor_pago: found.valor_pago, status: found.status }
                : n;
            })
          );
        }
      );
    } catch (err: any) {
      setPagError(err?.message || 'Erro inesperado ao registrar o pagamento.');
    } finally {
      setSubmittingPag(false);
    }
  };

  /* ==========================================================================
     AÇÃO 3: EDITAR OU EXCLUIR NOTA LANÇADA (COM CONFIRMAÇÃO E REVERSÃO 5s)
     ========================================================================== */
  const handleOpenEditNota = (nota: NotaGmgRow) => {
    setEditingNota(nota);
    setEditNotaData(extractNotaISODate(nota, extraMeta));
    setEditNotaNumero(nota.codigo_fiscal || '');
    setEditNotaValorPagar(String(Number(nota.valor_pagar || 0)));
    setEditNotaValorPago(String(Number(nota.valor_pago || 0)));
    setEditNotaObs(extraMeta[nota.id]?.observacao || '');
    setEditNotaFile(null);
    setEditNotaError(null);
  };

  const handleRequestSaveEditNota = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingNota) return;

    const cleanNumero = editNotaNumero.trim();
    const novoValorPagar = Number(editNotaValorPagar.replace(',', '.'));
    const novoValorPago = Number(editNotaValorPago.replace(',', '.'));

    if (!cleanNumero || Number.isNaN(novoValorPagar) || novoValorPagar <= 0) {
      setEditNotaError('Informe número e valor válidos para a nota.');
      return;
    }
    if (Number.isNaN(novoValorPago) || novoValorPago < 0) {
      setEditNotaError('O valor pago não pode ser negativo.');
      return;
    }

    const snapNota = { ...editingNota };
    const snapMeta = { ...(extraMeta[editingNota.id] || {}) };
    const finalPagar = Number(novoValorPagar.toFixed(2));
    const finalPago = Math.min(finalPagar, Number(novoValorPago.toFixed(2)));
    const novoStatus = finalPagar - finalPago <= 0.009 ? 'Pago' : 'Pendente';

    setPendingConfirmation({
      title: 'Confirmar Edição da Nota?',
      description: `Deseja alterar a Nota Nº ${snapNota.codigo_fiscal} para Nº ${cleanNumero}, Valor da Nota ${formatBRL(
        finalPagar
      )} e Valor Pago ${formatBRL(finalPago)} (${novoStatus})?`,
      confirmLabel: 'Confirmar Edição',
      variant: 'edit',
      onConfirm: async () => {
        let anexoInfo: { url: string; name: string } | null = null;
        if (editNotaFile) {
          anexoInfo = await uploadAttachmentFile(editNotaFile, 'notas-gmg');
        }

        const patch: Partial<NotaGmgRow> = {
          codigo_fiscal: cleanNumero,
          valor_pagar: finalPagar,
          valor_pago: finalPago,
          status: novoStatus,
          created_at: `${editNotaData}T12:00:00.000Z`,
        };

        const { error: upErr } = await supabase
          .from('notas_gmg')
          .update(patch)
          .eq('id', snapNota.id);

        if (upErr) throw new Error(upErr.message || 'Erro ao editar nota.');

        updateRecordMeta(snapNota.id, {
          observacao: editNotaObs.trim() || undefined,
          dataNotaISO: editNotaData,
          ...(anexoInfo ? { anexoUrl: anexoInfo.url, anexoNome: anexoInfo.name } : {}),
        });

        setNotas((prev) =>
          prev.map((n) => (n.id === snapNota.id ? { ...n, ...patch } : n))
        );
        setEditingNota(null);

        triggerUndoNotification(`Nota Nº ${cleanNumero} atualizada!`, async () => {
          const revertPatch: Partial<NotaGmgRow> = {
            codigo_fiscal: snapNota.codigo_fiscal,
            valor_pagar: snapNota.valor_pagar,
            valor_pago: snapNota.valor_pago,
            status: snapNota.status,
            created_at: snapNota.created_at,
          };
          const { error: revErr } = await supabase
            .from('notas_gmg')
            .update(revertPatch)
            .eq('id', snapNota.id);
          if (revErr) throw revErr;

          updateRecordMeta(snapNota.id, snapMeta);
          setNotas((prev) =>
            prev.map((n) => (n.id === snapNota.id ? snapNota : n))
          );
        });
      },
    });
  };

  const handleRequestDeleteNota = (nota: NotaGmgRow) => {
    const snapNota = { ...nota };

    setPendingConfirmation({
      title: 'Confirmar Exclusão da Nota?',
      description: `Deseja realmente excluir a Nota Nº ${
        snapNota.codigo_fiscal
      } no valor de ${formatBRL(Number(snapNota.valor_pagar || 0))}?`,
      confirmLabel: 'Confirmar Exclusão',
      variant: 'delete',
      onConfirm: async () => {
        const { error: delErr } = await supabase
          .from('notas_gmg')
          .delete()
          .eq('id', snapNota.id);

        if (delErr) throw new Error(delErr.message || 'Erro ao excluir nota.');

        setNotas((prev) => prev.filter((n) => n.id !== snapNota.id));

        triggerUndoNotification(
          `Nota Nº ${snapNota.codigo_fiscal} excluída.`,
          async () => {
            const { error: insErr } = await supabase.from('notas_gmg').insert(snapNota);
            if (insErr) throw insErr;
            setNotas((prev) => [snapNota, ...prev]);
          }
        );
      },
    });
  };

  /* ==========================================================================
     AÇÃO 4: EDITAR OU EXCLUIR PAGAMENTO DA GMG (COM CONFIRMAÇÃO E REVERSÃO 5s)
     ========================================================================== */
  const handleOpenEditPag = (pag: PagamentoGmgRow) => {
    setEditingPag(pag);
    setEditPagData((pag.data_pagamento || '').slice(0, 10) || toISODateString(new Date()));
    setEditPagValor(String(Number(pag.valor || 0)));
    setEditPagObs(extraMeta[pag.id]?.observacao || '');
    setEditPagFile(null);
    setEditPagError(null);
  };

  const handleRequestSaveEditPag = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPag) return;

    const novoValor = Number(editPagValor.replace(',', '.'));
    if (Number.isNaN(novoValor) || novoValor <= 0) {
      setEditPagError('Informe um valor pago válido maior que zero.');
      return;
    }

    const snapPag = { ...editingPag };
    const snapMeta = { ...(extraMeta[editingPag.id] || {}) };
    const finalValor = Number(novoValor.toFixed(2));

    setPendingConfirmation({
      title: 'Confirmar Edição de Pagamento da GMG?',
      description: `Deseja alterar o pagamento de ${formatISODateBR(
        snapPag.data_pagamento
      )} (${formatBRL(Number(snapPag.valor || 0))}) para ${formatBRL(
        finalValor
      )} em ${formatISODateBR(editPagData)}?`,
      confirmLabel: 'Confirmar Edição',
      variant: 'edit',
      onConfirm: async () => {
        let anexoInfo: { url: string; name: string } | null = null;
        if (editPagFile) {
          anexoInfo = await uploadAttachmentFile(editPagFile, 'pagamentos-gmg');
        }

        const patch: Partial<PagamentoGmgRow> = {
          data_pagamento: editPagData,
          valor: finalValor,
        };

        const { error: upErr } = await supabase
          .from('pagamentos_gmg')
          .update(patch)
          .eq('id', snapPag.id);

        if (upErr) throw new Error(upErr.message || 'Erro ao editar pagamento da GMG.');

        updateRecordMeta(snapPag.id, {
          observacao: editPagObs.trim() || undefined,
          ...(anexoInfo ? { anexoUrl: anexoInfo.url, anexoNome: anexoInfo.name } : {}),
        });

        setPagamentosGmg((prev) =>
          prev.map((p) => (p.id === snapPag.id ? { ...p, ...patch } : p))
        );
        setEditingPag(null);

        triggerUndoNotification('Pagamento da GMG atualizado!', async () => {
          const revertPatch: Partial<PagamentoGmgRow> = {
            data_pagamento: snapPag.data_pagamento,
            valor: snapPag.valor,
          };
          const { error: revErr } = await supabase
            .from('pagamentos_gmg')
            .update(revertPatch)
            .eq('id', snapPag.id);
          if (revErr) throw revErr;

          updateRecordMeta(snapPag.id, snapMeta);
          setPagamentosGmg((prev) =>
            prev.map((p) => (p.id === snapPag.id ? snapPag : p))
          );
        });
      },
    });
  };

  const handleRequestDeletePag = (pag: PagamentoGmgRow) => {
    const snapPag = { ...pag };

    setPendingConfirmation({
      title: 'Confirmar Exclusão de Pagamento da GMG?',
      description: `Deseja realmente excluir o pagamento de ${formatBRL(
        Number(snapPag.valor || 0)
      )} registrado em ${formatISODateBR(snapPag.data_pagamento)}?`,
      confirmLabel: 'Confirmar Exclusão',
      variant: 'delete',
      onConfirm: async () => {
        const { error: delErr } = await supabase
          .from('pagamentos_gmg')
          .delete()
          .eq('id', snapPag.id);

        if (delErr) throw new Error(delErr.message || 'Erro ao excluir pagamento.');

        setPagamentosGmg((prev) => prev.filter((p) => p.id !== snapPag.id));

        triggerUndoNotification('Pagamento da GMG excluído.', async () => {
          const { error: insErr } = await supabase
            .from('pagamentos_gmg')
            .insert(snapPag);
          if (insErr) throw insErr;
          setPagamentosGmg((prev) => [snapPag, ...prev]);
        });
      },
    });
  };

  /* ==========================================================================
     AÇÃO 5: EXPORTAR PLANILHA EXCEL (.CSV) & IMPRIMIR RELATÓRIO COMPLETO
     ========================================================================== */
  const handleDownloadExcelCSV = () => {
    if (!selectedEmpresa) return;
    const lines: string[] = [];

    lines.push(`RELATORIO DE PAGAMENTO GMG - EMPRESA: ${selectedEmpresa.nome}`);
    lines.push(
      `QUANTO ELE DEVE A GMG;${selectedSaldo.quantoEleDeveAGmg.toFixed(2).replace('.', ',')}`
    );
    lines.push(
      `QUANTO A GMG DEVE A ELE;${selectedSaldo.quantoAGmgDeveAEle.toFixed(2).replace('.', ',')}`
    );
    lines.push(
      `NOTAS PAGAS;${selectedSaldo.totalNotasPagas.toFixed(2).replace('.', ',')}`
    );
    lines.push(
      `TOTAL DE NOTAS LANCADAS;${selectedSaldo.totalNotasLancadas.toFixed(2).replace('.', ',')}`
    );
    lines.push(
      `SALDO LIQUIDO (${
        selectedSaldo.saldoLiquido >= 0 ? 'A FAVOR DELE' : 'A FAVOR DA GMG'
      });${Math.abs(selectedSaldo.saldoLiquido).toFixed(2).replace('.', ',')}`
    );
    lines.push('');

    lines.push('HISTORICO DE NOTAS LANCADAS');
    lines.push('DATA;NUMERO DA NOTA;VALOR DA NOTA;VALOR PAGO;RESTANTE;STATUS;OBSERVACAO');
    for (const n of filteredNotas) {
      const iso = extractNotaISODate(n, extraMeta);
      const vPagar = Number(n.valor_pagar || 0);
      const vPago = Number(n.valor_pago || 0);
      const rest = Math.max(0, vPagar - vPago);
      const obs = (extraMeta[n.id]?.observacao || '').replace(/;/g, ',');
      lines.push(
        `${formatISODateBR(iso)};${n.codigo_fiscal};${vPagar
          .toFixed(2)
          .replace('.', ',')};${vPago.toFixed(2).replace('.', ',')};${rest
          .toFixed(2)
          .replace('.', ',')};${n.status};${obs}`
      );
    }

    lines.push('');
    lines.push('HISTORICO DE PAGAMENTOS DA GMG');
    lines.push('DATA DO PAGAMENTO;VALOR PAGO;OBSERVACAO');
    for (const p of filteredPagamentosGmg) {
      const obs = (extraMeta[p.id]?.observacao || '').replace(/;/g, ',');
      lines.push(
        `${formatISODateBR(p.data_pagamento)};${Number(p.valor || 0)
          .toFixed(2)
          .replace('.', ',')};${obs}`
      );
    }

    const csvContent = '\uFEFF' + lines.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pagamento-gmg-${selectedEmpresa.nome
      .toLowerCase()
      .replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Empresas que já possuem histórico em Pagamento GMG para atalho rápido
  const empresasComMovimentacaoGmg = useMemo(() => {
    return empresasOrdenadas.filter((e) => {
      const s = saldosPorEmpresaMap.get(e.id);
      return (s?.qtdNotas || 0) > 0 || (s?.qtdPagamentos || 0) > 0;
    });
  }, [empresasOrdenadas, saldosPorEmpresaMap]);

  const isSaldoAFavorDele = selectedSaldo.saldoLiquido >= 0;

  if (loading) return <LoadingSkeleton kind="form" label="Carregando pagamentos GMG" />;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Pop-up Global de Confirmação */}
      <ConfirmActionModal
        confirmation={pendingConfirmation}
        loading={confirmExecuting}
        onCancel={() => {
          if (!confirmExecuting) setPendingConfirmation(null);
        }}
        onExecute={handleExecutePendingConfirmation}
      />

      {/* Notificação Temporizada 5s com Reverter e X */}
      <TimedUndoToast
        notification={undoToast}
        onClose={() => setUndoToast(null)}
        onUndoSuccess={(revertedMsg) => {
          setUndoToast({
            id: Date.now(),
            message: revertedMsg,
          });
        }}
      />

      {/* 1. Cabeçalho do Módulo Pagamento GMG */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-extrabold text-slate-900 tracking-tight">
            Pagamento GMG — Compensação & Notas Fiscais
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Controle de quanto a empresa deve à GMG, quanto a GMG deve à empresa, lançamento de
            notas e histórico de pagamentos.
          </p>
        </div>

        <button
          type="button"
          onClick={loadPagamentoGmgData}
          disabled={loading}
          className="self-start sm:self-auto inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-2xs transition cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
          Atualizar Dados
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2.5">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 2. Barra de Pesquisa de Empresa com Autocomplete e Navegação por Setas ↑↓ e Enter */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Building2 className="w-4 h-4 text-blue-600" />
            Selecionar Empresa / Fornecedor (Use Setas ↑ ↓ e Enter)
          </label>

          {empresasComMovimentacaoGmg.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-400">
                Com notas ativas:
              </span>
              {empresasComMovimentacaoGmg.map((emp) => {
                const isSelected = emp.id === selectedEmpresaId;
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => handleSelectEmpresa(emp)}
                    className={`px-3 py-1 rounded-full text-xs font-extrabold transition cursor-pointer ${
                      isSelected
                        ? 'bg-[#1D63FF] text-white shadow-2xs'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                  >
                    {emp.nome}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div ref={searchContainerRef} className="relative z-30">
          <div className="bg-slate-50/80 rounded-2xl border border-slate-200/90 p-2 flex items-center gap-2 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-600 focus-within:border-blue-600 transition">
            <div className="pl-3 text-slate-400">
              <Search className="w-5 h-5" />
            </div>

            <input
              ref={searchInputRef}
              type="text"
              role="combobox"
              aria-expanded={autocompleteOpen}
              aria-controls="pagamento-gmg-autocomplete-listbox"
              aria-autocomplete="list"
              value={searchQuery}
              onFocus={() => setAutocompleteOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setAutocompleteOpen(true);
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder="Pesquisar empresa por nome, apelido ou CNPJ (navegue com ↑ ↓ e pressione Enter)..."
              className="flex-1 py-2 px-1 text-sm font-bold text-slate-900 placeholder:text-slate-400 placeholder:font-normal bg-transparent focus:outline-none"
            />

            <div className="hidden md:flex items-center gap-1.5 pr-2 text-[11px] text-slate-400 select-none">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white text-slate-500 font-semibold border border-slate-200/80">
                <ArrowUpDown className="w-3 h-3" /> Setas
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white text-slate-500 font-semibold border border-slate-200/80">
                <CornerDownLeft className="w-3 h-3" /> Enter
              </span>
            </div>

            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setAutocompleteOpen(true);
                  searchInputRef.current?.focus();
                }}
                title="Limpar pesquisa"
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Dropdown Autocomplete com Quanto a Empresa Deve e Quanto a GMG Deve */}
          {autocompleteOpen && !loading && (
            <div
              id="pagamento-gmg-autocomplete-listbox"
              role="listbox"
              className="absolute left-0 right-0 mt-2 bg-white rounded-2xl border border-slate-200/90 shadow-2xl max-h-80 overflow-y-auto py-2 z-40"
            >
              <div className="px-4 py-1.5 border-b border-slate-100 flex items-center justify-between text-[11px] font-semibold text-slate-400">
                <span>EMPRESAS ENCONTRADAS ({matchingEmpresas.length})</span>
                <span>Setas ↑↓ para navegar • Enter ou Clique para selecionar</span>
              </div>

              {matchingEmpresas.length === 0 ? (
                <div className="px-4 py-6 text-center text-sm text-slate-500">
                  Nenhuma empresa encontrada para "{searchQuery}".
                </div>
              ) : (
                matchingEmpresas.map((emp, idx) => {
                  const isHighlighted = idx === highlightedIndex;
                  const isCurrent = emp.id === selectedEmpresaId;
                  const saldo = saldosPorEmpresaMap.get(emp.id) || {
                    quantoEleDeveAGmg: Number(emp.debito || 0),
                    quantoAGmgDeveAEle: 0,
                    totalNotasPagas: 0,
                    totalNotasLancadas: 0,
                    saldoLiquido: -Number(emp.debito || 0),
                    qtdNotas: 0,
                    qtdPagamentos: 0,
                  };

                  return (
                    <div
                      key={emp.id}
                      ref={(el) => {
                        suggestionRefs.current[idx] = el;
                      }}
                      role="option"
                      aria-selected={isHighlighted}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => handleSelectEmpresa(emp)}
                      className={`px-4 py-3 flex flex-wrap items-center justify-between gap-3 cursor-pointer transition-colors ${
                        isHighlighted
                          ? 'bg-blue-50/90 text-blue-950'
                          : isCurrent
                          ? 'bg-slate-50 text-slate-900'
                          : 'hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <Building2
                            className={`w-4 h-4 shrink-0 ${
                              isHighlighted ? 'text-blue-600' : 'text-slate-400'
                            }`}
                          />
                          <span className="font-extrabold text-sm truncate">
                            {emp.nome}
                          </span>
                          {saldo.qtdNotas > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                              {saldo.qtdNotas} nota(s) GMG
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 mt-1 pl-6 text-xs text-slate-500">
                          <span>Posto: {emp.posto || 'Tupaciguara'}</span>
                          {emp.cnpj && <span>• CNPJ: {emp.cnpj}</span>}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 shrink-0 text-xs tabular-nums">
                        <div className="px-2.5 py-1 rounded-lg bg-red-50 border border-red-100 text-red-700 font-bold">
                          Ele deve: <strong>{formatBRL(saldo.quantoEleDeveAGmg)}</strong>
                        </div>
                        <div className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-100 text-emerald-700 font-bold">
                          GMG deve: <strong>{formatBRL(saldo.quantoAGmgDeveAEle)}</strong>
                        </div>
                        <span
                          className={`text-[11px] font-extrabold px-2.5 py-1 rounded-lg ${
                            isHighlighted
                              ? 'bg-[#1D63FF] text-white'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          Enter
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* 3. Os 3 Cards Consolidados de Saldos (100% Fiéis à img 02 enviada pelo usuário) */}
      {selectedEmpresa && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {/* Card 1: QUANTO ELE DEVE À GMG */}
            <div className="rounded-2xl bg-[#FFFBFB] border border-red-200/80 p-6 shadow-2xs flex flex-col justify-between min-h-[152px]">
              <div>
                <span className="text-xs font-extrabold uppercase tracking-wider text-red-800 block">
                  QUANTO ELE DEVE À GMG
                </span>
                <p className="text-xs text-slate-500 mt-1">
                  Saldo acumulado de abastecimentos não pagos
                </p>
              </div>

              <div className="mt-4">
                <div className="text-3xl sm:text-[32px] font-extrabold text-red-600 tracking-tight tabular-nums">
                  {formatBRL(selectedSaldo.quantoEleDeveAGmg)}
                </div>
              </div>
            </div>

            {/* Card 2: QUANTO A GMG DEVE A ELE */}
            <div className="rounded-2xl bg-[#F4FDF8] border border-emerald-200/80 p-6 shadow-2xs flex flex-col justify-between min-h-[152px]">
              <div>
                <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-800 block">
                  QUANTO A GMG DEVE A ELE
                </span>
                <p className="text-xs text-slate-500 mt-1">
                  Soma das notas pendentes de pagamento
                </p>
              </div>

              <div className="my-3">
                <div className="text-3xl sm:text-[32px] font-extrabold text-emerald-600 tracking-tight tabular-nums">
                  {formatBRL(selectedSaldo.quantoAGmgDeveAEle)}
                </div>
              </div>

              <div className="text-xs font-semibold text-slate-500 tabular-nums">
                Pagas: {formatBRL(selectedSaldo.totalNotasPagas)} | Total:{' '}
                {formatBRL(selectedSaldo.totalNotasLancadas)}
              </div>
            </div>

            {/* Card 3: SALDO LÍQUIDO (A FAVOR DELE / A FAVOR DA GMG) */}
            <div
              className={`rounded-2xl p-6 shadow-2xs flex flex-col justify-between min-h-[152px] border ${
                isSaldoAFavorDele
                  ? 'bg-[#F4FDF8] border-emerald-200/80'
                  : 'bg-[#FFFBFB] border-red-200/80'
              }`}
            >
              <div>
                <span
                  className={`text-xs font-extrabold uppercase tracking-wider block ${
                    isSaldoAFavorDele ? 'text-emerald-800' : 'text-red-800'
                  }`}
                >
                  {isSaldoAFavorDele
                    ? 'SALDO LÍQUIDO (A FAVOR DELE)'
                    : 'SALDO LÍQUIDO (A FAVOR DA GMG)'}
                </span>
                <p className="text-xs text-slate-500 mt-1">
                  Diferença consolidada da compensação de saldos
                </p>
              </div>

              <div className="mt-4">
                <div
                  className={`text-3xl sm:text-[32px] font-extrabold tracking-tight tabular-nums ${
                    isSaldoAFavorDele ? 'text-emerald-700' : 'text-red-600'
                  }`}
                >
                  {formatBRL(Math.abs(selectedSaldo.saldoLiquido))}
                </div>
              </div>
            </div>
          </div>

          {/* 4. Barra de Ações: Busca de Nota, Calendário de Período, Relatório/Excel, Lançar Nota e Registrar Pagamento da GMG */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative min-w-[220px] flex-1 max-w-xs">
                <input
                  type="text"
                  value={notaSearchFilter}
                  onChange={(e) => setNotaSearchFilter(e.target.value)}
                  placeholder="Filtrar por nº da nota ou observação..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 placeholder:text-slate-400 placeholder:font-medium focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {notaSearchFilter && (
                  <button
                    type="button"
                    onClick={() => setNotaSearchFilter('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>

              <RangeDatePicker
                startDate={rangeStart}
                endDate={rangeEnd}
                onChangeRange={(s, e) => {
                  setRangeStart(s);
                  setRangeEnd(e);
                }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Botão 1: Relatório / Excel */}
              <button
                type="button"
                onClick={() => setReportModalOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold border border-slate-200/80 transition cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4 text-blue-600 shrink-0" />
                Relatório / Excel
              </button>

              {/* Botão 2: Lançar Nota */}
              <button
                type="button"
                onClick={handleOpenLancarNota}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-extrabold border border-amber-300/90 shadow-2xs transition cursor-pointer whitespace-nowrap"
              >
                <FilePlus2 className="w-4 h-4 text-amber-600 shrink-0" />
                Lançar Nota
              </button>

              {/* Botão 3: Registrar Pagamento da GMG */}
              <button
                type="button"
                onClick={handleOpenRegistrarPagamento}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1D63FF] hover:bg-blue-700 text-white text-xs font-extrabold shadow-xs transition cursor-pointer whitespace-nowrap"
              >
                <DollarSign className="w-4 h-4 shrink-0" />
                Registrar Pagamento da GMG
              </button>
            </div>
          </div>

          {/* 5. HISTÓRICO DE NOTAS LANÇADAS (10 POR PÁGINA) */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="px-6 py-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5 text-[#1D63FF]" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
                    Histórico de Notas Lançadas — {selectedEmpresa.nome} ({filteredNotas.length})
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Notas fiscais lançadas para a empresa com valor, abatimento e status • 10 por
                    página
                  </p>
                </div>
              </div>

              <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-600 text-xs font-bold">
                Página {notasPage} de {totalNotasPages}
              </span>
            </div>

            {loading ? (
              <div className="p-10 text-center text-xs text-slate-500">
                Carregando histórico de notas lançadas...
              </div>
            ) : paginatedNotas.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                Nenhuma nota lançada encontrada para {selectedEmpresa.nome}. Clique em{' '}
                <strong>Lançar Nota</strong> acima para adicionar.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/90 text-slate-500 font-bold border-b border-slate-200/80 uppercase text-[10px] tracking-wider">
                      <th className="py-3.5 px-5">Data</th>
                      <th className="py-3.5 px-4">Número da Nota</th>
                      <th className="py-3.5 px-4 text-right">Valor da Nota</th>
                      <th className="py-3.5 px-4 text-right">Valor Pago</th>
                      <th className="py-3.5 px-4 text-right">Restante</th>
                      <th className="py-3.5 px-4">Observação / Anexo</th>
                      <th className="py-3.5 px-4 text-center">Status</th>
                      <th className="py-3.5 px-5 text-center">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedNotas.map((nota) => {
                      const isoDate = extractNotaISODate(nota, extraMeta);
                      const vPagar = Number(nota.valor_pagar || 0);
                      const vPago = Number(nota.valor_pago || 0);
                      const restante = Math.max(0, Number((vPagar - vPago).toFixed(2)));
                      const isPago = nota.status === 'Pago' || restante <= 0.009;
                      const meta = extraMeta[nota.id];

                      return (
                        <tr
                          key={nota.id}
                          className="hover:bg-blue-50/30 transition-colors"
                        >
                          <td className="py-3.5 px-5 font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatISODateBR(isoDate)}
                          </td>

                          <td className="py-3.5 px-4">
                            <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 font-extrabold text-slate-900">
                              Nº {nota.codigo_fiscal}
                            </span>
                          </td>

                          <td className="py-3.5 px-4 text-right font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatBRL(vPagar)}
                          </td>

                          <td className="py-3.5 px-4 text-right font-extrabold text-emerald-600 tabular-nums whitespace-nowrap">
                            {formatBRL(vPago)}
                          </td>

                          <td
                            className={`py-3.5 px-4 text-right font-extrabold tabular-nums whitespace-nowrap ${
                              restante > 0 ? 'text-red-600' : 'text-slate-400'
                            }`}
                          >
                            {formatBRL(restante)}
                          </td>

                          <td className="py-3.5 px-4 max-w-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              {meta?.observacao ? (
                                <span
                                  title={meta.observacao}
                                  className="text-slate-600 font-medium truncate max-w-[180px]"
                                >
                                  {meta.observacao}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                              {meta?.anexoUrl && (
                                <a
                                  href={meta.anexoUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 hover:bg-blue-100 text-[11px] font-bold"
                                >
                                  <Paperclip className="w-3 h-3" />
                                  Anexo
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              )}
                            </div>
                          </td>

                          <td className="py-3.5 px-4 text-center whitespace-nowrap">
                            {isPago ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[11px] font-extrabold">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                Pago
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-50 text-red-700 border border-red-200/80 text-[11px] font-extrabold">
                                <Clock className="w-3.5 h-3.5 text-red-600" />
                                Pendente
                              </span>
                            )}
                          </td>

                          <td className="py-3.5 px-5 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenEditNota(nota)}
                                title="Editar nota"
                                className="p-2 rounded-xl bg-slate-100 hover:bg-amber-50 text-slate-600 hover:text-amber-700 border border-transparent hover:border-amber-200 transition cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRequestDeleteNota(nota)}
                                title="Excluir nota"
                                className="p-2 rounded-xl bg-slate-100 hover:bg-red-50 text-slate-600 hover:text-red-600 border border-transparent hover:border-red-200 transition cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Paginação de Notas */}
            {totalNotasPages > 1 && (
              <div className="px-6 py-4 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-2">
                <span className="text-xs text-slate-500 font-medium">
                  Exibindo {(notasPage - 1) * ITEMS_PER_PAGE + 1}–
                  {Math.min(notasPage * ITEMS_PER_PAGE, filteredNotas.length)} de{' '}
                  {filteredNotas.length} notas
                </span>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={notasPage <= 1}
                    onClick={() => setNotasPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Anterior
                  </button>
                  <button
                    type="button"
                    disabled={notasPage >= totalNotasPages}
                    onClick={() =>
                      setNotasPage((p) => Math.min(totalNotasPages, p + 1))
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    Próxima
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 6. HISTÓRICO DE REGISTRO DE PAGAMENTOS DA GMG (10 POR PÁGINA) */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="px-6 py-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0">
                  <DollarSign className="w-5 h-5 text-emerald-600" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
                    Histórico de Registro de Pagamentos da GMG ({filteredPagamentosGmg.length})
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Todos os pagamentos realizados pela GMG para {selectedEmpresa.nome} • 10 por
                    página
                  </p>
                </div>
              </div>

              <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-600 text-xs font-bold">
                Página {pagamentosPage} de {totalPagamentosPages}
              </span>
            </div>

            {loading ? (
              <div className="p-10 text-center text-xs text-slate-500">
                Carregando histórico de pagamentos da GMG...
              </div>
            ) : paginatedPagamentosGmg.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                Nenhum pagamento da GMG encontrado para {selectedEmpresa.nome}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/90 text-slate-500 font-bold border-b border-slate-200/80 uppercase text-[10px] tracking-wider">
                      <th className="py-3.5 px-5">Data do Pagamento</th>
                      <th className="py-3.5 px-4">Empresa Beneficiária</th>
                      <th className="py-3.5 px-4 text-right">Valor Pago pela GMG</th>
                      <th className="py-3.5 px-4">Observação</th>
                      <th className="py-3.5 px-4">Anexo / Comprovante</th>
                      <th className="py-3.5 px-5 text-center">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedPagamentosGmg.map((pag) => {
                      const meta = extraMeta[pag.id];
                      return (
                        <tr
                          key={pag.id}
                          className="hover:bg-emerald-50/30 transition-colors"
                        >
                          <td className="py-3.5 px-5 font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatISODateBR(pag.data_pagamento)}
                          </td>

                          <td className="py-3.5 px-4 font-extrabold text-slate-800">
                            {selectedEmpresa.nome}
                          </td>

                          <td className="py-3.5 px-4 text-right font-extrabold text-emerald-600 text-sm tabular-nums whitespace-nowrap">
                            {formatBRL(Number(pag.valor || 0))}
                          </td>

                          <td className="py-3.5 px-4 text-slate-600 max-w-xs truncate">
                            {meta?.observacao || '—'}
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap">
                            {meta?.anexoUrl ? (
                              <a
                                href={meta.anexoUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-bold"
                              >
                                <Paperclip className="w-3.5 h-3.5" />
                                {meta.anexoNome || 'Ver Anexo'}
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          <td className="py-3.5 px-5 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenEditPag(pag)}
                                title="Editar pagamento da GMG"
                                className="p-2 rounded-xl bg-slate-100 hover:bg-amber-50 text-slate-600 hover:text-amber-700 border border-transparent hover:border-amber-200 transition cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRequestDeletePag(pag)}
                                title="Excluir pagamento da GMG"
                                className="p-2 rounded-xl bg-slate-100 hover:bg-red-50 text-slate-600 hover:text-red-600 border border-transparent hover:border-red-200 transition cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Paginação de Pagamentos GMG */}
            {totalPagamentosPages > 1 && (
              <div className="px-6 py-4 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-2">
                <span className="text-xs text-slate-500 font-medium">
                  Exibindo {(pagamentosPage - 1) * ITEMS_PER_PAGE + 1}–
                  {Math.min(
                    pagamentosPage * ITEMS_PER_PAGE,
                    filteredPagamentosGmg.length
                  )}{' '}
                  de {filteredPagamentosGmg.length} pagamentos
                </span>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={pagamentosPage <= 1}
                    onClick={() => setPagamentosPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Anterior
                  </button>
                  <button
                    type="button"
                    disabled={pagamentosPage >= totalPagamentosPages}
                    onClick={() =>
                      setPagamentosPage((p) => Math.min(totalPagamentosPages, p + 1))
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    Próxima
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* =====================================================================
          POP-UP 1: LANÇAR NOTA (Data, Número da Nota, Valor da Nota, Observação opcional, Anexo opcional)
         ===================================================================== */}
      {lancarNotaOpen && selectedEmpresa && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 bg-[#0B1120] text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <FilePlus2 className="w-5 h-5 text-amber-400" />
                <div>
                  <h3 className="text-base font-extrabold tracking-tight">
                    Lançar Nota — {selectedEmpresa.nome}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Adiciona uma nova nota ao saldo que a GMG deve para a empresa
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLancarNotaOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitLancarNota} className="p-6 space-y-4">
              {notaError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{notaError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Data da Nota
                  </label>
                  <SingleDatePicker value={notaData} onChange={setNotaData} />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Número da Nota
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={notaNumero}
                    onChange={(e) => setNotaNumero(e.target.value)}
                    placeholder="Ex: 671582"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-extrabold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Valor da Nota (R$)
                </label>
                <input
                  type="text"
                  required
                  value={notaValor}
                  onChange={(e) => setNotaValor(e.target.value)}
                  placeholder="0,00"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-base font-extrabold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Observação (Opcional)
                </label>
                <input
                  type="text"
                  value={notaObs}
                  onChange={(e) => setNotaObs(e.target.value)}
                  placeholder="Ex: Referente a fornecimento / observação adicional..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Anexo da Nota (Opcional — PDF ou Imagem)
                </label>
                <CustomFileInput
                  value={notaFile}
                  onChange={setNotaFile}
                  accept="image/*,.pdf"
                  placeholder="Clique para anexar PDF ou foto da nota fiscal..."
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setLancarNotaOpen(false)}
                  disabled={submittingNota}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submittingNota}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1D63FF] hover:bg-blue-700 text-white text-xs font-extrabold shadow-xs transition cursor-pointer"
                >
                  {submittingNota ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  {submittingNota ? 'Lançando...' : 'Salvar Nota'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          POP-UP 2: REGISTRAR PAGAMENTO DA GMG (Data, Valor, Observação opcional, Anexo opcional + Abatimento)
         ===================================================================== */}
      {registrarPagOpen && selectedEmpresa && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-[#0B1120] text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <DollarSign className="w-5 h-5 text-emerald-400" />
                <div>
                  <h3 className="text-base font-extrabold tracking-tight">
                    Registrar Pagamento da GMG — {selectedEmpresa.nome}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Registra o pagamento e abate automaticamente do saldo que a GMG deve à empresa
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRegistrarPagOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSubmitRegistrarPagamento}
              className="p-6 overflow-y-auto space-y-4"
            >
              {pagError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{pagError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Data do Pagamento
                  </label>
                  <SingleDatePicker value={pagData} onChange={setPagData} />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Valor Pago pela GMG (R$)
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={pagValor}
                    onChange={(e) => setPagValor(e.target.value)}
                    placeholder="0,00"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-base font-extrabold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Observação (Opcional)
                  </label>
                  <input
                    type="text"
                    value={pagObs}
                    onChange={(e) => setPagObs(e.target.value)}
                    placeholder="Ex: Transferência bancária / TED / PIX..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Anexo / Comprovante (Opcional)
                  </label>
                  <CustomFileInput
                    value={pagFile}
                    onChange={setPagFile}
                    accept="image/*,.pdf"
                    placeholder="Anexar PDF ou imagem..."
                  />
                </div>
              </div>

              {/* Seleção de Notas Pendentes para Abater */}
              {notasPendentesDaEmpresa.length > 0 && (
                <div className="rounded-2xl border border-slate-200 overflow-hidden">
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <CustomCheckbox
                      checked={
                        selectedPendingNotaIds.length ===
                          notasPendentesDaEmpresa.length &&
                        notasPendentesDaEmpresa.length > 0
                      }
                      indeterminate={
                        selectedPendingNotaIds.length > 0 &&
                        selectedPendingNotaIds.length < notasPendentesDaEmpresa.length
                      }
                      onChange={toggleSelectAllPendingNotas}
                      label={`Selecionar Todas as Notas Pendentes (${notasPendentesDaEmpresa.length})`}
                      sublabel={`Total pendente selecionado: ${formatBRL(
                        paymentPreview.totalAlvoPendente
                      )}`}
                    />

                    <button
                      type="button"
                      onClick={() =>
                        setPagValor(
                          paymentPreview.totalAlvoPendente.toFixed(2).replace('.', ',')
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-extrabold transition cursor-pointer"
                    >
                      Preencher total pendente
                    </button>
                  </div>

                  <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
                    {notasPendentesDaEmpresa.map((nota) => {
                      const iso = extractNotaISODate(nota, extraMeta);
                      const vPagar = Number(nota.valor_pagar || 0);
                      const vPago = Number(nota.valor_pago || 0);
                      const rest = Math.max(0, Number((vPagar - vPago).toFixed(2)));
                      const checked = selectedPendingNotaIds.includes(nota.id);

                      return (
                        <div
                          key={nota.id}
                          onClick={() => toggleSelectPendingNota(nota.id)}
                          className={`px-4 py-2.5 flex items-center justify-between gap-3 text-xs cursor-pointer transition ${
                            checked ? 'bg-blue-50/40' : 'hover:bg-slate-50'
                          }`}
                        >
                          <CustomCheckbox
                            checked={checked}
                            onChange={() => toggleSelectPendingNota(nota.id)}
                            label={`Nota Nº ${nota.codigo_fiscal} • ${formatISODateBR(iso)}`}
                            sublabel={`Valor da Nota: ${formatBRL(vPagar)}${
                              vPago > 0 ? ` • Já Pago: ${formatBRL(vPago)}` : ''
                            }`}
                          />
                          <span className="font-extrabold text-red-600 tabular-nums shrink-0">
                            Restante: {formatBRL(rest)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Resumo Matemático do Pagamento e Novo Saldo Líquido */}
              <div className="p-4 rounded-2xl bg-slate-900 text-white text-xs space-y-1.5">
                <div className="flex items-center gap-1.5 font-extrabold text-blue-400 uppercase tracking-wider text-[11px]">
                  <Calculator className="w-3.5 h-3.5" />
                  Simulação do Abatimento nos Saldos
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Quanto a GMG Deve Atual:</span>
                  <strong className="text-white tabular-nums">
                    {formatBRL(selectedSaldo.quantoAGmgDeveAEle)}
                  </strong>
                </div>
                <div className="flex justify-between text-emerald-300">
                  <span>(−) Abatimento nas Notas Pendentes:</span>
                  <strong className="tabular-nums">
                    - {formatBRL(paymentPreview.totalAbatidoNasNotas)}
                  </strong>
                </div>
                <div className="pt-1.5 border-t border-slate-800 flex justify-between font-extrabold text-sm">
                  <span>(=) Novo Saldo que a GMG Deve a Ele:</span>
                  <span className="text-emerald-400 tabular-nums">
                    {formatBRL(paymentPreview.novoQuantoAGmgDeve)}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setRegistrarPagOpen(false)}
                  disabled={submittingPag}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submittingPag}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1D63FF] hover:bg-blue-700 text-white text-xs font-extrabold shadow-xs transition cursor-pointer"
                >
                  {submittingPag ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  {submittingPag ? 'Registrando...' : 'Confirmar Pagamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          POP-UP 3: EDITAR NOTA LANÇADA
         ===================================================================== */}
      {editingNota && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-6 py-4 bg-[#0B1120] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-amber-400" />
                <h3 className="text-base font-extrabold">
                  Editar Nota Nº {editingNota.codigo_fiscal}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingNota(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleRequestSaveEditNota} className="p-6 space-y-4">
              {editNotaError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                  {editNotaError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Data da Nota
                </label>
                <SingleDatePicker value={editNotaData} onChange={setEditNotaData} />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Número da Nota
                </label>
                <input
                  type="text"
                  required
                  value={editNotaNumero}
                  onChange={(e) => setEditNotaNumero(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-extrabold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Valor da Nota (R$)
                  </label>
                  <input
                    type="text"
                    required
                    value={editNotaValorPagar}
                    onChange={(e) => setEditNotaValorPagar(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-extrabold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Valor Já Pago (R$)
                  </label>
                  <input
                    type="text"
                    required
                    value={editNotaValorPago}
                    onChange={(e) => setEditNotaValorPago(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-extrabold text-emerald-700 tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Observação
                </label>
                <input
                  type="text"
                  value={editNotaObs}
                  onChange={(e) => setEditNotaObs(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Substituir/Adicionar Anexo (Opcional)
                </label>
                <CustomFileInput
                  value={editNotaFile}
                  onChange={setEditNotaFile}
                  accept="image/*,.pdf"
                  placeholder="Escolher arquivo (PDF ou imagem)..."
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditingNota(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#1D63FF] hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  Salvar Alterações
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          POP-UP 4: EDITAR PAGAMENTO DA GMG
         ===================================================================== */}
      {editingPag && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-6 py-4 bg-[#0B1120] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-amber-400" />
                <h3 className="text-base font-extrabold">Editar Pagamento da GMG</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingPag(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleRequestSaveEditPag} className="p-6 space-y-4">
              {editPagError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                  {editPagError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Data do Pagamento
                </label>
                <SingleDatePicker value={editPagData} onChange={setEditPagData} />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Valor Pago (R$)
                </label>
                <input
                  type="text"
                  required
                  value={editPagValor}
                  onChange={(e) => setEditPagValor(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-extrabold tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Observação
                </label>
                <input
                  type="text"
                  value={editPagObs}
                  onChange={(e) => setEditPagObs(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Substituir/Adicionar Comprovante (Opcional)
                </label>
                <CustomFileInput
                  value={editPagFile}
                  onChange={setEditPagFile}
                  accept="image/*,.pdf"
                  placeholder="Escolher arquivo (PDF ou imagem)..."
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditingPag(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#1D63FF] hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  Salvar Pagamento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          POP-UP 5: RELATÓRIO / EXCEL (IMPRIMIR EM MÚLTIPLAS PÁGINAS + BAIXAR .CSV)
         ===================================================================== */}
      {reportModalOpen && selectedEmpresa && (
        <div className="gmg-printable-backdrop fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
          <div
            id="gmg-pagamento-gmg-report-modal"
            className="gmg-printable-report bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden"
          >
            <div className="px-6 py-5 bg-white border-b-2 border-[#13345B] flex flex-col md:flex-row md:items-center md:justify-between gap-4 shrink-0">
              <div className="min-w-0 flex-1">
                <h2 className="text-lg sm:text-xl font-extrabold text-[#13345B] tracking-tight uppercase">
                  GMG APP — RELATÓRIO DE COMPENSAÇÃO E PAGAMENTO GMG
                </h2>
                <p className="text-xs font-semibold text-slate-500 mt-1 uppercase tracking-wide">
                  EMPRESA: <strong className="text-slate-900">{selectedEmpresa.nome}</strong> |
                  NOTAS LANÇADAS: <strong className="text-slate-900">{filteredNotas.length}</strong>{' '}
                  | PAGAMENTOS GMG:{' '}
                  <strong className="text-slate-900">{filteredPagamentosGmg.length}</strong>
                </p>
              </div>

              <div className="gmg-no-print flex items-center gap-2.5 shrink-0 self-start md:self-center">
                <button
                  type="button"
                  onClick={() =>
                    printFullReportElement(
                      'gmg-pagamento-gmg-report-modal',
                      `Pagamento GMG - ${selectedEmpresa.nome}`
                    )
                  }
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-extrabold whitespace-nowrap shadow-xs transition cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 shrink-0" />
                  Imprimir / PDF
                </button>

                <button
                  type="button"
                  onClick={handleDownloadExcelCSV}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold whitespace-nowrap shadow-xs transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  Baixar Excel (.CSV)
                </button>

                <button
                  type="button"
                  onClick={() => setReportModalOpen(false)}
                  className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold whitespace-nowrap transition cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            </div>

            <div className="gmg-printable-scroll-body p-6 overflow-y-auto space-y-6 bg-[#F8FAFC]">
              {/* Resumo dos 3 Cards no Relatório */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-white border border-red-200">
                  <span className="text-[11px] font-extrabold uppercase text-red-800 block">
                    QUANTO ELE DEVE À GMG
                  </span>
                  <div className="text-xl font-extrabold text-red-600 mt-1 tabular-nums">
                    {formatBRL(selectedSaldo.quantoEleDeveAGmg)}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-white border border-emerald-200">
                  <span className="text-[11px] font-extrabold uppercase text-emerald-800 block">
                    QUANTO A GMG DEVE A ELE
                  </span>
                  <div className="text-xl font-extrabold text-emerald-600 mt-1 tabular-nums">
                    {formatBRL(selectedSaldo.quantoAGmgDeveAEle)}
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Pagas: {formatBRL(selectedSaldo.totalNotasPagas)} | Total:{' '}
                    {formatBRL(selectedSaldo.totalNotasLancadas)}
                  </span>
                </div>

                <div className="p-4 rounded-xl bg-white border border-slate-200">
                  <span className="text-[11px] font-extrabold uppercase text-slate-700 block">
                    {isSaldoAFavorDele
                      ? 'SALDO LÍQUIDO (A FAVOR DELE)'
                      : 'SALDO LÍQUIDO (A FAVOR DA GMG)'}
                  </span>
                  <div
                    className={`text-xl font-extrabold mt-1 tabular-nums ${
                      isSaldoAFavorDele ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {formatBRL(Math.abs(selectedSaldo.saldoLiquido))}
                  </div>
                </div>
              </div>

              {/* Tabela Completa de Notas Lançadas */}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-4 py-3 bg-[#13345B] text-white text-xs font-extrabold uppercase">
                  1. Histórico de Notas Lançadas ({filteredNotas.length})
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200 uppercase text-[10px]">
                      <th className="py-2.5 px-4">Data</th>
                      <th className="py-2.5 px-4">Nº da Nota</th>
                      <th className="py-2.5 px-4 text-right">Valor da Nota</th>
                      <th className="py-2.5 px-4 text-right">Valor Pago</th>
                      <th className="py-2.5 px-4 text-right">Restante</th>
                      <th className="py-2.5 px-4 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredNotas.map((n) => {
                      const iso = extractNotaISODate(n, extraMeta);
                      const vPagar = Number(n.valor_pagar || 0);
                      const vPago = Number(n.valor_pago || 0);
                      const rest = Math.max(0, Number((vPagar - vPago).toFixed(2)));
                      return (
                        <tr key={n.id}>
                          <td className="py-2 px-4 tabular-nums">{formatISODateBR(iso)}</td>
                          <td className="py-2 px-4 font-bold">Nº {n.codigo_fiscal}</td>
                          <td className="py-2 px-4 text-right font-bold tabular-nums">
                            {formatBRL(vPagar)}
                          </td>
                          <td className="py-2 px-4 text-right font-bold text-emerald-700 tabular-nums">
                            {formatBRL(vPago)}
                          </td>
                          <td className="py-2 px-4 text-right font-bold text-red-600 tabular-nums">
                            {formatBRL(rest)}
                          </td>
                          <td className="py-2 px-4 text-center font-bold">
                            {rest <= 0.009 ? 'Pago' : 'Pendente'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Tabela Completa de Pagamentos da GMG */}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-4 py-3 bg-[#13345B] text-white text-xs font-extrabold uppercase">
                  2. Histórico de Pagamentos Realizados pela GMG ({filteredPagamentosGmg.length})
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200 uppercase text-[10px]">
                      <th className="py-2.5 px-4">Data do Pagamento</th>
                      <th className="py-2.5 px-4">Empresa</th>
                      <th className="py-2.5 px-4">Observação</th>
                      <th className="py-2.5 px-4 text-right">Valor Pago</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPagamentosGmg.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2 px-4 tabular-nums">
                          {formatISODateBR(p.data_pagamento)}
                        </td>
                        <td className="py-2 px-4 font-bold">{selectedEmpresa.nome}</td>
                        <td className="py-2 px-4">{extraMeta[p.id]?.observacao || '—'}</td>
                        <td className="py-2 px-4 text-right font-extrabold text-emerald-700 tabular-nums">
                          {formatBRL(Number(p.valor || 0))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
