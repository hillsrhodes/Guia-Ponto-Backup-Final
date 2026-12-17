/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { X, MessageSquare, Send, CheckCircle2, Phone, User, Mail, ExternalLink } from 'lucide-react';
import {
  notifyOwnerOnContactFormSubmit,
  resolveBusinessOwnerEmail,
  formatContactDatePtBr
} from '../../services/notificationService';
import {
  DEFAULT_WHATSAPP_GREETING,
  buildWhatsAppUrl,
  formatWhatsAppDisplay,
  getSavedWhatsAppGreeting,
  interpolateWhatsAppTemplate,
  resolveBusinessWhatsApp,
  verifyBusinessWhatsAppByFirestoreId
} from '../../utils/whatsapp';

interface WhatsAppModalProps {
  businessName: string | null;
  businessWhatsapp?: string | null;
  businessId?: string | null;
  onClose: () => void;
}

export function WhatsAppModal({
  businessName,
  businessWhatsapp,
  businessId,
  onClose
}: WhatsAppModalProps) {
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [rawGreetingTemplate, setRawGreetingTemplate] = useState<string>(() =>
    getSavedWhatsAppGreeting(businessId, businessName) || DEFAULT_WHATSAPP_GREETING
  );
  const [message, setMessage] = useState<string>(() =>
    interpolateWhatsAppTemplate(
      getSavedWhatsAppGreeting(businessId, businessName) || DEFAULT_WHATSAPP_GREETING,
      { businessName }
    )
  );
  const [hasUserEditedMessage, setHasUserEditedMessage] = useState(false);
  const [sent, setSent] = useState(false);
  const [notifiedOwnerEmail, setNotifiedOwnerEmail] = useState<string>('');
  const [contactTimestamp, setContactTimestamp] = useState<string>('');
  const [verifiedWhatsapp, setVerifiedWhatsapp] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    setVerifiedWhatsapp('');
    setHasUserEditedMessage(false);

    if (!businessName) return;

    const initialTemplate =
      getSavedWhatsAppGreeting(businessId, businessName) || DEFAULT_WHATSAPP_GREETING;
    setRawGreetingTemplate(initialTemplate);
    setMessage(interpolateWhatsAppTemplate(initialTemplate, { businessName }));

    if (!businessId) return;

    void verifyBusinessWhatsAppByFirestoreId({
      businessId,
      candidateWhatsapp: businessWhatsapp,
    }).then((verified) => {
      if (cancelled) return;
      if (verified.whatsapp) {
        setVerifiedWhatsapp(verified.whatsapp);
      }
      if (verified.whatsappGreetingTemplate) {
        setRawGreetingTemplate(verified.whatsappGreetingTemplate);
        setMessage((prev) => {
          // Only update if user hasn't manually typed custom text yet
          return prev === interpolateWhatsAppTemplate(initialTemplate, { businessName })
            ? interpolateWhatsAppTemplate(verified.whatsappGreetingTemplate!, {
                businessName,
              })
            : prev;
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [businessId, businessName, businessWhatsapp]);

  useEffect(() => {
    if (!businessName || hasUserEditedMessage) return;
    if (/\{cliente\}/i.test(rawGreetingTemplate)) {
      setMessage(
        interpolateWhatsAppTemplate(rawGreetingTemplate, {
          businessName,
          customerName,
        })
      );
    }
  }, [businessName, customerName, rawGreetingTemplate, hasUserEditedMessage]);

  if (!businessName) return null;

  const resolvedBusinessWhatsapp =
    verifiedWhatsapp ||
    resolveBusinessWhatsApp(businessName, businessWhatsapp, businessId);
  const formattedBusinessWhatsapp = formatWhatsAppDisplay(resolvedBusinessWhatsapp);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = new Date();
    const ownerEmail = resolveBusinessOwnerEmail(businessName);
    setNotifiedOwnerEmail(ownerEmail);
    setContactTimestamp(formatContactDatePtBr(now));
    setSent(true);

    await notifyOwnerOnContactFormSubmit({
      businessName,
      channel: 'Formulário de WhatsApp',
      leadName: customerName.trim() || 'Visitante Guiaponto',
      leadPhone: customerPhone.trim() || 'Não informado',
      leadEmail: customerEmail.trim() || 'Não informado',
      serviceOrSubject: 'Contato Rápido via Formulário de WhatsApp',
      message: message.trim(),
      contactDate: now
    });
  };

  const handleCloseModal = () => {
    setSent(false);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerEmail('');
    setHasUserEditedMessage(false);
    onClose();
  };

  const alreadyIncludesCustomerName =
    Boolean(customerName.trim()) &&
    message.toLowerCase().includes(customerName.trim().toLowerCase());
  const composedMessage = `${
    customerName.trim() && !alreadyIncludesCustomerName
      ? `Olá, meu nome é ${customerName.trim()}. `
      : ''
  }${message}`;
  const whatsappUrl = buildWhatsAppUrl(resolvedBusinessWhatsapp, composedMessage);

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="bg-white rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden relative max-h-[92dvh] my-auto flex flex-col"
      >
        {/* Header */}
        <div className="bg-emerald-600 p-5 sm:p-6 pr-16 text-white relative shrink-0">
          <button
            onClick={handleCloseModal}
            aria-label="Fechar"
            className="absolute top-4 right-4 sm:top-6 sm:right-6 w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-white/20 flex items-center justify-center text-white shrink-0">
              <MessageSquare className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <span className="text-[11px] sm:text-xs uppercase tracking-wider font-bold text-emerald-200 block">
                Contato via WhatsApp + Alerta E-mail
              </span>
              <h3 className="text-lg sm:text-xl font-black leading-tight break-words">{businessName}</h3>
              {formattedBusinessWhatsapp && (
                <div className="mt-1 inline-flex items-center gap-1.5 text-xs font-mono font-bold text-emerald-50 bg-black/15 px-2.5 py-0.5 rounded-lg">
                  <Phone className="w-3 h-3 shrink-0" />
                  <span>{formattedBusinessWhatsapp}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1">
          {sent ? (
            <div className="text-center py-4 space-y-4">
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <h4 className="text-xl font-black text-slate-900">
                  Contato Registrado com Sucesso!
                </h4>
                <p className="text-xs text-slate-500">
                  {formattedBusinessWhatsapp ? (
                    <>
                      Sua mensagem está pronta para abrir no WhatsApp{' '}
                      <strong className="font-mono text-slate-800">{formattedBusinessWhatsapp}</strong>.
                    </>
                  ) : (
                    'Esta empresa ainda não possui um número de WhatsApp cadastrado.'
                  )}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-left space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-black text-emerald-800">
                  <Mail className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Alerta de Lead Encaminhado ao Proprietário!</span>
                </div>
                <p className="text-[11px] text-emerald-700 leading-relaxed">
                  Seus dados e a data do contato (
                  <strong className="font-mono">{contactTimestamp}</strong>) foram registrados para{' '}
                  <strong className="font-mono">{notifiedOwnerEmail}</strong> no painel da empresa.
                </p>
              </div>

              <div className="pt-2 space-y-2">
                {whatsappUrl ? (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={handleCloseModal}
                    className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm shadow-lg shadow-emerald-600/25 transition-all flex items-center justify-center gap-2"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>Abrir Conversa no WhatsApp Agora</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                ) : (
                  <div className="w-full py-3 px-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 font-semibold text-xs">
                    Número de WhatsApp indisponível para este cadastro.
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  Fechar Janela
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSend} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1">
                    Seu Nome *
                  </label>
                  <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus-within:bg-white focus-within:ring-2 focus-within:ring-emerald-500">
                    <User className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Ex: João Silva"
                      className="w-full bg-transparent text-xs sm:text-sm text-slate-900 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1">
                    Seu WhatsApp *
                  </label>
                  <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus-within:bg-white focus-within:ring-2 focus-within:ring-emerald-500">
                    <Phone className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type="tel"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="(11) 99999-0000"
                      className="w-full bg-transparent text-xs sm:text-sm text-slate-900 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Seu E-mail (Opcional)
                </label>
                <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus-within:bg-white focus-within:ring-2 focus-within:ring-emerald-500">
                  <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="voce@email.com.br"
                    className="w-full bg-transparent text-xs sm:text-sm text-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Mensagem para {businessName}
                </label>
                <textarea
                  rows={3}
                  value={message}
                  onChange={(e) => {
                    setHasUserEditedMessage(true);
                    setMessage(e.target.value);
                  }}
                  className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  required
                />
              </div>

              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center gap-2 text-[11px] text-slate-600">
                <Mail className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>
                  O dono da empresa também recebe um <strong>alerta imediato por e-mail</strong> com
                  seu pedido.
                </span>
              </div>

              <button
                type="submit"
                className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm sm:text-base shadow-lg shadow-emerald-500/25 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>Enviar & Iniciar Conversa no WhatsApp</span>
              </button>
            </form>
          )}
        </div>
      </motion.div>
    </div>
  );
}
