/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import confetti from 'canvas-confetti';
import {
  X,
  CreditCard,
  QrCode,
  FileText,
  Lock,
  CheckCircle2,
  Copy,
  Check,
  RefreshCw,
  ArrowRight,
  Building2,
  User,
  Mail,
  Tag,
  Activity,
  Webhook,
  DollarSign,
  Wallet,
  AlertCircle,
  ExternalLink,
  Clock
} from 'lucide-react';
import { formatCnpj, isValidCnpj } from '../../utils/cnpjValidator';
import { saveSubscriptionToFirestore } from '../../services/firestoreSyncService';
import { useFirebase } from '../../contexts/FirebaseContext';

export interface MercadoPagoGatewayTransaction {
  id: string;
  ownerUid?: string;
  preferenceId: string;
  mpPaymentId: string;
  initPointUrl?: string | null;
  businessName: string;
  customerName: string;
  customerEmail: string;
  cnpj?: string;
  planId: 'premium' | 'enterprise';
  planName: 'Plano Pro' | 'Agência';
  billingCycle: 'annual' | 'monthly';
  paymentMethod: 'pix' | 'card' | 'account_money' | 'boleto';
  amountBrl: number;
  monthlyEquivalentBrl: number;
  discountAppliedPct: number;
  couponCode?: string;
  status: 'approved' | 'in_process' | 'rejected' | 'cancelled';
  receiptNumber: string;
  createdAt: string;
}

export interface MercadoPagoWebhookEventRecord {
  id: string;
  topic: string;
  preferenceId?: string;
  mpPaymentId?: string;
  businessName: string;
  planName: string;
  amountBrl: number;
  paymentMethod: string;
  httpStatus: 200;
  receivedAt: string;
}

export interface MercadoPagoConfigResponse {
  gatewayActive: boolean;
  mode: 'live_api' | 'sandbox_ready' | 'unconfigured';
  sdkVersion: string;
  region: string;
  currency: string;
  supportedMethods: string[];
  webhookEndpoint: string;
  transactions: MercadoPagoGatewayTransaction[];
  webhookEvents: MercadoPagoWebhookEventRecord[];
}

interface MercadoPagoCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPlanId?: 'premium' | 'enterprise';
  initialBillingCycle?: 'annual' | 'monthly';
  defaultBusinessName?: string;
  defaultCustomerName?: string;
  defaultCustomerEmail?: string;
  onSubscriptionCompleted?: (transaction: MercadoPagoGatewayTransaction) => void;
}

