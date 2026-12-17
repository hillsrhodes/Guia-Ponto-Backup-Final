/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Star,
  CheckCircle,
  ThumbsUp,
  ShieldCheck,
  MessageSquarePlus,
  Sparkles,
} from 'lucide-react';
import { collection, getDocs, limit, query, where, Timestamp } from 'firebase/firestore';
import { db } from '../../firebase';
import {
  isFirestoreQuotaCooldownActive,
  isFirestoreQuotaError,
  markFirestoreQuotaExceeded,
} from '../../services/firestoreSyncService';

const PUBLIC_REVIEWS_CACHE_KEY = 'guiaponto_public_reviews_cache_v1';
const PUBLIC_REVIEWS_TTL_MS = 30 * 60 * 1000;

interface LivePublicReview {
  id: string;
  authorName: string;
  businessName: string;
  authorPhotoURL?: string;
  rating: number;
  dateLabel: string;
  comment: string;
  helpfulCount: number;
}

function readCachedPublicReviews(): { items: LivePublicReview[]; fresh: boolean } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PUBLIC_REVIEWS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { items?: LivePublicReview[]; fetchedAt?: number };
    if (!Array.isArray(parsed?.items)) return null;
    const fresh =
      typeof parsed.fetchedAt === 'number' &&
      Date.now() - parsed.fetchedAt < PUBLIC_REVIEWS_TTL_MS;
    return { items: parsed.items, fresh };
  } catch {
    return null;
  }
}

function writeCachedPublicReviews(items: LivePublicReview[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      PUBLIC_REVIEWS_CACHE_KEY,
      JSON.stringify({ items, fetchedAt: Date.now() })
    );
  } catch {
    // Non-fatal
  }
}

interface TestimonialsGoogleSectionProps {
  onOpenDirectory?: () => void;
  onOpenRegisterModal?: () => void;
}

