/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, MapPin, Search } from 'lucide-react';
import {
  BRAZIL_UF_OPTIONS,
  formatCep,
  lookupBrazilianCep,
  PhysicalAddressFieldsValue,
  sanitizeCepDigits,
} from '../../utils/cepLookup';

interface CepAddressFieldsProps {
  value: PhysicalAddressFieldsValue;
  onChange: (next: PhysicalAddressFieldsValue) => void;
  compact?: boolean;
  showPhysicalNotice?: boolean;
  isDarkMode?: boolean;
}

export function CepAddressFields({
  value,
  onChange,
  compact = false,
  showPhysicalNotice = true,
  isDarkMode = false,
}: CepAddressFieldsProps) {
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupStatus, setLookupStatus] = useState<{
    type: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);
  const lastQueriedCepRef = useRef<string>('');
  const numberInputRef = useRef<HTMLInputElement | null>(null);

  const runCepLookup = async (rawCep: string, currentVal: PhysicalAddressFieldsValue) => {
    const digits = sanitizeCepDigits(rawCep);
    if (digits.length !== 8) return;
    if (lastQueriedCepRef.current === digits && isLookingUp) return;

    lastQueriedCepRef.current = digits;
    setIsLookingUp(true);
    setLookupStatus(null);

    try {
      const result = await lookupBrazilianCep(digits);
      onChange({
        ...currentVal,
        cep: result.cep,
        logradouro: result.logradouro || currentVal.logradouro,
        bairro: result.bairro || currentVal.bairro,
        cidade: result.cidade || currentVal.cidade,
        uf: result.uf || currentVal.uf,
      });

      if (result.incomplete) {
        setLookupStatus({
          type: 'warning',
          message: `CEP encontrado (${result.cidade} - ${result.uf}), mas sem rua/bairro específicos. Complete os campos manualmente e informe o número.`,
        });
      } else {
        setLookupStatus({
          type: 'success',
          message: `Endereço localizado: ${result.logradouro}, ${result.bairro} — ${result.cidade} - ${result.uf}. Informe o número e complemento.`,
        });
        setTimeout(() => numberInputRef.current?.focus(), 60);
      }
    } catch (err: any) {
      setLookupStatus({
        type: 'error',
        message:
          err?.message ||
          'Não foi possível buscar o CEP automaticamente. Preencha os campos de endereço manualmente.',
      });
    } finally {
      setIsLookingUp(false);
    }
  };

  const handleCepChange = (raw: string) => {
    const formatted = formatCep(raw);
    const nextVal: PhysicalAddressFieldsValue = {
      ...value,
      cep: formatted,
    };
    onChange(nextVal);
    const digits = sanitizeCepDigits(formatted);
    if (digits.length < 8) {
      lastQueriedCepRef.current = '';
      setLookupStatus(null);
      return;
    }
    if (digits.length === 8 && digits !== lastQueriedCepRef.current) {
      void runCepLookup(digits, nextVal);
    }
  };

  const inputCls = isDarkMode
    ? compact
      ? 'w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:border-[#FE3A18] focus:outline-none'
      : 'w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:border-[#FE3A18] focus:outline-none'
    : compact
    ? 'w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#FE3A18] focus:outline-none'
    : 'w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 focus:bg-white focus:border-[#FE3A18] focus:ring-2 focus:ring-[#FE3A18]/20 focus:outline-none';

  const labelCls = isDarkMode
    ? 'block text-xs font-bold text-slate-300 mb-1'
    : 'block text-xs font-bold text-slate-700 mb-1';

  return (
    <div
      className={`space-y-3 rounded-2xl border p-3.5 sm:p-4 ${
        isDarkMode
          ? 'border-slate-800 bg-slate-950/60'
          : 'border-slate-200 bg-slate-50/70'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className={`flex items-center gap-2 text-xs font-black ${
            isDarkMode ? 'text-white' : 'text-slate-900'
          }`}
        >
          <MapPin className="w-4 h-4 text-[#FE3A18] shrink-0" />
          <span>Endereço Físico do Negócio (via CEP) *</span>
        </div>
        <span
          className={`text-[11px] font-semibold ${
            isDarkMode ? 'text-slate-400' : 'text-slate-500'
          }`}
        >
          Todo o Brasil
        </span>
      </div>

      {showPhysicalNotice && (
        <p
          className={`text-[11px] leading-relaxed ${
            isDarkMode ? 'text-slate-400' : 'text-slate-600'
          }`}
        >
          O Guiaponto conecta clientes a <strong>negócios com endereço físico presencial</strong> (não é destinado a lojas exclusivamente online). Digite o CEP para preencher rua, bairro, cidade e UF automaticamente e gerar a geolocalização correta.
        </p>
      )}

      {/* Row 1: CEP + Buscar button */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
        <div className="sm:col-span-5">
          <label className={labelCls}>
            CEP *
          </label>
          <div className="relative">
            <input
              type="text"
              inputMode="numeric"
              maxLength={9}
              value={value.cep}
              onChange={(e) => handleCepChange(e.target.value)}
              placeholder="00000-000"
              className={`${inputCls} pr-9 font-mono`}
            />
            {isLookingUp && (
              <Loader2 className="w-4 h-4 text-[#FE3A18] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
            )}
          </div>
        </div>

        <div className="sm:col-span-4">
          <button
            type="button"
            disabled={isLookingUp || sanitizeCepDigits(value.cep).length !== 8}
            onClick={() => void runCepLookup(value.cep, value)}
            className={`w-full py-2.5 px-3 rounded-xl disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              isDarkMode
                ? 'bg-[#FE3A18] hover:bg-[#e53314]'
                : 'bg-slate-900 hover:bg-slate-800'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>{isLookingUp ? 'Buscando CEP...' : 'Buscar CEP'}</span>
          </button>
        </div>

        <div className="sm:col-span-3">
          <label className={labelCls}>
            UF *
          </label>
          <select
            required
            value={value.uf}
            onChange={(e) => onChange({ ...value, uf: e.target.value.toUpperCase() })}
            className={`${inputCls} font-bold cursor-pointer`}
          >
            <option value="">UF</option>
            {BRAZIL_UF_OPTIONS.map((ufCode) => (
              <option key={ufCode} value={ufCode}>
                {ufCode}
              </option>
            ))}
          </select>
        </div>
      </div>

      {lookupStatus && (
        <div
          className={`flex items-start gap-2 p-2.5 rounded-xl border text-[11px] font-semibold leading-snug ${
            lookupStatus.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : lookupStatus.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {lookupStatus.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{lookupStatus.message}</span>
        </div>
      )}

      {/* Row 2: Logradouro + Número */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
        <div className="sm:col-span-8">
          <label className={labelCls}>
            Logradouro (Rua / Avenida) *
          </label>
          <input
            type="text"
            required
            value={value.logradouro}
            onChange={(e) => onChange({ ...value, logradouro: e.target.value })}
            placeholder="Ex: Av. Paulista"
            className={inputCls}
          />
        </div>
        <div className="sm:col-span-4">
          <label className={labelCls}>
            Número *
          </label>
          <input
            ref={numberInputRef}
            type="text"
            required
            maxLength={20}
            value={value.numero}
            onChange={(e) => onChange({ ...value, numero: e.target.value })}
            placeholder="Ex: 1500 ou S/N"
            className={inputCls}
          />
        </div>
      </div>

      {/* Row 3: Complemento + Bairro + Cidade */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
        <div className="sm:col-span-4">
          <label className={labelCls}>
            Complemento
          </label>
          <input
            type="text"
            maxLength={80}
            value={value.complemento}
            onChange={(e) => onChange({ ...value, complemento: e.target.value })}
            placeholder="Sala, andar, loja..."
            className={inputCls}
          />
        </div>
        <div className="sm:col-span-4">
          <label className={labelCls}>
            Bairro *
          </label>
          <input
            type="text"
            required
            value={value.bairro}
            onChange={(e) => onChange({ ...value, bairro: e.target.value })}
            placeholder="Ex: Bela Vista"
            className={inputCls}
          />
        </div>
        <div className="sm:col-span-4">
          <label className={labelCls}>
            Cidade *
          </label>
          <input
            type="text"
            required
            value={value.cidade}
            onChange={(e) => onChange({ ...value, cidade: e.target.value })}
            placeholder="Ex: São Paulo"
            className={inputCls}
          />
        </div>
      </div>
    </div>
  );
}
