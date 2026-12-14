import React, { useEffect, useMemo, useRef, useState } from 'react';
import Pagination from './Pagination';
import {
  Search,
  Building2,
  Truck,
  Phone,
  Settings2,
  Trash2,
  X,
  RefreshCw,
  AlertTriangle,
  CornerDownLeft,
  ArrowUpDown,
  Fuel,
  ShieldAlert,
  Pencil,
  ArrowLeft,
  Save,
  MapPin,
} from 'lucide-react';
import { fetchAllRowsReadOnly, supabase } from '../lib/supabase';
import {
  EmpresaGerenciarView,
  formatBRL,
  formatLitros,
  type BalanceAdjustModalTarget,
} from './EmpresaGerenciarView';
import { CustomSelect, type CustomSelectOption } from './CustomUI';
import {
  ConfirmActionModal,
  TimedUndoToast,
  type PendingConfirmation,
  type UndoNotification,
} from './SafetyConfirmAndUndo';
import type { EmpresaRow, PostoName, VeiculoRow } from '../types/database';

interface ClientesVeiculosProps {
  selectedPosto: PostoName;
}

interface CobrancaBalanceRow {
  id: string;
  empresa_id: string;
  valor_total: number | null;
  valor_liquido: number | null;
  valor_pago: number | null;
  status: string;
}

type BalanceAdjustType = 'debito' | 'credito';

const POSTO_OPTIONS: CustomSelectOption<PostoName>[] = [
  {
    value: 'Tupaciguara',
    label: 'Tupaciguara',
    description: 'Unidade Matriz — Tupaciguara/MG',
    icon: <MapPin className="w-4 h-4 text-blue-600" />,
  },
  {
    value: 'Rio Verde',
    label: 'Rio Verde',
    description: 'Unidade Filial — Rio Verde/GO',
    icon: <MapPin className="w-4 h-4 text-emerald-600" />,
  },
];

