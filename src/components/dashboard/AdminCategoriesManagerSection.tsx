/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  Check,
  Download,
  Edit3,
  FileSpreadsheet,
  FolderPlus,
  Plus,
  RefreshCw,
  Search,
  Tag,
  X,
} from 'lucide-react';
import {
  createKeywordAsAdmin,
  renameKeywordAsAdmin,
  useCategoriesCatalog,
} from '../../services/categoriesStore';
import { syncCategoriesCatalogToFirestore } from '../../services/firestoreSyncService';
import { downloadKeywordsExcel } from '../../utils/exportKeywordsExcel';

interface AdminCategoriesManagerSectionProps {
  onNotify: (message: string) => void;
}

export function AdminCategoriesManagerSection({
  onNotify,
}: AdminCategoriesManagerSectionProps) {
  const { categories, flatKeywords, totalKeywordsCount, isLoading, refresh } =
    useCategoriesCatalog();

  const [newKeywordName, setNewKeywordName] = useState('');
  const [newKeywordDesc, setNewKeywordDesc] = useState('');
  const [creatingKeyword, setCreatingKeyword] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [savingEditKey, setSavingEditKey] = useState<string | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [syncingBase, setSyncingBase] = useState(false);

  const filteredKeywords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return flatKeywords;
    return flatKeywords.filter(
      (kw) =>
        kw.name.toLowerCase().includes(q) ||
        (kw.shortDescription || '').toLowerCase().includes(q)
    );
  }, [flatKeywords, searchQuery]);

  const handleCreateKeyword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeywordName.trim()) return;
    setErrorMsg(null);
    setCreatingKeyword(true);
    try {
      const created = await createKeywordAsAdmin({
        name: newKeywordName.trim(),
        shortDescription: newKeywordDesc.trim() || undefined,
      });
      setNewKeywordName('');
      setNewKeywordDesc('');
      onNotify(
        `Palavra-chave "${created.name}" adicionada ao catálogo único (${totalKeywordsCount + 1} palavras-chave) e liberada imediatamente na busca, cadastro e edição!`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao adicionar palavra-chave.');
    } finally {
      setCreatingKeyword(false);
    }
  };

  const handleSaveKeywordRename = async (
    parentCategoryId: string,
    subcategoryId: string
  ) => {
    if (!editingValue.trim()) return;
    const key = `${parentCategoryId}:${subcategoryId}`;
    setErrorMsg(null);
    setSavingEditKey(key);
    try {
      await renameKeywordAsAdmin({
        parentCategoryId,
        subcategoryId,
        newName: editingValue.trim(),
      });
      setEditingKey(null);
      onNotify(
        `Palavra-chave renomeada para "${editingValue.trim()}" mantendo todas as URLs e vínculos existentes.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao renomear palavra-chave.');
    } finally {
      setSavingEditKey(null);
    }
  };

  const handleSyncBaseline = async () => {
    setSyncingBase(true);
    setErrorMsg(null);
    try {
      const res = await syncCategoriesCatalogToFirestore();
      await refresh();
      onNotify(
        `Catálogo único sincronizado no Firestore (${res.subcategoriesWritten} palavras-chave ativas).`
      );
    } catch (err: any) {
      setErrorMsg(
        err?.message || 'Não foi possível sincronizar o catálogo de palavras-chave no Firestore.'
      );
    } finally {
      setSyncingBase(false);
    }
  };

  const handleExportExcel = () => {
    try {
      downloadKeywordsExcel({
        keywords: flatKeywords,
        categories,
      });
      onNotify(
        `Planilha Excel exportada com ${flatKeywords.length} palavras-chave!`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao gerar arquivo Excel (.xlsx).');
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip — Flat 562+ Keyword Catalog */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Palavras-chave Ativas no Catálogo</span>
            <Tag className="w-4 h-4 text-[#FE3A18]" />
          </div>
          <div className="text-3xl font-black text-slate-900 mt-2 font-mono tabular-nums">
            {totalKeywordsCount}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Lista única sem pré-requisito de categoria — usada no cadastro, edição e busca pública
          </div>
        </div>

        <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs flex flex-col justify-between gap-2">
          <div className="text-xs font-bold text-slate-500">
            Sincronização Firestore &amp; Exportação
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void refresh()}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Recarregar</span>
            </button>
            <button
              type="button"
              disabled={syncingBase}
              onClick={() => void handleSyncBaseline()}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#FE3A18]" />
              <span>{syncingBase ? 'Sincronizando...' : 'Publicar Base'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Exportar Excel (.xlsx)</span>
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-rose-600 hover:text-rose-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Single Flat Keyword Creation Form */}
      <form
        onSubmit={handleCreateKeyword}
        className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 space-y-4"
      >
        <div>
          <span className="text-[10px] font-black uppercase tracking-wider text-[#FE3A18]">
            Nova Palavra-chave do Negócio
          </span>
          <h3 className="text-base font-black text-slate-900 mt-0.5">
            Adicionar Palavra-chave ao Catálogo Único
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Fica disponível imediatamente como opção oficial no cadastro, nos editores e na busca do Guiaponto.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Nome da Palavra-chave *
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={newKeywordName}
              onChange={(e) => setNewKeywordName(e.target.value)}
              placeholder="Ex: Energia Solar Residencial"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#FE3A18] focus:outline-none"
            />
          </div>

          <div className="md:col-span-5">
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Descrição curta (opcional)
            </label>
            <input
              type="text"
              maxLength={220}
              value={newKeywordDesc}
              onChange={(e) => setNewKeywordDesc(e.target.value)}
              placeholder="Ex: Instalação e manutenção de painéis fotovoltaicos"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#FE3A18] focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={creatingKeyword}
              className="w-full py-2.5 px-4 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] disabled:opacity-60 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{creatingKeyword ? 'Salvando...' : 'Adicionar'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Flat Keyword Catalog Directory & Inline Rename */}
      <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="p-4 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-slate-900">
              Catálogo Completo de Palavras-chave ({filteredKeywords.length}
              {searchQuery.trim() ? ` de ${totalKeywordsCount}` : ''})
            </h3>
            <p className="text-xs text-slate-500">
              Renomear uma palavra-chave preserva os vínculos e os links amigáveis dos negócios já cadastrados.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filtrar palavra-chave..."
                className="w-full pl-10 pr-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs focus:bg-white focus:border-[#FE3A18] focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handleExportExcel}
              className="px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Baixar Excel ({totalKeywordsCount})</span>
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6">
          {filteredKeywords.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">
              Nenhuma palavra-chave encontrada para &ldquo;{searchQuery}&rdquo;.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {filteredKeywords.map((kw) => {
                const key = `${kw.parentCategoryId}:${kw.id}`;
                const isEditing = editingKey === key;
                return (
                  <div
                    key={key}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2"
                  >
                    {isEditing ? (
                      <div className="flex items-center gap-1.5 w-full">
                        <input
                          type="text"
                          value={editingValue}
                          onChange={(e) => setEditingValue(e.target.value)}
                          className="flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-white border border-[#FE3A18] text-xs font-semibold text-slate-900 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={savingEditKey === key}
                          onClick={() =>
                            void handleSaveKeywordRename(kw.parentCategoryId, kw.id)
                          }
                          className="p-1.5 rounded-lg bg-emerald-600 text-white cursor-pointer"
                          title="Salvar"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingKey(null)}
                          className="p-1.5 rounded-lg bg-slate-200 text-slate-700 cursor-pointer"
                          title="Cancelar"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <span className="block text-xs font-bold text-slate-800 truncate">
                            {kw.name}
                          </span>
                          {kw.shortDescription && (
                            <span className="block text-[11px] text-slate-500 truncate mt-0.5">
                              {kw.shortDescription}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingKey(key);
                            setEditingValue(kw.name);
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-200/70 cursor-pointer shrink-0"
                          title={`Editar ${kw.name}`}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