export function MercadoPagoCheckoutModal({
  isOpen,
  onClose,
  initialPlanId = 'premium',
  initialBillingCycle = 'annual',
  defaultBusinessName = '',
  defaultCustomerName = '',
  defaultCustomerEmail = '',
  onSubscriptionCompleted
}: MercadoPagoCheckoutModalProps) {
  const { user: firebaseUser, isAuthenticated } = useFirebase();
  const [planId, setPlanId] = useState<'premium' | 'enterprise'>(initialPlanId);
  const [billingCycle, setBillingCycle] = useState<'annual' | 'monthly'>(
    initialBillingCycle
  );
  const [paymentMethod, setPaymentMethod] = useState<
    'pix' | 'card' | 'account_money' | 'boleto'
  >('pix');

  const [businessName, setBusinessName] = useState(defaultBusinessName);
  const [customerName, setCustomerName] = useState(defaultCustomerName);
  const [customerEmail, setCustomerEmail] = useState(defaultCustomerEmail);
  const [cnpj, setCnpj] = useState(() => {
    try {
      const saved = localStorage.getItem('guiaponto_registered_business');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.document && isValidCnpj(parsed.document)) {
          return formatCnpj(parsed.document);
        }
      }
    } catch {
      // ignore storage errors
    }
    return '';
  });
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [couponCode, setCouponCode] = useState('');

  // Card inputs
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvc, setCardCvc] = useState('');
  const [installments, setInstallments] = useState('12');

  const [isProcessing, setIsProcessing] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [completedTx, setCompletedTx] =
    useState<MercadoPagoGatewayTransaction | null>(null);
  const [pixPayload, setPixPayload] = useState<string>('');
  const [boletoLine, setBoletoLine] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    setPlanId(initialPlanId);
  }, [initialPlanId]);

  useEffect(() => {
    setBillingCycle(initialBillingCycle);
  }, [initialBillingCycle]);

  useEffect(() => {
    if (isOpen) {
      setCheckoutError(null);
      try {
        const saved = localStorage.getItem('guiaponto_registered_business');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed?.businessName) setBusinessName(parsed.businessName);
          if (parsed?.ownerName) setCustomerName(parsed.ownerName);
          if (parsed?.email) setCustomerEmail(parsed.email);
          if (parsed?.document && isValidCnpj(parsed.document)) {
            setCnpj(formatCnpj(parsed.document));
          }
        }
      } catch {
        // ignore storage errors
      }
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const baseAmount =
    planId === 'enterprise'
      ? billingCycle === 'annual'
        ? 1788.0
        : 199.0
      : billingCycle === 'annual'
      ? 297.0
      : 49.9;

  const normalizedCoupon = couponCode.trim().toUpperCase();
  const extraDiscountPct =
    normalizedCoupon === 'BRASIL50' || normalizedCoupon === 'PRO50'
      ? 15
      : normalizedCoupon === 'GUIA20' || normalizedCoupon === 'GUIAPONTO15'
      ? 10
      : 0;

  const finalAmount = Number(
    (baseAmount * (1 - extraDiscountPct / 100)).toFixed(2)
  );
  const monthlyEquivalent =
    billingCycle === 'annual'
      ? Number((finalAmount / 12).toFixed(2))
      : finalAmount;

  const handleSubmitCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckoutError(null);

    if (!isAuthenticated || !firebaseUser) {
      setCheckoutError(
        'Faça login com uma conta verificada antes de iniciar o pagamento da assinatura.'
      );
      return;
    }

    if (!isValidCnpj(cnpj)) {
      setCheckoutError(
        'O CNPJ válido da empresa (14 dígitos) é obrigatório para concluir a adesão ao plano de assinatura.'
      );
      return;
    }

    const formattedCnpj = formatCnpj(cnpj);
    setCnpj(formattedCnpj);
    setIsProcessing(true);

    try {
      const idToken = await firebaseUser.getIdToken();
      const res = await fetch('/api/mercadopago/create-preference', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          planId,
          billingCycle,
          paymentMethod,
          businessName,
          customerName,
          customerEmail,
          cnpj: formattedCnpj,
          couponCode: normalizedCoupon
        })
      });

      const data = await res.json();
      if (!res.ok) {
        setCheckoutError(
          data?.error ||
            'Não foi possível processar a adesão ao plano. Verifique os dados informados.'
        );
        return;
      }

      if (data?.transaction) {
        const normalizedTx: MercadoPagoGatewayTransaction = {
          ...data.transaction,
          ownerUid: firebaseUser.uid,
          initPointUrl: data.initPointUrl || data.transaction.initPointUrl || null,
          cnpj: formattedCnpj,
          preferenceId: data.transaction.preferenceId || `pref_${Date.now()}`,
          mpPaymentId: data.transaction.mpPaymentId || `${Date.now()}`
        };

        setCompletedTx(normalizedTx);
        setPixPayload(data.pixCopiaECola || '');
        setBoletoLine(data.boletoLinhaDigitavel || '');

        void saveSubscriptionToFirestore({
          businessName: normalizedTx.businessName,
          customerName: normalizedTx.customerName,
          customerEmail: normalizedTx.customerEmail,
          cnpj: formattedCnpj,
          planId: normalizedTx.planId,
          billingCycle: normalizedTx.billingCycle,
          paymentMethod: normalizedTx.paymentMethod,
          amountBrl: normalizedTx.amountBrl,
          mpPaymentId: normalizedTx.mpPaymentId,
          status: normalizedTx.status === 'approved' ? 'approved' : 'in_process'
        }).catch((err) => {
          console.error('Erro ao salvar assinatura no Firestore:', err);
        });

        if (normalizedTx.status === 'approved') {
          try {
            localStorage.setItem(
              'guiaponto_active_subscription',
              JSON.stringify(normalizedTx)
            );
            window.dispatchEvent(
              new CustomEvent('guiaponto-mercadopago-subscription-updated', {
                detail: normalizedTx
              })
            );
          } catch {
            // ignore storage errors
          }

          confetti({
            particleCount: 75,
            spread: 65,
            origin: { y: 0.6 }
          });

          if (onSubscriptionCompleted) {
            onSubscriptionCompleted(normalizedTx);
          }
        }
      }
    } catch {
      setCheckoutError(
        'Falha de conexão ao validar os dados da assinatura. Tente novamente.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRefreshPaymentStatus = async () => {
    if (!completedTx?.preferenceId || !firebaseUser) return;
    setIsCheckingStatus(true);
    setCheckoutError(null);
    try {
      const idToken = await firebaseUser.getIdToken();
      const res = await fetch(
        `/api/mercadopago/payment-status/${encodeURIComponent(completedTx.preferenceId)}`,
        {
          headers: { Authorization: `Bearer ${idToken}` }
        }
      );
      const data = await res.json();
      if (res.ok && data?.transaction) {
        const updatedTx: MercadoPagoGatewayTransaction = {
          ...data.transaction,
          ownerUid: firebaseUser.uid
        };
        setCompletedTx(updatedTx);
        if (updatedTx.status === 'approved') {
          try {
            localStorage.setItem(
              'guiaponto_active_subscription',
              JSON.stringify(updatedTx)
            );
            window.dispatchEvent(
              new CustomEvent('guiaponto-mercadopago-subscription-updated', {
                detail: updatedTx
              })
            );
          } catch {
            // ignore
          }
          confetti({
            particleCount: 75,
            spread: 65,
            origin: { y: 0.6 }
          });
          if (onSubscriptionCompleted) {
            onSubscriptionCompleted(updatedTx);
          }
        }
      }
    } catch {
      setCheckoutError('Não foi possível consultar o status no momento.');
    } finally {
      setIsCheckingStatus(false);
    }
  };

  const handleCopyCode = (text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2500);
  };

  const handleResetAndClose = () => {
    setCompletedTx(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[95] flex items-start sm:items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-sm overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 12 }}
        className="bg-white rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 w-full max-w-4xl overflow-hidden max-h-[92dvh] my-auto flex flex-col"
      >
        {/* Top Mercado Pago Gateway Header */}
        <div className="bg-slate-950 text-white px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between gap-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl flex items-center justify-center text-white font-black text-sm shadow-lg bg-[#009EE3] shadow-[#009EE3]/30 shrink-0">
              MP
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className="text-[11px] sm:text-xs font-black tracking-wider uppercase text-[#38BDF8]">
                  Mercado Pago Checkout Pro & PIX
                </span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold">
                  TLS 1.3 · BRL
                </span>
              </div>
              <h3 className="text-sm sm:text-lg font-black text-white leading-tight truncate">
                Checkout de Assinatura Guiaponto Brasil
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={handleResetAndClose}
            aria-label="Fechar checkout"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-4 sm:p-8 flex-1">
          {completedTx ? (
            <div className="max-w-xl mx-auto text-center space-y-5 py-4">
              {completedTx.status === 'approved' ? (
                <>
                  <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-inner">
                    <CheckCircle2 className="w-9 h-9" />
                  </div>

                  <div className="space-y-1">
                    <span className="px-3 py-1 rounded-full text-xs font-black uppercase bg-[#009EE3]/15 text-[#009EE3]">
                      Mercado Pago Aprovado • Recibo #{completedTx.receiptNumber}
                    </span>
                    <h4 className="text-2xl font-black text-slate-900 pt-1">
                      {completedTx.planName} Ativado com Sucesso!
                    </h4>
                    <p className="text-xs sm:text-sm text-slate-600">
                      O webhook{' '}
                      <code className="font-mono text-slate-900">
                        payment.updated (approved)
                      </code>{' '}
                      liberou os recursos do plano para{' '}
                      <strong>{completedTx.businessName}</strong>.
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="w-16 h-16 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto shadow-inner">
                    <Clock className="w-9 h-9" />
                  </div>

                  <div className="space-y-1">
                    <span className="px-3 py-1 rounded-full text-xs font-black uppercase bg-amber-100 text-amber-800">
                      Pagamento Pendente • Pedido #{completedTx.receiptNumber}
                    </span>
                    <h4 className="text-2xl font-black text-slate-900 pt-1">
                      Conclua o Pagamento no Mercado Pago
                    </h4>
                    <p className="text-xs sm:text-sm text-slate-600">
                      Sua preferência foi registrada para{' '}
                      <strong>{completedTx.businessName}</strong>. O plano será ativado automaticamente assim que o Mercado Pago confirmar a compensação.
                    </p>
                  </div>

                  {completedTx.initPointUrl && (
                    <a
                      href={completedTx.initPointUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-3.5 px-5 rounded-2xl bg-[#009EE3] hover:bg-[#0089c7] text-white font-black text-sm shadow-lg shadow-[#009EE3]/25 transition-all flex items-center justify-center gap-2"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>Pagar no Ambiente Seguro Mercado Pago</span>
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleRefreshPaymentStatus()}
                    disabled={isCheckingStatus}
                    className="w-full py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isCheckingStatus ? 'animate-spin' : ''}`} />
                    <span>{isCheckingStatus ? 'Consultando Mercado Pago...' : 'Já concluí o pagamento · Verificar Status'}</span>
                  </button>
                </>
              )}

              {/* Transaction Metadata Card */}
              <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 text-left space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="text-slate-500">Gateway Processador:</span>
                  <span className="font-black text-slate-900">
                    Mercado Pago Brasil (MLB)
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="text-slate-500">Preference ID:</span>
                  <span className="font-mono font-bold text-slate-900 break-all">
                    {completedTx.preferenceId}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="text-slate-500">Pagamento MP ID:</span>
                  <span className="font-mono font-bold text-[#009EE3] break-all">
                    {completedTx.mpPaymentId}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="text-slate-500">CNPJ Faturado:</span>
                  <span className="font-mono font-bold text-slate-900">
                    {completedTx.cnpj}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="text-slate-500">Plano & Ciclo:</span>
                  <span className="font-bold text-slate-900">
                    {completedTx.planName} (
                    {completedTx.billingCycle === 'annual' ? 'Anual' : 'Mensal'})
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="text-slate-500">Valor Processado (BRL):</span>
                  <span className="font-mono font-black text-emerald-700 text-sm">
                    R$ {completedTx.amountBrl.toFixed(2).replace('.', ',')} (eq. R${' '}
                    {completedTx.monthlyEquivalentBrl
                      .toFixed(2)
                      .replace('.', ',')}
                    /mês)
                  </span>
                </div>
              </div>

              {/* PIX or Boleto Code if applicable */}
              {completedTx.paymentMethod === 'pix' && pixPayload && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-left space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-black text-emerald-900 flex items-center gap-1.5">
                      <QrCode className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Código PIX Mercado Pago (Copia e Cola)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyCode(pixPayload)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      {copiedCode ? (
                        <>
                          <Check className="w-3 h-3" /> Copiado!
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" /> Copiar PIX
                        </>
                      )}
                    </button>
                  </div>
                  <p className="font-mono text-[10px] text-emerald-800 break-all bg-white p-2.5 rounded-xl border border-emerald-200">
                    {pixPayload}
                  </p>
                </div>
              )}

              {completedTx.paymentMethod === 'boleto' && boletoLine && (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-left space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-black text-amber-900 flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>Linha Digitável Boleto Mercado Pago</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyCode(boletoLine)}
                      className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      {copiedCode ? (
                        <>
                          <Check className="w-3 h-3" /> Copiado!
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" /> Copiar Linha
                        </>
                      )}
                    </button>
                  </div>
                  <p className="font-mono text-xs text-amber-900 break-all bg-white p-2.5 rounded-xl border border-amber-200">
                    {boletoLine}
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={handleResetAndClose}
                className="w-full py-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-black text-sm cursor-pointer transition-colors"
              >
                Concluir e Voltar à Plataforma
              </button>
            </div>
          ) : (
            <form
              onSubmit={handleSubmitCheckout}
              className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
            >
              {/* Left Column: Plan Summary & Pricing Breakdown */}
              <div className="lg:col-span-5 min-w-0 bg-slate-950 text-white rounded-2xl p-4 sm:p-5 border border-slate-800 space-y-5">
                <div className="space-y-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#38BDF8]">
                    1. Escolha o Plano e Ciclo
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPlanId('premium')}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        planId === 'premium'
                          ? 'bg-[#FE3A18]/15 border-[#FE3A18] text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      <div className="text-xs font-black">Plano Pro</div>
                      <div className="text-[11px] font-mono text-amber-400">
                        R$ 24,75/mês
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPlanId('enterprise')}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        planId === 'enterprise'
                          ? 'bg-[#009EE3]/20 border-[#009EE3] text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      <div className="text-xs font-black">Agência</div>
                      <div className="text-[11px] font-semibold text-sky-300">
                        Sob consulta
                      </div>
                    </button>
                  </div>

                  {/* Cycle Switcher */}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setBillingCycle('annual')}
                      className={`py-2 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        billingCycle === 'annual'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-900 text-slate-400 border border-slate-800'
                      }`}
                    >
                      Anual (50% OFF)
                    </button>
                    <button
                      type="button"
                      onClick={() => setBillingCycle('monthly')}
                      className={`py-2 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        billingCycle === 'monthly'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-900 text-slate-400 border border-slate-800'
                      }`}
                    >
                      Mensal Avulso
                    </button>
                  </div>
                </div>

                {/* Price Summary */}
                <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-2.5">
                  {planId === 'enterprise' ? (
                    <>
                      <div className="flex flex-wrap items-baseline justify-between gap-1">
                        <span className="text-xs text-slate-400">
                          Valor do Plano Agência:
                        </span>
                        <span className="text-xl sm:text-2xl font-black text-white">
                          Sob consulta
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs text-slate-300 border-t border-slate-800 pt-2">
                        <span>Condição Comercial:</span>
                        <span className="font-semibold text-sky-300">
                          Proposta personalizada
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-baseline justify-between gap-1">
                        <span className="text-xs text-slate-400">
                          Equivalente Mensal:
                        </span>
                        <span className="text-xl sm:text-2xl font-black text-white font-mono">
                          R$ {monthlyEquivalent.toFixed(2).replace('.', ',')}/mês
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs text-slate-300 border-t border-slate-800 pt-2">
                        <span>
                          Total {billingCycle === 'annual' ? 'Anual' : 'Mensal'}:
                        </span>
                        <span className="font-mono font-bold text-emerald-400">
                          R$ {finalAmount.toFixed(2).replace('.', ',')}
                        </span>
                      </div>
                    </>
                  )}
                  {extraDiscountPct > 0 && (
                    <div className="text-[11px] text-amber-400 font-bold">
                      ✓ Cupom {normalizedCoupon} aplicado (-{extraDiscountPct}%
                      extra!)
                    </div>
                  )}
                </div>

                {/* Coupon Field */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Cupom Promocional (Ex: BRASIL50 ou GUIA20)
                  </label>
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800">
                    <Tag className="w-4 h-4 text-amber-400 shrink-0" />
                    <input
                      type="text"
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value)}
                      placeholder="Digite seu cupom..."
                      className="w-full bg-transparent text-xs text-white placeholder:text-slate-500 focus:outline-none uppercase font-mono"
                    />
                  </div>
                </div>

                <div className="space-y-1.5 text-[11px] text-slate-300 pt-1">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Compra Garantida Mercado Pago Brasil (7 dias)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>
                      Liberação instantânea via Webhook /api/mercadopago/webhook
                    </span>
                  </div>
                </div>
              </div>

              {/* Right Column: Customer Info & Payment Methods */}
              <div className="lg:col-span-7 min-w-0 space-y-5">
                {checkoutError && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{checkoutError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      Nome da Empresa *
                    </label>
                    <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl">
                      <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
                      <input
                        type="text"
                        required
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        className="w-full bg-transparent text-xs sm:text-sm text-slate-900 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      CNPJ da Empresa (Obrigatório) *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={18}
                      placeholder="00.000.000/0001-00"
                      value={cnpj}
                      onChange={(e) => {
                        setCnpj(formatCnpj(e.target.value));
                        if (checkoutError) setCheckoutError(null);
                      }}
                      className={`w-full px-3 py-2 bg-slate-50 border rounded-xl text-xs sm:text-sm font-mono text-slate-900 focus:outline-none ${
                        cnpj.length > 0 && !isValidCnpj(cnpj)
                          ? 'border-red-300 focus:border-red-500'
                          : 'border-slate-200 focus:border-[#009EE3]'
                      }`}
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      {cnpj.length > 0 && !isValidCnpj(cnpj)
                        ? 'Informe um CNPJ válido com 14 dígitos.'
                        : 'Obrigatório para emissão fiscal e ativação da assinatura.'}
                    </p>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      Responsável *
                    </label>
                    <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl">
                      <User className="w-4 h-4 text-slate-400 shrink-0" />
                      <input
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        className="w-full bg-transparent text-xs sm:text-sm text-slate-900 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      E-mail para Comprovante & NF *
                    </label>
                    <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl">
                      <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                      <input
                        type="email"
                        required
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        className="w-full bg-transparent text-xs sm:text-sm text-slate-900 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Payment Method Selector */}
                <div className="space-y-3">
                  <label className="block text-[11px] font-bold uppercase text-slate-600">
                    Meio de Pagamento no Mercado Pago Brasil
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('pix')}
                      className={`p-3 rounded-xl border flex flex-col items-center gap-1 transition-all cursor-pointer ${
                        paymentMethod === 'pix'
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-700 font-black'
                          : 'bg-slate-50 border-slate-200 text-slate-600 font-semibold'
                      }`}
                    >
                      <QrCode className="w-5 h-5" />
                      <span className="text-xs">PIX Instantâneo</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPaymentMethod('card')}
                      className={`p-3 rounded-xl border flex flex-col items-center gap-1 transition-all cursor-pointer ${
                        paymentMethod === 'card'
                          ? 'bg-[#009EE3]/10 border-[#009EE3] text-[#009EE3] font-black'
                          : 'bg-slate-50 border-slate-200 text-slate-600 font-semibold'
                      }`}
                    >
                      <CreditCard className="w-5 h-5" />
                      <span className="text-xs">Cartão até 12x</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPaymentMethod('account_money')}
                      className={`p-3 rounded-xl border flex flex-col items-center gap-1 transition-all cursor-pointer ${
                        paymentMethod === 'account_money'
                          ? 'bg-[#009EE3]/15 border-[#009EE3] text-[#009EE3] font-black'
                          : 'bg-slate-50 border-slate-200 text-slate-600 font-semibold'
                      }`}
                    >
                      <Wallet className="w-5 h-5" />
                      <span className="text-xs">Saldo Conta MP</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPaymentMethod('boleto')}
                      className={`p-3 rounded-xl border flex flex-col items-center gap-1 transition-all cursor-pointer ${
                        paymentMethod === 'boleto'
                          ? 'bg-amber-50 border-amber-500 text-amber-800 font-black'
                          : 'bg-slate-50 border-slate-200 text-slate-600 font-semibold'
                      }`}
                    >
                      <FileText className="w-5 h-5" />
                      <span className="text-xs">Boleto B2B</span>
                    </button>
                  </div>
                </div>

                {/* Method Specific Fields */}
                {paymentMethod === 'card' && (
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Número do Cartão (Mercado Pago Transparente)
                      </label>
                      <input
                        type="text"
                        value={cardNumber}
                        onChange={(e) => setCardNumber(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm font-mono text-slate-900"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Validade
                        </label>
                        <input
                          type="text"
                          value={cardExpiry}
                          onChange={(e) => setCardExpiry(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          CVV
                        </label>
                        <input
                          type="text"
                          value={cardCvc}
                          onChange={(e) => setCardCvc(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Parcelamento
                        </label>
                        <select
                          value={installments}
                          onChange={(e) => setInstallments(e.target.value)}
                          className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                        >
                          <option value="1">
                            1x de R$ {finalAmount.toFixed(2).replace('.', ',')}
                          </option>
                          <option value="6">
                            6x de R${' '}
                            {(finalAmount / 6).toFixed(2).replace('.', ',')}
                          </option>
                          <option value="12">
                            12x de R${' '}
                            {(finalAmount / 12).toFixed(2).replace('.', ',')}
                          </option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}

                {paymentMethod === 'pix' && (
                  <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-900 space-y-1">
                    <div className="font-black flex items-center gap-1.5">
                      <QrCode className="w-4 h-4 text-emerald-600" />
                      <span>PIX Oficial via Mercado Pago (Aprovação em 2s)</span>
                    </div>
                    <p className="text-[11px] text-emerald-800">
                      Gera QR Code dinâmico e código Copia e Cola com confirmação
                      automática via Webhook para liberar sua vitrine Pro na hora.
                    </p>
                  </div>
                )}

                {paymentMethod === 'account_money' && (
                  <div className="p-4 rounded-2xl bg-sky-50 border border-sky-200 text-xs text-sky-900 space-y-1">
                    <div className="font-black flex items-center gap-1.5">
                      <Wallet className="w-4 h-4 text-[#009EE3]" />
                      <span>
                        Saldo em Conta Mercado Pago / Linha de Crédito MP
                      </span>
                    </div>
                    <p className="text-[11px] text-sky-800">
                      Pague usando o saldo disponível na carteira digital Mercado Pago
                      da sua empresa com aprovação instantânea.
                    </p>
                  </div>
                )}

                {paymentMethod === 'boleto' && (
                  <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 text-xs text-amber-900 space-y-1">
                    <div className="font-black flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-amber-600" />
                      <span>Boleto Registrado Mercado Pago / Lotérica PEC</span>
                    </div>
                    <p className="text-[11px] text-amber-800">
                      Emite linha digitável registrada no CNPJ informado com envio
                      automático para o e-mail financeiro.
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isProcessing}
                  className="w-full py-4 rounded-2xl text-white font-black text-sm shadow-xl transition-all flex items-center justify-center gap-2 cursor-pointer bg-[#009EE3] hover:bg-[#0089c7] shadow-[#009EE3]/25"
                >
                  {isProcessing ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Processando no Mercado Pago...</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-4 h-4" />
                      <span>
                        Pagar com Mercado Pago · R${' '}
                        {finalAmount.toFixed(2).replace('.', ',')}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </motion.div>
    </div>
  );
}

export function MercadoPagoGatewayStatusPanel({
  onOpenCheckout
}: {
  onOpenCheckout?: (planId?: 'premium' | 'enterprise') => void;
}) {
  const { user: firebaseUser, isAdmin } = useFirebase();
  const [mpConfig, setMpConfig] = useState<MercadoPagoConfigResponse | null>(
    null
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isSimulatingWebhook, setIsSimulatingWebhook] = useState(false);

  const fetchGatewayStatus = async () => {
    setIsLoading(true);
    try {
      const idToken = firebaseUser
        ? await firebaseUser.getIdToken().catch(() => null)
        : null;
      const mpRes = await fetch('/api/mercadopago/config', {
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined
      });
      if (mpRes.ok) {
        setMpConfig(await mpRes.json());
      }
    } catch {
      // ignore offline
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchGatewayStatus();
    const handleSubUpdated = () => {
      void fetchGatewayStatus();
    };
    window.addEventListener(
      'guiaponto-mercadopago-subscription-updated',
      handleSubUpdated
    );
    return () =>
      window.removeEventListener(
        'guiaponto-mercadopago-subscription-updated',
        handleSubUpdated
      );
  }, [firebaseUser?.uid]);

  const handleSimulateWebhook = async () => {
    if (!firebaseUser) return;
    setIsSimulatingWebhook(true);
    try {
      const idToken = await firebaseUser.getIdToken();
      await fetch('/api/mercadopago/simulate-webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          businessName: 'Empresa Anunciante Guiaponto',
          planName: 'Plano Pro (Anual)',
          amountBrl: 297.0,
          paymentMethod: 'PIX Mercado Pago'
        })
      });
      await fetchGatewayStatus();
    } finally {
      setIsSimulatingWebhook(false);
    }
  };

  return (
    <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-8 shadow-xs space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4 sm:pb-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black ${
                mpConfig?.mode === 'live_api'
                  ? 'bg-[#009EE3]/10 text-[#009EE3]'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>
                {mpConfig?.mode === 'live_api'
                  ? 'Mercado Pago Brasil Ativo'
                  : 'Aguardando Credenciais Mercado Pago'}
              </span>
            </span>
          </div>
          <h3 className="text-xl font-black text-slate-900">
            Central de Pagamentos Mercado Pago
          </h3>
          <p className="text-xs text-slate-500">
            Monitoramento em tempo real do gateway{' '}
            <strong>Mercado Pago</strong> (
            <code className="font-mono">/api/mercadopago/*</code>) para
            preferências, PIX, cartões, saldo MP e webhooks IPN.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && !import.meta.env.PROD && (
            <button
              type="button"
              onClick={handleSimulateWebhook}
              disabled={isSimulatingWebhook}
              className="px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Webhook
                className={`w-3.5 h-3.5 text-[#009EE3] ${
                  isSimulatingWebhook ? 'animate-spin' : ''
                }`}
              />
              <span>Testar Webhook Mercado Pago</span>
            </button>
          )}

          {onOpenCheckout && (
            <button
              type="button"
              onClick={() => onOpenCheckout('premium')}
              className="px-4 py-2.5 rounded-xl text-white text-xs font-black flex items-center gap-1.5 shadow-md cursor-pointer transition-all bg-[#009EE3] hover:bg-[#0089c7] shadow-[#009EE3]/20"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Abrir Checkout Mercado Pago</span>
            </button>
          )}
        </div>
      </div>

      {/* Status KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80">
          <span className="text-[11px] font-bold text-slate-400 block">
            Gateway Principal
          </span>
          <div className="text-base font-black text-emerald-600 mt-1 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            <span>Mercado Pago (MLB)</span>
          </div>
          <span className="text-[11px] text-slate-500 font-mono block mt-0.5 truncate">
            {mpConfig?.sdkVersion || 'mercadopago-nodejs v2'}
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80">
          <span className="text-[11px] font-bold text-slate-400 block">
            Meios Habilitados
          </span>
          <div className="text-base font-black text-slate-900 mt-1">
            PIX, Cartão, Saldo MP & Boleto
          </div>
          <span className="text-[11px] text-emerald-600 font-semibold block mt-0.5">
            Liquidação em BRL (R$)
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80">
          <span className="text-[11px] font-bold text-slate-400 block">
            Transações Registradas
          </span>
          <div className="text-base font-black font-mono mt-1 text-[#009EE3]">
            {mpConfig?.transactions?.length ?? 0} pagamentos registrados
          </div>
          <span className="text-[11px] text-slate-500 block mt-0.5">
            Conciliação via webhook oficial
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80">
          <span className="text-[11px] font-bold text-slate-400 block">
            Endpoint de Webhook / IPN
          </span>
          <div className="text-sm font-black text-slate-900 font-mono mt-1">
            POST {mpConfig?.webhookEndpoint || '/api/mercadopago/webhook'}
          </div>
          <span className="text-[11px] text-emerald-600 font-bold block mt-0.5">
            HTTP 200 OK · Tempo Real
          </span>
        </div>
      </div>

      {/* Recent Transactions & Webhooks */}
      {!isLoading && mpConfig && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-2.5">
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
              Últimos Pagamentos Mercado Pago
            </h4>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {mpConfig.transactions.map((tx) => (
                <div
                  key={tx.id}
                  className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-slate-900 truncate">
                      {tx.businessName}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono truncate">
                      {tx.preferenceId} · {tx.planName}
                    </div>
                  </div>
                  <div className="text-left sm:text-right shrink-0">
                    <div className="font-mono font-black text-emerald-700">
                      R$ {Number(tx.amountBrl).toFixed(2).replace('.', ',')}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {tx.createdAt}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2.5 min-w-0">
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Webhook className="w-3.5 h-3.5 text-[#009EE3]" />
              Notificações Webhook / IPN Mercado Pago
            </h4>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {mpConfig.webhookEvents.map((evt) => (
                <div
                  key={evt.id}
                  className="p-3 rounded-2xl bg-slate-950 text-white border border-slate-800 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 font-mono text-[10px] font-bold">
                        200 OK
                      </span>
                      <span className="font-mono font-bold truncate text-[#38BDF8]">
                        {evt.topic}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">
                      {evt.businessName} — {evt.paymentMethod}
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-mono text-[11px] text-slate-300">
                    <div>R$ {evt.amountBrl.toFixed(2).replace('.', ',')}</div>
                    <div className="text-[10px] text-slate-500">
                      {evt.receivedAt}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