function normalizeText(str: string | null | undefined): string {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export const ClientesVeiculos: React.FC<ClientesVeiculosProps> = ({ selectedPosto }) => {
  const [empresas, setEmpresas] = useState<EmpresaRow[]>([]);
  const [veiculos, setVeiculos] = useState<VeiculoRow[]>([]);
  const [cobrancasPendentes, setCobrancasPendentes] = useState<CobrancaBalanceRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Busca e Autocomplete (controlado por mouse, setas ↑/↓ e Enter)
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [catalogPage, setCatalogPage] = useState(1);
  const [selectedEmpresaIdFilter, setSelectedEmpresaIdFilter] = useState<string | null>(null);
  const [autocompleteOpen, setAutocompleteOpen] = useState<boolean>(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(0);

  // Sub-aba de Gerenciamento da Empresa dentro de Clientes & Veículos
  const [managingEmpresaId, setManagingEmpresaId] = useState<string | null>(null);

  // Pop-up (Modal) de Edição Cadastral ao clicar no Lápis ao lado do nome
  const [editModalOpen, setEditModalOpen] = useState<boolean>(false);
  const [formNome, setFormNome] = useState<string>('');
  const [formCnpj, setFormCnpj] = useState<string>('');
  const [formTelefone, setFormTelefone] = useState<string>('');
  const [formApelidos, setFormApelidos] = useState<string>('');
  const [formPosto, setFormPosto] = useState<PostoName>('Tupaciguara');
  const [editError, setEditError] = useState<string | null>(null);

  // Pop-up (Modal) de Ajustar Débito Atual (Fiado), Crédito Disponível (R$) ou Crédito em Litros (S10, S500, Arla)
  const [adjustModalType, setAdjustModalType] = useState<BalanceAdjustModalTarget | null>(null);
  const [adjustValueInput, setAdjustValueInput] = useState<string>('');
  const [adjustLitrosS10Input, setAdjustLitrosS10Input] = useState<string>('');
  const [adjustLitrosS500Input, setAdjustLitrosS500Input] = useState<string>('');
  const [adjustLitrosArlaInput, setAdjustLitrosArlaInput] = useState<string>('');
  const [adjustError, setAdjustError] = useState<string | null>(null);

  // Modal de Exclusão Protegida de Empresa
  const [deletingEmpresa, setDeletingEmpresa] = useState<EmpresaRow | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState<string>('');
  const [deleteLoading, setDeleteLoading] = useState<boolean>(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Sistema Global de Confirmação por Pop-up + Notificação Temporizada 5s com Reverter e X
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const [confirmExecuting, setConfirmExecuting] = useState<boolean>(false);
  const [undoToast, setUndoToast] = useState<UndoNotification | null>(null);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const suggestionRefs = useRef<(HTMLDivElement | null)[]>([]);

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
      setError(err?.message || 'Erro ao executar a operação confirmada.');
      setPendingConfirmation(null);
    } finally {
      setConfirmExecuting(false);
    }
  };

  const loadCatalogData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [empRows, veicRows, cobRows] = await Promise.all([
        fetchAllRowsReadOnly<EmpresaRow>(
          'empresas',
          'id,nome,contato_whatsapp,cnpj,created_at,credito,debito,credito_litros_s10,credito_litros_s500,credito_litros_arla,data_ultima_cobranca,posto,apelidos',
          (q) => q.order('nome', { ascending: true })
        ),
        fetchAllRowsReadOnly<VeiculoRow>(
          'veiculos',
          'id,placa,modelo,empresa_id,credito,debito,debito_litros_s10,debito_litros_s500,debito_litros_arla'
        ),
        fetchAllRowsReadOnly<CobrancaBalanceRow>(
          'cobrancas',
          'id,empresa_id,valor_total,valor_liquido,valor_pago,status',
          (q) => q.eq('status', 'Pendente')
        ),
      ]);
      setEmpresas(empRows);
      setVeiculos(veicRows);
      setCobrancasPendentes(cobRows);
    } catch (err: any) {
      setError(err?.message || 'Não foi possível carregar o catálogo de empresas.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalogData();
  }, []);

  useEffect(() => {
    setSelectedEmpresaIdFilter(null);
    setSearchQuery('');
    setAutocompleteOpen(false);
    setManagingEmpresaId(null);
    setEditModalOpen(false);
    setAdjustModalType(null);
  }, [selectedPosto]);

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

  const somaAbastecimentosEmAbertoByEmpresa = useMemo(() => {
    const map = new Map<string, { totalAberto: number; qtdNotasAbertas: number }>();
    for (const c of cobrancasPendentes) {
      if (c.status !== 'Pendente') continue;
      const baseVal = Number(c.valor_liquido ?? c.valor_total ?? 0);
      const pagoVal = Number(c.valor_pago ?? 0);
      const restante = Math.max(0, Number((baseVal - pagoVal).toFixed(2)));
      if (restante <= 0) continue;

      const current = map.get(c.empresa_id) || { totalAberto: 0, qtdNotasAbertas: 0 };
      current.totalAberto = Number((current.totalAberto + restante).toFixed(2));
      current.qtdNotasAbertas += 1;
      map.set(c.empresa_id, current);
    }
    return map;
  }, [cobrancasPendentes]);

  const managingEmpresa = useMemo(() => {
    if (!managingEmpresaId) return null;
    return empresas.find((e) => e.id === managingEmpresaId) || null;
  }, [empresas, managingEmpresaId]);

  const handleOpenGerenciarSubTab = (emp: EmpresaRow) => {
    setManagingEmpresaId(emp.id);
    setEditModalOpen(false);
    setAdjustModalType(null);
    setEditError(null);
  };

  const handleOpenEditPopup = () => {
    if (!managingEmpresa) return;
    setFormNome(managingEmpresa.nome || '');
    setFormCnpj(managingEmpresa.cnpj || '');
    setFormTelefone(managingEmpresa.contato_whatsapp || '');
    setFormApelidos(managingEmpresa.apelidos || '');
    const rawPosto = (managingEmpresa.posto || 'Tupaciguara').trim();
    setFormPosto(rawPosto.toLowerCase() === 'rio verde' ? 'Rio Verde' : 'Tupaciguara');
    setEditError(null);
    setEditModalOpen(true);
  };

  // Solicita Confirmação antes de Salvar Edição Cadastral da Empresa + Reversão 5s
  const handleSaveEmpresaChanges = (e: React.FormEvent) => {
    e.preventDefault();
    if (!managingEmpresa) return;

    const cleanNome = formNome.trim();
    if (!cleanNome) {
      setEditError('O nome da empresa não pode ficar vazio.');
      return;
    }

    const previousSnapshot = {
      nome: managingEmpresa.nome,
      cnpj: managingEmpresa.cnpj,
      contato_whatsapp: managingEmpresa.contato_whatsapp,
      apelidos: managingEmpresa.apelidos,
      posto: managingEmpresa.posto,
    };

    const payload = {
      nome: cleanNome,
      cnpj: formCnpj.trim() || null,
      contato_whatsapp: formTelefone.trim() || null,
      apelidos: formApelidos.trim() || null,
      posto: formPosto,
    };

    const targetId = managingEmpresa.id;

    setPendingConfirmation({
      title: 'Confirmar Edição da Empresa?',
      description: `Você está prestes a alterar os dados cadastrais da empresa "${previousSnapshot.nome}" para Nome: "${payload.nome}" (Posto: ${payload.posto}). Deseja confirmar?`,
      confirmLabel: 'Confirmar Edição',
      variant: 'edit',
      onConfirm: async () => {
        const { error: updateErr } = await supabase
          .from('empresas')
          .update(payload)
          .eq('id', targetId);

        if (updateErr) {
          setEditError(updateErr.message || 'Erro ao salvar alterações da empresa.');
          throw updateErr;
        }

        setEmpresas((prev) =>
          prev
            .map((item) => (item.id === targetId ? { ...item, ...payload } : item))
            .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
        );

        setEditModalOpen(false);
        triggerUndoNotification(
          `Dados da empresa "${cleanNome}" atualizados!`,
          async () => {
            const { error: revErr } = await supabase
              .from('empresas')
              .update(previousSnapshot)
              .eq('id', targetId);
            if (revErr) throw revErr;

            setEmpresas((prev) =>
              prev
                .map((item) =>
                  item.id === targetId ? { ...item, ...previousSnapshot } : item
                )
                .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
            );
          }
        );
      },
    });
  };

  const handleOpenAdjustModal = (type: BalanceAdjustModalTarget) => {
    if (!managingEmpresa) return;
    setAdjustError(null);
    if (type === 'debito' || type === 'credito') {
      const currentVal =
        type === 'debito'
          ? Number(managingEmpresa.debito || 0)
          : Number(managingEmpresa.credito || 0);
      setAdjustValueInput(currentVal.toFixed(2).replace('.', ','));
    } else {
      setAdjustLitrosS10Input(
        Number(managingEmpresa.credito_litros_s10 || 0)
          .toFixed(2)
          .replace('.', ',')
      );
      setAdjustLitrosS500Input(
        Number(managingEmpresa.credito_litros_s500 || 0)
          .toFixed(2)
          .replace('.', ',')
      );
      setAdjustLitrosArlaInput(
        Number(managingEmpresa.credito_litros_arla || 0)
          .toFixed(2)
          .replace('.', ',')
      );
    }
    setAdjustModalType(type);
  };

  // Solicita Confirmação antes de Salvar Ajuste de Débito, Crédito (R$) ou Crédito em Litros (S10, S500, Arla) + Reversão 5s
  const handleSaveBalanceAdjust = (e: React.FormEvent) => {
    e.preventDefault();
    if (!managingEmpresa || !adjustModalType) return;

    const currentType = adjustModalType;
    const targetId = managingEmpresa.id;

    // Caso 1: Ajuste em Litros (S10, S500 e/ou Arla)
    if (currentType.startsWith('litros_')) {
      const parseLitros = (raw: string) =>
        Number(raw.replace(/\./g, '').replace(',', '.').trim());

      const newS10 = parseLitros(adjustLitrosS10Input);
      const newS500 = parseLitros(adjustLitrosS500Input);
      const newArla = parseLitros(adjustLitrosArlaInput);

      if (
        Number.isNaN(newS10) ||
        newS10 < 0 ||
        Number.isNaN(newS500) ||
        newS500 < 0 ||
        Number.isNaN(newArla) ||
        newArla < 0
      ) {
        setAdjustError('Informe quantidades de litros válidas maiores ou iguais a zero.');
        return;
      }

      const finalS10 = Number(newS10.toFixed(2));
      const finalS500 = Number(newS500.toFixed(2));
      const finalArla = Number(newArla.toFixed(2));

      const prevLitrosSnapshot = {
        credito_litros_s10: Number(managingEmpresa.credito_litros_s10 || 0),
        credito_litros_s500: Number(managingEmpresa.credito_litros_s500 || 0),
        credito_litros_arla: Number(managingEmpresa.credito_litros_arla || 0),
      };

      const nextLitrosPatch = {
        credito_litros_s10: finalS10,
        credito_litros_s500: finalS500,
        credito_litros_arla: finalArla,
      };

      setPendingConfirmation({
        title: 'Confirmar Ajuste de Crédito em Litros?',
        description: `Os créditos em litros da empresa "${
          managingEmpresa.nome
        }" serão ajustados para: S10 = ${formatLitros(finalS10)} L | S500 = ${formatLitros(
          finalS500
        )} L | Arla = ${formatLitros(finalArla)} L. Deseja confirmar?`,
        confirmLabel: 'Confirmar Ajuste de Litros',
        variant: 'edit',
        onConfirm: async () => {
          const { error: upErr } = await supabase
            .from('empresas')
            .update(nextLitrosPatch)
            .eq('id', targetId);

          if (upErr) {
            setAdjustError(upErr.message || 'Erro ao ajustar créditos em litros.');
            throw upErr;
          }

          const insertedHistIds: string[] = [];
          const histRowsToInsert: {
            empresa_id: string;
            tipo: string;
            combustivel: string;
            quantidade: number;
          }[] = [];

          if (finalS10 !== prevLitrosSnapshot.credito_litros_s10) {
            histRowsToInsert.push({
              empresa_id: targetId,
              tipo: 'Credito_Litros',
              combustivel: 'S10',
              quantidade: finalS10,
            });
          }
          if (finalS500 !== prevLitrosSnapshot.credito_litros_s500) {
            histRowsToInsert.push({
              empresa_id: targetId,
              tipo: 'Credito_Litros',
              combustivel: 'S500',
              quantidade: finalS500,
            });
          }
          if (finalArla !== prevLitrosSnapshot.credito_litros_arla) {
            histRowsToInsert.push({
              empresa_id: targetId,
              tipo: 'Credito_Litros',
              combustivel: 'Arla',
              quantidade: finalArla,
            });
          }

          if (histRowsToInsert.length > 0) {
            const { data: insertedHist } = await supabase
              .from('historico_ajustes')
              .insert(histRowsToInsert)
              .select('id');
            if (Array.isArray(insertedHist)) {
              for (const row of insertedHist) {
                if (row?.id) insertedHistIds.push(row.id);
              }
            }
          }

          setEmpresas((prev) =>
            prev.map((item) =>
              item.id === targetId ? { ...item, ...nextLitrosPatch } : item
            )
          );

          setAdjustModalType(null);
          triggerUndoNotification(
            `Créditos em litros atualizados (S10: ${formatLitros(finalS10)}L, S500: ${formatLitros(
              finalS500
            )}L, Arla: ${formatLitros(finalArla)}L).`,
            async () => {
              const { error: revErr } = await supabase
                .from('empresas')
                .update(prevLitrosSnapshot)
                .eq('id', targetId);
              if (revErr) throw revErr;

              if (insertedHistIds.length > 0) {
                await supabase
                  .from('historico_ajustes')
                  .delete()
                  .in('id', insertedHistIds);
              }

              setEmpresas((prev) =>
                prev.map((item) =>
                  item.id === targetId ? { ...item, ...prevLitrosSnapshot } : item
                )
              );
            }
          );
        },
      });
      return;
    }

    // Caso 2: Ajuste em Reais (Débito ou Crédito R$)
    const normalized = adjustValueInput.replace(/\./g, '').replace(',', '.').trim();
    const parsed = Number(normalized);

    if (Number.isNaN(parsed) || parsed < 0) {
      setAdjustError('Informe um valor numérico válido maior ou igual a zero.');
      return;
    }

    const finalValue = Number(parsed.toFixed(2));
    const previousValue =
      currentType === 'debito'
        ? Number(managingEmpresa.debito || 0)
        : Number(managingEmpresa.credito || 0);
    const label =
      currentType === 'debito' ? 'Débito Atual (Fiado)' : 'Crédito Disponível (Reais)';

    setPendingConfirmation({
      title: `Confirmar Ajuste de ${label}?`,
      description: `O valor de ${label} da empresa "${
        managingEmpresa.nome
      }" será alterado de ${formatBRL(previousValue)} para ${formatBRL(
        finalValue
      )}. Deseja confirmar?`,
      confirmLabel: 'Confirmar Ajuste',
      variant: 'edit',
      onConfirm: async () => {
        const updateColumn =
          currentType === 'debito' ? { debito: finalValue } : { credito: finalValue };

        const { error: upErr } = await supabase
          .from('empresas')
          .update(updateColumn)
          .eq('id', targetId);

        if (upErr) {
          setAdjustError(upErr.message || 'Erro ao ajustar saldo da empresa.');
          throw upErr;
        }

        const { data: insertedHist } = await supabase
          .from('historico_ajustes')
          .insert({
            empresa_id: targetId,
            tipo: currentType === 'debito' ? 'Debito' : 'Credito_Reais',
            combustivel: null,
            quantidade: finalValue,
          })
          .select('id')
          .single();

        setEmpresas((prev) =>
          prev.map((item) =>
            item.id === targetId ? { ...item, ...updateColumn } : item
          )
        );

        setAdjustModalType(null);
        triggerUndoNotification(
          `${label} ajustado para ${formatBRL(finalValue)}.`,
          async () => {
            const revertColumn =
              currentType === 'debito'
                ? { debito: previousValue }
                : { credito: previousValue };
            const { error: revErr } = await supabase
              .from('empresas')
              .update(revertColumn)
              .eq('id', targetId);
            if (revErr) throw revErr;

            if (insertedHist?.id) {
              await supabase
                .from('historico_ajustes')
                .delete()
                .eq('id', insertedHist.id);
            }

            setEmpresas((prev) =>
              prev.map((item) =>
                item.id === targetId ? { ...item, ...revertColumn } : item
              )
            );
          }
        );
      },
    });
  };

  const veiculosByEmpresa = useMemo(() => {
    const map = new Map<string, VeiculoRow[]>();
    for (const v of veiculos) {
      const list = map.get(v.empresa_id) || [];
      list.push(v);
      map.set(v.empresa_id, list);
    }
    return map;
  }, [veiculos]);

  const empresasDoPosto = useMemo(() => {
    return empresas
      .filter((emp) => {
        const empPosto = (emp.posto || 'Tupaciguara').trim();
        return empPosto.toLowerCase() === selectedPosto.toLowerCase();
      })
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [empresas, selectedPosto]);

  const matchingEmpresas = useMemo(() => {
    const q = normalizeText(searchQuery);
    if (!q) return empresasDoPosto;

    return empresasDoPosto.filter((emp) => {
      const nomeNorm = normalizeText(emp.nome);
      const apelidosNorm = normalizeText(emp.apelidos);
      const cnpjNorm = normalizeText(emp.cnpj);
      const whatsNorm = normalizeText(emp.contato_whatsapp);
      const empVeiculos = veiculosByEmpresa.get(emp.id) || [];
      const hasMatchingPlaca = empVeiculos.some(
        (v) => normalizeText(v.placa).includes(q) || normalizeText(v.modelo).includes(q)
      );

      return (
        nomeNorm.includes(q) ||
        apelidosNorm.includes(q) ||
        cnpjNorm.includes(q) ||
        whatsNorm.includes(q) ||
        hasMatchingPlaca
      );
    });
  }, [empresasDoPosto, searchQuery, veiculosByEmpresa]);

  const displayedEmpresas = useMemo(() => {
    if (selectedEmpresaIdFilter) {
      const exact = empresasDoPosto.filter((e) => e.id === selectedEmpresaIdFilter);
      if (exact.length > 0) return exact;
    }
    return matchingEmpresas;
  }, [empresasDoPosto, matchingEmpresas, selectedEmpresaIdFilter]);
  useEffect(() => { setCatalogPage(1); }, [selectedPosto, searchQuery, selectedEmpresaIdFilter]);
  const safeCatalogPage = Math.min(catalogPage, Math.max(1, Math.ceil(displayedEmpresas.length / 20)));
  const pageEmpresas = displayedEmpresas.slice((safeCatalogPage - 1) * 20, safeCatalogPage * 20);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [searchQuery, selectedPosto]);

  useEffect(() => {
    if (!autocompleteOpen) return;
    const el = suggestionRefs.current[highlightedIndex];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex, autocompleteOpen]);

  const handleSelectSuggestion = (empresa: EmpresaRow) => {
    setSearchQuery(empresa.nome);
    setSelectedEmpresaIdFilter(empresa.id);
    setAutocompleteOpen(false);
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
        handleSelectSuggestion(matchingEmpresas[highlightedIndex]);
      } else if (matchingEmpresas.length === 1) {
        handleSelectSuggestion(matchingEmpresas[0]);
      }
    } else if (e.key === 'Escape') {
      setAutocompleteOpen(false);
    }
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    setSelectedEmpresaIdFilter(null);
    setAutocompleteOpen(false);
    searchInputRef.current?.focus();
  };

  const handleOpenDeleteModal = (empresa: EmpresaRow) => {
    setDeletingEmpresa(empresa);
    setDeleteConfirmText('');
    setDeleteError(null);
  };

  const handleConfirmDelete = async () => {
    if (!deletingEmpresa) return;
    if (deleteConfirmText.trim().toUpperCase() !== deletingEmpresa.nome.trim().toUpperCase()) {
      setDeleteError('Digite exatamente o nome da empresa para confirmar a exclusão.');
      return;
    }

    const empresaSnapshot = { ...deletingEmpresa };
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      const { error: delErr } = await supabase
        .from('empresas')
        .delete()
        .eq('id', empresaSnapshot.id);

      if (delErr) {
        if (delErr.code === '23503') {
          setDeleteError(
            'Proteção de Dados Ativa: Esta empresa possui cobranças, pagamentos ou veículos vinculados no histórico e não pode ser apagada diretamente sem antes remover seus vínculos.'
          );
        } else {
          setDeleteError(delErr.message || 'Erro ao excluir empresa.');
        }
        return;
      }

      setEmpresas((prev) => prev.filter((e) => e.id !== empresaSnapshot.id));
      if (selectedEmpresaIdFilter === empresaSnapshot.id) {
        setSelectedEmpresaIdFilter(null);
        setSearchQuery('');
      }
      if (managingEmpresaId === empresaSnapshot.id) {
        setManagingEmpresaId(null);
      }
      setDeletingEmpresa(null);

      triggerUndoNotification(
        `Empresa "${empresaSnapshot.nome}" excluída.`,
        async () => {
          const { error: insErr } = await supabase
            .from('empresas')
            .insert(empresaSnapshot);
          if (insErr) throw insErr;

          setEmpresas((prev) =>
            [...prev, empresaSnapshot].sort((a, b) =>
              a.nome.localeCompare(b.nome, 'pt-BR')
            )
          );
        }
      );
    } catch (err: any) {
      setDeleteError(err?.message || 'Erro inesperado ao tentar excluir a empresa.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const openFuelingsInfo = managingEmpresa
    ? somaAbastecimentosEmAbertoByEmpresa.get(managingEmpresa.id) || {
        totalAberto: 0,
        qtdNotasAbertas: 0,
      }
    : { totalAberto: 0, qtdNotasAbertas: 0 };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Pop-up de Confirmação Global para qualquer Edição ou Exclusão */}
      <ConfirmActionModal
        confirmation={pendingConfirmation}
        loading={confirmExecuting}
        onCancel={() => {
          if (!confirmExecuting) setPendingConfirmation(null);
        }}
        onExecute={handleExecutePendingConfirmation}
      />

      {/* Notificação Temporizada de 5 Segundos com Botão Reverter e X */}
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

      {/* Barra Superior de Sub-Abas dentro de Clientes & Veículos */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setManagingEmpresaId(null);
              setEditModalOpen(false);
              setAdjustModalType(null);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
              !managingEmpresa
                ? 'bg-[#1D63FF] text-white shadow-xs'
                : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <Building2 className="w-4 h-4" />
            Catálogo de Empresas ({empresasDoPosto.length})
          </button>

          {managingEmpresa && (
            <div className="flex items-center gap-1.5">
              <span className="text-slate-300 font-bold">/</span>
              <div className="px-4 py-2 rounded-xl bg-[#0B1120] text-white text-xs font-bold flex items-center gap-2 shadow-xs">
                <Settings2 className="w-4 h-4 text-blue-400" />
                <span>Gerenciar: {managingEmpresa.nome}</span>
                <button
                  type="button"
                  onClick={() => {
                    setManagingEmpresaId(null);
                    setEditModalOpen(false);
                    setAdjustModalType(null);
                  }}
                  title="Fechar sub-aba de gerenciamento"
                  className="ml-1 p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {managingEmpresa ? (
          <button
            type="button"
            onClick={() => {
              setManagingEmpresaId(null);
              setEditModalOpen(false);
              setAdjustModalType(null);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Voltar ao Catálogo
          </button>
        ) : (
          <button
            type="button"
            onClick={loadCatalogData}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-2xs transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
            Atualizar Catálogo
          </button>
        )}
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2.5">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* =====================================================================
          SUB-ABA: GERENCIAR EMPRESA
         ===================================================================== */}
      {managingEmpresa ? (
        <>
          <EmpresaGerenciarView
            empresa={managingEmpresa}
            veiculosEmpresa={veiculosByEmpresa.get(managingEmpresa.id) || []}
            onEmpresaUpdated={(updatedEmp) => {
              setEmpresas((prev) =>
                prev.map((item) => (item.id === updatedEmp.id ? updatedEmp : item))
              );
            }}
            onVeiculoUpdated={(updatedVeic) => {
              setVeiculos((prev) => {
                const exists = prev.some((v) => v.id === updatedVeic.id);
                if (exists) {
                  return prev.map((v) => (v.id === updatedVeic.id ? updatedVeic : v));
                }
                return [...prev, updatedVeic];
              });
            }}
            onOpenEditEmpresaPopup={handleOpenEditPopup}
            onOpenAdjustBalanceModal={handleOpenAdjustModal}
            onRequestConfirmation={(conf) => setPendingConfirmation(conf)}
            onTriggerUndoNotification={triggerUndoNotification}
          />

          {/* Pop-up para Ajustar Débito Atual (Fiado), Crédito Disponível (R$) ou Crédito em Litros (S10, S500, Arla) */}
          {adjustModalType && (
            <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
                <div
                  className={`px-6 py-4 text-white flex items-center justify-between ${
                    adjustModalType === 'debito'
                      ? 'bg-red-700'
                      : adjustModalType === 'credito'
                      ? 'bg-emerald-700'
                      : 'bg-[#0B1120]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Pencil className="w-4 h-4" />
                    <h3 className="text-base font-extrabold tracking-tight">
                      {adjustModalType === 'debito'
                        ? 'Ajustar Débito Atual (Fiado)'
                        : adjustModalType === 'credito'
                        ? 'Ajustar Crédito Disponível (Reais)'
                        : 'Ajustar Crédito em Litros (S10, S500 e Arla)'}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAdjustModalType(null)}
                    className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-black/20 transition cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <form onSubmit={handleSaveBalanceAdjust} className="p-6 space-y-4">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {adjustModalType === 'debito'
                      ? 'Defina o valor atualizado do Débito Atual (Fiado) ou sincronize com a somatória exata dos abastecimentos em aberto.'
                      : adjustModalType === 'credito'
                      ? 'Defina o valor de Crédito Disponível em Reais (em haver) que ficará salvo para abater automaticamente dos abastecimentos futuros.'
                      : 'Defina os saldos de Crédito em Litros disponíveis para a empresa (Diesel S10, Diesel S500 e Arla 32).'}
                  </p>

                  {adjustError && (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{adjustError}</span>
                    </div>
                  )}

                  {adjustModalType.startsWith('litros_') ? (
                    <div className="space-y-3.5">
                      <div>
                        <label className="block text-xs font-bold text-blue-900 mb-1 flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-700 text-[10px] font-extrabold">
                            S10
                          </span>
                          Crédito Diesel S10 (Litros)
                        </label>
                        <input
                          type="text"
                          required
                          autoFocus={
                            adjustModalType === 'litros_s10' ||
                            adjustModalType === 'litros_all'
                          }
                          value={adjustLitrosS10Input}
                          onChange={(e) => setAdjustLitrosS10Input(e.target.value)}
                          placeholder="0,00"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-extrabold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-amber-900 mb-1 flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-extrabold">
                            S500
                          </span>
                          Crédito Diesel S500 (Litros)
                        </label>
                        <input
                          type="text"
                          required
                          autoFocus={adjustModalType === 'litros_s500'}
                          value={adjustLitrosS500Input}
                          onChange={(e) => setAdjustLitrosS500Input(e.target.value)}
                          placeholder="0,00"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-extrabold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-purple-900 mb-1 flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-700 text-[10px] font-extrabold">
                            ARLA
                          </span>
                          Crédito Arla 32 (Litros)
                        </label>
                        <input
                          type="text"
                          required
                          autoFocus={adjustModalType === 'litros_arla'}
                          value={adjustLitrosArlaInput}
                          onChange={(e) => setAdjustLitrosArlaInput(e.target.value)}
                          placeholder="0,00"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-extrabold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-purple-600"
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Novo Valor (R$)
                        </label>
                        <input
                          type="text"
                          required
                          autoFocus
                          value={adjustValueInput}
                          onChange={(e) => setAdjustValueInput(e.target.value)}
                          placeholder="0,00"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-base font-extrabold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>

                      {adjustModalType === 'debito' && (
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2 text-xs">
                          <span className="text-slate-600">
                            Somatória dos abastecimentos em aberto:{' '}
                            <strong className="text-slate-900">
                              {formatBRL(openFuelingsInfo.totalAberto)}
                            </strong>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setAdjustValueInput(
                                openFuelingsInfo.totalAberto.toFixed(2).replace('.', ',')
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 font-bold transition cursor-pointer shrink-0"
                          >
                            Usar somatória
                          </button>
                        </div>
                      )}
                    </>
                  )}

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={() => setAdjustModalType(null)}
                      className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white text-xs font-bold shadow-xs transition cursor-pointer ${
                        adjustModalType === 'debito'
                          ? 'bg-red-600 hover:bg-red-700'
                          : adjustModalType === 'credito'
                          ? 'bg-emerald-600 hover:bg-emerald-700'
                          : 'bg-[#1D63FF] hover:bg-blue-700'
                      }`}
                    >
                      <Save className="w-4 h-4" />
                      Salvar Ajuste
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Pop-up para Alterar os Dados Cadastrais da Empresa ao Clicar no Lápis */}
          {editModalOpen && (
            <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden">
                <div className="px-6 py-4 bg-[#0B1120] text-white flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Pencil className="w-4 h-4 text-blue-400" />
                    <h3 className="text-base font-extrabold tracking-tight">
                      Alterar Dados da Empresa
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditModalOpen(false)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <form onSubmit={handleSaveEmpresaChanges} className="p-6 space-y-4">
                  {editError && (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{editError}</span>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Nome da Empresa
                    </label>
                    <input
                      type="text"
                      required
                      value={formNome}
                      onChange={(e) => setFormNome(e.target.value)}
                      placeholder="Informe o nome da empresa"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      CNPJ
                    </label>
                    <input
                      type="text"
                      value={formCnpj}
                      onChange={(e) => setFormCnpj(e.target.value)}
                      placeholder="00.000.000/0000-00"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Número de Telefone (WhatsApp)
                    </label>
                    <input
                      type="text"
                      value={formTelefone}
                      onChange={(e) => setFormTelefone(e.target.value)}
                      placeholder="+55 34 90000-0000"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Apelidos
                    </label>
                    <input
                      type="text"
                      value={formApelidos}
                      onChange={(e) => setFormApelidos(e.target.value)}
                      placeholder="Ex: PRIME, TURISVAN PESSOAL"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Posto a que Pertence
                    </label>
                    <CustomSelect
                      value={formPosto}
                      onChange={(val) => setFormPosto(val)}
                      options={POSTO_OPTIONS}
                    />
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={() => setEditModalOpen(false)}
                      className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1D63FF] hover:bg-blue-700 text-white text-xs font-bold shadow-xs transition cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      Salvar Alterações
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </>
      ) : (
        /* =====================================================================
           ABA PRINCIPAL: CATÁLOGO DE EMPRESAS COM BUSCA E AUTOCOMPLETE
           ===================================================================== */
        <>
          <div>
            <h1 className="text-2xl sm:text-[26px] font-extrabold text-slate-900 tracking-tight">
              Catálogo de Empresas ({selectedPosto})
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              {empresasDoPosto.length} empresas cadastradas no posto {selectedPosto}. Pesquise com
              as setas do teclado, Enter ou mouse.
            </p>
          </div>

          <div ref={searchContainerRef} className="relative z-30">
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-2 flex items-center gap-2 focus-within:ring-2 focus-within:ring-blue-600 focus-within:border-blue-600 transition">
              <div className="pl-3 text-slate-400">
                <Search className="w-5 h-5" />
              </div>

              <input
                ref={searchInputRef}
                type="text"
                role="combobox"
                aria-expanded={autocompleteOpen}
                aria-controls="empresas-autocomplete-listbox"
                aria-autocomplete="list"
                value={searchQuery}
                onFocus={() => setAutocompleteOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSelectedEmpresaIdFilter(null);
                  setAutocompleteOpen(true);
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder="Buscar empresa por nome, apelido, CNPJ, WhatsApp ou placa (use ↑ ↓ e Enter)..."
                className="flex-1 py-2 px-1 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none"
              />

              <div className="hidden md:flex items-center gap-1.5 pr-2 text-[11px] text-slate-400 select-none">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 font-semibold border border-slate-200/80">
                  <ArrowUpDown className="w-3 h-3" /> Setas
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 font-semibold border border-slate-200/80">
                  <CornerDownLeft className="w-3 h-3" /> Enter
                </span>
              </div>

              {(searchQuery || selectedEmpresaIdFilter) && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  title="Limpar busca e mostrar todas"
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {autocompleteOpen && !loading && (
              <div
                id="empresas-autocomplete-listbox"
                role="listbox"
                className="absolute left-0 right-0 mt-2 bg-white rounded-2xl border border-slate-200/90 shadow-xl max-h-80 overflow-y-auto py-2 z-40"
              >
                <div className="px-4 py-1.5 border-b border-slate-100 flex items-center justify-between text-[11px] font-semibold text-slate-400">
                  <span>
                    SUGESTÕES ({matchingEmpresas.length} de {empresasDoPosto.length} empresas)
                  </span>
                  <span>Setas ↑↓ para navegar • Enter ou Clique para selecionar</span>
                </div>

                {matchingEmpresas.length === 0 ? (
                  <div className="px-4 py-6 text-center text-sm text-slate-500">
                    Nenhuma empresa encontrada para "{searchQuery}".
                  </div>
                ) : (
                  matchingEmpresas.map((emp, idx) => {
                    const isHighlighted = idx === highlightedIndex;
                    const empVeiculos = veiculosByEmpresa.get(emp.id) || [];
                    const debito = Number(emp.debito || 0);
                    const credito = Number(emp.credito || 0);

                    return (
                      <div
                        key={emp.id}
                        ref={(el) => {
                          suggestionRefs.current[idx] = el;
                        }}
                        role="option"
                        aria-selected={isHighlighted}
                        onMouseEnter={() => setHighlightedIndex(idx)}
                        onClick={() => handleSelectSuggestion(emp)}
                        className={`px-4 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                          isHighlighted
                            ? 'bg-blue-50/90 text-blue-950'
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
                            <span className="font-bold text-sm truncate">{emp.nome}</span>
                            {emp.apelidos && (
                              <span className="text-[11px] text-slate-500 truncate">
                                ({emp.apelidos})
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3 mt-0.5 pl-6 text-xs text-slate-500">
                            <span>{empVeiculos.length} veículo(s)</span>
                            {emp.contato_whatsapp && <span>• {emp.contato_whatsapp}</span>}
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          {debito > 0 && (
                            <span className="text-xs font-bold text-red-600 tabular-nums">
                              Débito: {formatBRL(debito)}
                            </span>
                          )}
                          {credito > 0 && (
                            <span className="text-xs font-bold text-emerald-600 tabular-nums">
                              Crédito: {formatBRL(credito)}
                            </span>
                          )}
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                              isHighlighted
                                ? 'bg-blue-600 text-white'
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

          {selectedEmpresaIdFilter && (
            <div className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs font-medium">
              <span>
                Exibindo empresa selecionada: <strong>{searchQuery}</strong>
              </span>
              <button
                type="button"
                onClick={handleClearSearch}
                className="font-bold text-blue-700 hover:text-blue-900 underline cursor-pointer"
              >
                Mostrar todas as {empresasDoPosto.length} empresas
              </button>
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="h-52 rounded-2xl bg-white border border-slate-200/80 p-5 animate-pulse flex flex-col justify-between"
                >
                  <div className="space-y-2">
                    <div className="h-5 w-2/3 bg-slate-200 rounded-md" />
                    <div className="h-3.5 w-1/2 bg-slate-100 rounded-md" />
                  </div>
                  <div className="h-14 bg-slate-100 rounded-xl" />
                  <div className="flex gap-2">
                    <div className="h-9 flex-1 bg-slate-200 rounded-xl" />
                    <div className="h-9 w-24 bg-slate-100 rounded-xl" />
                  </div>
                </div>
              ))}
            </div>
          ) : displayedEmpresas.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-12 text-center">
              <Building2 className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-slate-800">
                Nenhuma empresa encontrada no catálogo
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Tente buscar por outro nome, apelido ou placa, ou limpe o filtro atual.
              </p>
              {(searchQuery || selectedEmpresaIdFilter) && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  className="mt-4 px-4 py-2 rounded-xl bg-[#1D63FF] text-white text-xs font-bold hover:bg-blue-700 transition cursor-pointer"
                >
                  Mostrar todas as empresas
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {pageEmpresas.map((emp) => {
                const empVeiculos = veiculosByEmpresa.get(emp.id) || [];
                const debito = Number(emp.debito || 0);
                const credito = Number(emp.credito || 0);
                const litS10 = Number(emp.credito_litros_s10 || 0);
                const litS500 = Number(emp.credito_litros_s500 || 0);
                const litArla = Number(emp.credito_litros_arla || 0);
                const hasLitrosCredito = litS10 > 0 || litS500 > 0 || litArla > 0;

                return (
                  <div
                    key={emp.id}
                    className="bg-white rounded-2xl border border-slate-200/90 hover:border-blue-300 shadow-2xs hover:shadow-md transition-all p-5 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3
                            title={emp.nome}
                            className="text-base font-extrabold text-slate-900 truncate"
                          >
                            {emp.nome}
                          </h3>
                          {emp.apelidos && (
                            <p
                              title={emp.apelidos}
                              className="text-[11px] font-medium text-slate-500 truncate mt-0.5"
                            >
                              Apelidos: {emp.apelidos}
                            </p>
                          )}
                        </div>

                        <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold">
                          <Truck className="w-3.5 h-3.5 text-blue-600" />
                          {empVeiculos.length}
                        </span>
                      </div>

                      <div className="mt-2.5 space-y-1 text-xs text-slate-500">
                        {emp.contato_whatsapp ? (
                          <div className="flex items-center gap-1.5">
                            <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{emp.contato_whatsapp}</span>
                          </div>
                        ) : (
                          <div className="text-slate-400 italic text-[11px]">
                            Sem telefone cadastrado
                          </div>
                        )}
                        {emp.cnpj && (
                          <div className="text-[11px] text-slate-500 truncate">
                            CNPJ: {emp.cnpj}
                          </div>
                        )}
                      </div>

                      {empVeiculos.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1">
                          {empVeiculos.slice(0, 4).map((v) => (
                            <span
                              key={v.id}
                              className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 text-[10px] font-bold text-slate-700 tracking-wider"
                            >
                              {v.placa}
                            </span>
                          ))}
                          {empVeiculos.length > 4 && (
                            <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[10px] font-bold text-blue-700">
                              +{empVeiculos.length - 4}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl bg-slate-50 border border-slate-200/60 p-3 space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                            Débito (Fiado)
                          </span>
                          <span
                            className={`text-sm font-extrabold tabular-nums ${
                              debito > 0 ? 'text-red-600' : 'text-slate-700'
                            }`}
                          >
                            {formatBRL(debito)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                            Crédito (R$)
                          </span>
                          <span
                            className={`text-sm font-extrabold tabular-nums ${
                              credito > 0 ? 'text-emerald-600' : 'text-slate-700'
                            }`}
                          >
                            {formatBRL(credito)}
                          </span>
                        </div>
                      </div>

                      {hasLitrosCredito && (
                        <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <Fuel className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          {litS10 > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-bold">
                              S10: {formatLitros(litS10)}L
                            </span>
                          )}
                          {litS500 > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-bold">
                              S500: {formatLitros(litS500)}L
                            </span>
                          )}
                          {litArla > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 font-bold">
                              Arla: {formatLitros(litArla)}L
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => handleOpenGerenciarSubTab(emp)}
                        className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-3.5 rounded-xl bg-[#1D63FF] hover:bg-blue-700 text-white text-xs font-bold shadow-2xs transition cursor-pointer"
                      >
                        <Settings2 className="w-4 h-4" />
                        Gerenciar
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenDeleteModal(emp)}
                        className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 border border-red-200/80 text-xs font-bold transition cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                        Excluir
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <Pagination page={safeCatalogPage} totalItems={displayedEmpresas.length} pageSize={20} onPageChange={setCatalogPage} label="empresas" />
        </>
      )}

      {/* Modal de Confirmação Dupla para Excluir Empresa */}
      {deletingEmpresa && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-red-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="p-6 space-y-4">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    Excluir empresa "{deletingEmpresa.nome}"?
                  </h3>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    Para proteger seus dados contra cliques acidentais, digite o nome{' '}
                    <strong className="text-slate-900">{deletingEmpresa.nome}</strong> abaixo para
                    confirmar a exclusão.
                  </p>
                </div>
              </div>

              {(Number(deletingEmpresa.debito || 0) > 0 ||
                Number(deletingEmpresa.credito || 0) > 0) && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                  <strong>Atenção:</strong> Esta empresa possui saldo registrado (Débito:{' '}
                  {formatBRL(Number(deletingEmpresa.debito || 0))} / Crédito:{' '}
                  {formatBRL(Number(deletingEmpresa.credito || 0))}).
                </div>
              )}

              {deleteError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                  {deleteError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Confirme digitando: {deletingEmpresa.nome}
                </label>
                <input
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder={deletingEmpresa.nome}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>
            </div>

            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeletingEmpresa(null)}
                disabled={deleteLoading}
                className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-100 transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={
                  deleteLoading ||
                  deleteConfirmText.trim().toUpperCase() !==
                    deletingEmpresa.nome.trim().toUpperCase()
                }
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-xs font-bold transition cursor-pointer"
              >
                {deleteLoading ? 'Excluindo...' : 'Confirmar Exclusão'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