function formatDatePtBr(ts: unknown): string {
  if (ts instanceof Timestamp) {
    return ts.toDate().toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  return 'Recente';
}

export function TestimonialsGoogleSection({
  onOpenDirectory,
  onOpenRegisterModal,
}: TestimonialsGoogleSectionProps) {
  const [reviews, setReviews] = useState<LivePublicReview[]>(() => {
    return readCachedPublicReviews()?.items || [];
  });
  const [isLoading, setIsLoading] = useState<boolean>(() => {
    return !readCachedPublicReviews();
  });

  useEffect(() => {
    let cancelled = false;

    const loadPublishedReviews = async () => {
      const cached = readCachedPublicReviews();
      if (cached?.fresh || isFirestoreQuotaCooldownActive()) {
        if (!cancelled) {
          setReviews(cached?.items || []);
          setIsLoading(false);
        }
        return;
      }

      try {
        const q = query(
          collection(db, 'businessReviews'),
          where('status', '==', 'published'),
          limit(6)
        );
        const snap = await getDocs(q);
        if (cancelled) return;

        const mapped: LivePublicReview[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              authorName: String(data.authorName || 'Consumidor Verificado'),
              businessName: String(data.businessName || 'Empresa Verificada'),
              authorPhotoURL:
                typeof data.authorPhotoURL === 'string' && data.authorPhotoURL.trim()
                  ? data.authorPhotoURL.trim()
                  : undefined,
              rating: typeof data.rating === 'number' ? Math.max(1, Math.min(5, data.rating)) : 5,
              dateLabel: formatDatePtBr(data.createdAt),
              comment: String(data.comment || '').trim(),
              helpfulCount: typeof data.helpfulCount === 'number' ? data.helpfulCount : 0,
            };
          })
          .filter((r) => r.comment.length > 0);

        const top3 = mapped.slice(0, 3);
        writeCachedPublicReviews(top3);
        setReviews(top3);
      } catch (err) {
        if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded();
        if (!cancelled) setReviews(cached?.items || []);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void loadPublishedReviews();
    return () => {
      cancelled = true;
    };
  }, []);

  const averageRating =
    reviews.length > 0
      ? (reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length).toFixed(1)
      : '—';

  return (
    <section className="py-24 bg-white relative overflow-hidden border-t border-slate-100">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* Verified Reviews Header */}
        <div className="flex flex-col md:flex-row items-center justify-between gap-6 sm:gap-8 mb-12 sm:mb-16 bg-slate-50 border border-slate-200/80 rounded-3xl p-5 sm:p-10 shadow-sm">
          <div className="space-y-3 text-center md:text-left">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Avaliações 100% Reais e Auditadas</span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-slate-900">
              Experiências verificadas na comunidade
            </h2>
            <p className="text-slate-600 text-sm sm:text-base max-w-xl">
              Somente usuários autenticados com conta Google verificada podem publicar avaliações sobre os negócios cadastrados no Guiaponto.
            </p>
          </div>

          {/* Live Rating Summary Card */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 shadow-md flex flex-col sm:flex-row items-center text-center sm:text-left gap-4 sm:gap-6 w-full md:w-auto shrink-0">
            <div className="flex flex-col items-center justify-center border-b sm:border-b-0 sm:border-r border-slate-100 pb-4 sm:pb-0 sm:pr-6 w-full sm:w-auto">
              <span className="text-4xl font-black text-slate-900">{averageRating}</span>
              <div className="flex items-center gap-0.5 my-1">
                {[...Array(5)].map((_, i) => (
                  <Star
                    key={i}
                    className={`w-4 h-4 ${
                      reviews.length > 0
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-slate-300'
                    }`}
                  />
                ))}
              </div>
              <span className="text-[11px] text-slate-500 font-medium">
                {reviews.length === 0
                  ? 'Aguardando 1ª avaliação'
                  : `${reviews.length} ${reviews.length === 1 ? 'avaliação publicada' : 'avaliações publicadas'}`}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-center sm:justify-start gap-2">
                <div className="w-6 h-6 rounded-full bg-[#FE3A18] flex items-center justify-center text-white font-bold text-xs shrink-0">
                  GP
                </div>
                <span className="text-sm font-bold text-slate-900">Reputação Guiaponto</span>
              </div>
              <p className="text-xs text-emerald-600 font-semibold flex items-center justify-center sm:justify-start gap-1">
                <CheckCircle className="w-3.5 h-3.5 shrink-0" /> Autenticação Google obrigatória
              </p>
              <span className="text-[10px] text-slate-400 block">
                Zero avaliações fictícias ou compradas
              </span>
            </div>
          </div>
        </div>

        {/* Live Review Cards or Launch Empty State */}
        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-60 rounded-3xl bg-slate-100 animate-pulse border border-slate-200/70"
              />
            ))}
          </div>
        ) : reviews.length === 0 ? (
          <div className="rounded-3xl bg-slate-50 border border-slate-200/80 p-8 sm:p-12 text-center max-w-3xl mx-auto space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
              <MessageSquarePlus className="w-7 h-7" />
            </div>
            <div className="space-y-2">
              <h3 className="text-xl sm:text-2xl font-black text-slate-900">
                Seja um dos primeiros a avaliar negócios locais
              </h3>
              <p className="text-sm text-slate-600 max-w-xl mx-auto leading-relaxed">
                Cada avaliação real publicada com conta Google verificada aparece automaticamente aqui e na página da empresa, ajudando outros consumidores da sua cidade.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              {onOpenDirectory && (
                <button
                  type="button"
                  onClick={onOpenDirectory}
                  className="px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm transition-colors cursor-pointer"
                >
                  Explorar Empresas no Diretório
                </button>
              )}
              {onOpenRegisterModal && (
                <button
                  type="button"
                  onClick={onOpenRegisterModal}
                  className="px-6 py-3 rounded-xl bg-[#FE3A18] hover:bg-[#e53212] text-white font-bold text-sm transition-colors inline-flex items-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Cadastrar meu negócio</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
            {reviews.map((rev, index) => (
              <motion.div
                key={rev.id}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: index * 0.1 }}
                className="bg-white rounded-3xl p-5 sm:p-8 border border-slate-200/90 shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col justify-between relative group hover:border-[#FE3A18]/40"
              >
                <div>
                  <div className="flex items-center gap-4 mb-5">
                    {rev.authorPhotoURL ? (
                      <img
                        src={rev.authorPhotoURL}
                        alt={rev.authorName}
                        loading="lazy"
                        decoding="async"
                        width={48}
                        height={48}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-full object-cover ring-2 ring-slate-100"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-slate-900 text-white font-black text-base flex items-center justify-center ring-2 ring-slate-100 shrink-0">
                        {rev.authorName.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-slate-900 flex items-center gap-1.5 truncate">
                        <span className="truncate">{rev.authorName}</span>
                        <CheckCircle className="w-4 h-4 text-blue-500 fill-blue-500/10 shrink-0" />
                      </h3>
                      <p className="text-xs text-slate-500 font-medium truncate">
                        Avaliou {rev.businessName}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-1">
                      {[...Array(rev.rating)].map((_, i) => (
                        <Star key={i} className="w-4 h-4 fill-amber-400 text-amber-400" />
                      ))}
                    </div>
                    <span className="text-xs text-slate-400 font-medium">{rev.dateLabel}</span>
                  </div>

                  <p className="text-slate-700 text-sm sm:text-base leading-relaxed italic mb-6">
                    &ldquo;{rev.comment}&rdquo;
                  </p>
                </div>

                <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <span className="flex items-center gap-1.5 text-slate-400">
                    <ThumbsUp className="w-3.5 h-3.5 text-slate-400" />
                    <span>{rev.helpfulCount} úteis</span>
                  </span>
                  <span className="font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
                    Avaliação Verificada
                  </span>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
