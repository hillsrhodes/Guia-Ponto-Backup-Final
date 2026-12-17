/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FormEvent, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mail,
  Send,
  ShieldCheck,
  User
} from 'lucide-react';
import {
  BlogNewsletterSignupSource,
  saveBlogNewsletterSignupToFirestore
} from '../../services/firestoreSyncService';

const SUBSCRIBED_EMAIL_STORAGE_KEY = 'guiaponto_blog_newsletter_email_v1';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface ArticleNewsletterSignupProps {
  articleSlug?: string;
  articleTitle?: string;
  articleCategory?: string;
  source?: BlogNewsletterSignupSource;
}

export function ArticleNewsletterSignup({
  articleSlug,
  articleTitle,
  articleCategory,
  source = 'blog-article'
}: ArticleNewsletterSignupProps) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [status, setStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [confirmedEmail, setConfirmedEmail] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SUBSCRIBED_EMAIL_STORAGE_KEY);
      if (saved && EMAIL_REGEX.test(saved)) {
        setConfirmedEmail(saved);
        setStatus('success');
      }
    } catch {
      // Ignore storage access errors in restricted iframes
    }
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedName = name.trim();

    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      setStatus('error');
      setErrorMessage('Digite um endereço de e-mail válido para continuar.');
      return;
    }

    setStatus('submitting');
    setErrorMessage('');

    try {
      const result = await saveBlogNewsletterSignupToFirestore({
        email: trimmedEmail,
        name: trimmedName || undefined,
        sourceArticleSlug: articleSlug,
        sourceArticleTitle: articleTitle,
        category: articleCategory,
        source
      });

      setConfirmedEmail(result.email);
      setStatus('success');
      setEmail('');
      setName('');

      try {
        window.localStorage.setItem(SUBSCRIBED_EMAIL_STORAGE_KEY, result.email);
      } catch {
        // Non-fatal
      }
    } catch {
      setStatus('error');
      setErrorMessage(
        'Não foi possível salvar sua inscrição agora. Verifique sua conexão e tente novamente.'
      );
    }
  };

  const handleReset = () => {
    setStatus('idle');
    setConfirmedEmail(null);
    setErrorMessage('');
    try {
      window.localStorage.removeItem(SUBSCRIBED_EMAIL_STORAGE_KEY);
    } catch {
      // Non-fatal
    }
  };

  return (
    <section
      aria-labelledby="article-newsletter-heading"
      className="mt-8 rounded-2xl border border-slate-200 bg-slate-50/90 p-5 sm:p-7"
    >
      {status === 'success' && confirmedEmail ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 border border-emerald-200 flex items-center justify-center shrink-0 text-emerald-700">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-emerald-700">
                Comunidade Guiaponto
              </p>
              <h3
                id="article-newsletter-heading"
                className="text-base sm:text-lg font-black text-slate-900 tracking-tight"
              >
                Inscrição confirmada!
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                O e-mail <strong className="text-slate-900">{confirmedEmail}</strong> já faz parte da comunidade Guiaponto e receberá nossos próximos guias práticos.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleReset}
            className="text-xs font-bold text-slate-500 hover:text-slate-900 underline underline-offset-4 cursor-pointer self-start sm:self-center whitespace-nowrap"
          >
            Usar outro e-mail
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="space-y-1.5">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#FE3A18]">
              Comunidade Guiaponto · Newsletter
            </p>
            <h3
              id="article-newsletter-heading"
              className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight leading-snug"
            >
              Receba novos guias práticos no seu e-mail
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed max-w-[62ch]">
              {articleCategory
                ? `Curtiu este conteúdo de ${articleCategory}? Entre para a comunidade Guiaponto e receba estratégias semanais para atrair mais clientes e fazer seu negócio crescer.`
                : 'Entre para a comunidade Guiaponto e receba toda semana estratégias práticas de SEO local, vendas e marketing para negócios.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-5 relative">
                <label htmlFor={`blog-nl-name-${articleSlug || 'default'}`} className="sr-only">
                  Seu nome ou negócio (opcional)
                </label>
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id={`blog-nl-name-${articleSlug || 'default'}`}
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={120}
                  autoComplete="name"
                  placeholder="Seu nome ou negócio (opcional)"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900 transition-colors"
                />
              </div>

              <div className="sm:col-span-4 relative">
                <label htmlFor={`blog-nl-email-${articleSlug || 'default'}`} className="sr-only">
                  Seu melhor e-mail
                </label>
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id={`blog-nl-email-${articleSlug || 'default'}`}
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (status === 'error') {
                      setStatus('idle');
                      setErrorMessage('');
                    }
                  }}
                  maxLength={180}
                  autoComplete="email"
                  placeholder="seu@email.com.br"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900 transition-colors"
                />
              </div>

              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={status === 'submitting'}
                  className="w-full h-full min-h-[42px] px-4 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] disabled:opacity-65 text-white font-extrabold text-sm transition-colors inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  {status === 'submitting' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Salvando...</span>
                    </>
                  ) : (
                    <>
                      <span>Inscrever-se</span>
                      <Send className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            </div>

            {status === 'error' && errorMessage && (
              <p
                role="alert"
                className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2 inline-flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMessage}</span>
              </p>
            )}

            <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>Sem spam · Conteúdo gratuito toda semana · Cancelamento em 1 clique.</span>
            </p>
          </form>
        </div>
      )}
    </section>
  );
}
