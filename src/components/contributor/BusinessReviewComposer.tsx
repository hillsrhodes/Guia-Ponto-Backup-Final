/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Loader2,
  Lock,
  Send,
  ShieldCheck,
  Star,
  Trophy,
} from 'lucide-react';
import { useFirebase } from '../../contexts/FirebaseContext';
import { useContributorProfile } from '../../hooks/useContributorProfile';
import {
  submitContributorBusinessReview,
  SubmitReviewResult,
} from '../../services/contributorRewardsService';
import {
  PublicBusinessReviewRecord,
  saveReviewToFirestore,
} from '../../services/firestoreSyncService';
import { renderContributorBadgeIcon } from './ContributorSummaryStrip';

interface BusinessReviewComposerProps {
  businessId: string;
  businessName: string;
  businessCategory: string;
  businessNeighborhood: string;
  availableServices?: string[];
  onOpenContributorProfile?: () => void;
  onReviewSubmitted?: (review: PublicBusinessReviewRecord) => void;
}

const REVIEW_HIGHLIGHT_OPTIONS = [
  'Atendimento rápido',
  'Ótimo custo-benefício',
  'Ambiente agradável',
  'Pontualidade',
  'Recomendo na região',
];

const STAR_LABELS: Record<number, string> = {
  1: 'Muito insatisfeito',
  2: 'Regular — pode melhorar',
  3: 'Bom atendimento',
  4: 'Muito bom — recomendo',
  5: 'Excelente experiência!',
};

export function BusinessReviewComposer({
  businessId,
  businessName,
  businessCategory,
  businessNeighborhood,
  availableServices = [],
  onOpenContributorProfile,
  onReviewSubmitted,
}: BusinessReviewComposerProps) {
  const { user, profile: firebaseProfile, signInWithGoogle, isSigningIn, authError } = useFirebase();
  const profile = useContributorProfile();

  const isVerifiedConsumer = Boolean(user && user.emailVerified);

  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [reviewerName, setReviewerName] = useState<string>(
    user?.displayName || firebaseProfile?.displayName || profile.state.userName
  );
  const [serviceEvaluated, setServiceEvaluated] = useState<string>(
    availableServices[0] || ''
  );
  const [comment, setComment] = useState<string>('');
  const [selectedHighlights, setSelectedHighlights] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [lastRewardResult, setLastRewardResult] = useState<SubmitReviewResult | null>(null);

  useEffect(() => {
    if (user?.displayName) {
      setReviewerName(user.displayName);
    } else if (firebaseProfile?.displayName) {
      setReviewerName(firebaseProfile.displayName);
    }
  }, [user?.displayName, firebaseProfile?.displayName]);

  useEffect(() => {
    if (availableServices.length > 0 && !serviceEvaluated) {
      setServiceEvaluated(availableServices[0]);
    }
  }, [availableServices, serviceEvaluated]);

  const toggleHighlight = (tag: string) => {
    setSelectedHighlights((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    );
  };

  const handleVerifyConsumerSignIn = async () => {
    setErrorMsg(null);
    await signInWithGoogle('consumer');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isVerifiedConsumer || !user) {
      setErrorMsg('Entre com sua conta Google verificada para publicar sua avaliação.');
      return;
    }

    const trimmedComment = comment.trim();
    if (trimmedComment.length < 15) {
      setErrorMsg('Escreva pelo menos 15 caracteres contando como foi sua experiência.');
      return;
    }

    if (trimmedComment.length > 1500) {
      setErrorMsg('O comentário deve ter no máximo 1500 caracteres.');
      return;
    }

    const safeReviewerName = reviewerName.trim() || user.displayName || 'Consumidor Verificado';
    if (safeReviewerName.length < 2) {
      setErrorMsg('Informe seu nome com pelo menos 2 caracteres.');
      return;
    }

    setIsSubmitting(true);

    try {
      const result = submitContributorBusinessReview({
        businessId,
        businessName,
        category: businessCategory,
        neighborhood: businessNeighborhood,
        rating,
        comment: trimmedComment,
        highlights: selectedHighlights,
        reviewerName: safeReviewerName,
      });

      const savedRecord = await saveReviewToFirestore({
        businessId,
        businessName,
        category: businessCategory,
        neighborhood: businessNeighborhood,
        rating,
        comment: trimmedComment,
        highlights: selectedHighlights,
        serviceEvaluated: serviceEvaluated || undefined,
        authorName: safeReviewerName,
        xpEarned: result.pointsEarned,
        totalXp: result.snapshot.totalXp,
        level: result.snapshot.levelInfo.current.level,
      });

      if (!savedRecord) {
        setErrorMsg('Não foi possível confirmar sua sessão verificada. Faça login novamente.');
        setIsSubmitting(false);
        return;
      }

      setLastRewardResult(result);
      setComment('');
      setSelectedHighlights([]);
      onReviewSubmitted?.(savedRecord);
    } catch (err) {
      console.error('Erro ao publicar avaliação verificada:', err);
      setErrorMsg(
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : 'Erro ao salvar sua avaliação no banco de dados. Tente novamente em instantes.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const activeStars = hoverRating || rating;
  const trimmedLen = comment.trim().length;

  return (
    <div
      id="deixar-avaliacao"
      className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-8 space-y-5 sm:space-y-6"
    >
      {/* Header + Live Usuário Counter */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="space-y-1 min-w-0">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FE3A18]">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Avaliação de Consumidor Verificado · Usuário Guiaponto</span>
          </div>
          <h3 className="text-lg sm:text-xl font-black text-slate-900">
            Avalie {businessName} e Compartilhe Sua Experiência
          </h3>
          <p className="text-xs sm:text-sm text-slate-600">
            Dê sua nota em estrelas e deixe seu comentário real para ajudar moradores da região e ganhar XP no seu perfil.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 shrink-0">
          <div className="px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl bg-white border border-slate-200 text-[11px] sm:text-xs font-mono tabular-nums">
            <span className="text-slate-500">Usuário: </span>
            <strong className="text-slate-900">
              {profile.reviewCount} {profile.reviewCount === 1 ? 'avaliação' : 'avaliações'}
            </strong>
            <span className="text-slate-300 mx-1.5">·</span>
            <strong className="text-[#FE3A18]">
              Nível {profile.levelInfo.current.level}
            </strong>
          </div>

          {onOpenContributorProfile && (
            <button
              type="button"
              onClick={onOpenContributorProfile}
              className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5"
            >
              <Award className="w-3.5 h-3.5 text-amber-400" />
              <span>Ver Perfil & Badges</span>
            </button>
          )}
        </div>
      </div>

      {/* Submission Reward Feedback */}
      {lastRewardResult && (
        <div
          role="status"
          className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-emerald-900 font-black text-sm">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>
                Avaliação verificada publicada com sucesso! Você ganhou +{lastRewardResult.pointsEarned} XP.
              </span>
            </div>
            <span className="text-xs font-mono tabular-nums font-bold text-emerald-800">
              Total Usuário: {lastRewardResult.snapshot.reviewCount}{' '}
              {lastRewardResult.snapshot.reviewCount === 1 ? 'avaliação' : 'avaliações'} ·{' '}
              {lastRewardResult.snapshot.totalXp.toLocaleString('pt-BR')} XP
            </span>
          </div>

          {lastRewardResult.leveledUpTo && (
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 bg-white border border-emerald-200 px-3.5 py-2.5 rounded-xl">
              <Trophy className="w-4 h-4 text-[#FE3A18] shrink-0" />
              <span>
                Você subiu para o Nível {lastRewardResult.leveledUpTo.level} ·{' '}
                {lastRewardResult.leveledUpTo.title}!
              </span>
            </div>
          )}

          {lastRewardResult.newlyUnlockedBadges.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-emerald-900">
                Novas Badges Desbloqueadas:
              </div>
              <div className="flex flex-wrap gap-2">
                {lastRewardResult.newlyUnlockedBadges.map((badge) => (
                  <div
                    key={badge.id}
                    className="px-3 py-2 rounded-xl bg-white border border-emerald-200 flex items-center gap-2 text-xs font-bold text-slate-900"
                  >
                    <span className="text-[#FE3A18]">
                      {renderContributorBadgeIcon(badge.iconKey, 'w-4 h-4')}
                    </span>
                    <span>{badge.title}</span>
                    <span className="font-mono text-emerald-700">+{badge.xpBonus} XP</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Verified Consumer Gate OR Authenticated Form */}
      {!isVerifiedConsumer ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-5 sm:gap-6">
          <div className="space-y-2.5 max-w-xl min-w-0">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
              <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>Apenas Consumidores Verificados</span>
            </div>
            <h4 className="text-base sm:text-lg font-black text-slate-900">
              Confirme sua identidade com 1 clique para avaliar {businessName}
            </h4>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Para garantir transparência e combater avaliações falsas, somente consumidores com conta Google verificada podem dar notas em estrelas e comentar nas páginas das empresas.
            </p>
            {authError && (
              <p className="text-xs font-semibold text-red-600">{authError}</p>
            )}
          </div>

          <button
            type="button"
            disabled={isSigningIn}
            onClick={handleVerifyConsumerSignIn}
            className="w-full md:w-auto px-5 sm:px-6 py-3.5 rounded-xl bg-slate-900 hover:bg-[#FE3A18] text-white font-bold text-xs sm:text-sm transition-colors whitespace-normal sm:whitespace-nowrap text-center shrink-0 cursor-pointer flex items-center justify-center gap-2.5 shadow-sm disabled:opacity-60"
          >
            {isSigningIn ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span>
              {isSigningIn ? 'Verificando conta...' : 'Entrar com Google para Avaliar'}
            </span>
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Verified Consumer Identity Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-white border border-emerald-200/80">
            <div className="flex items-center gap-3">
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={reviewerName}
                  loading="lazy"
                  decoding="async"
                  width={36}
                  height={36}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-full object-cover border border-emerald-200"
                />
              ) : (
                <div className="w-9 h-9 rounded-full bg-emerald-600 text-white font-black text-xs flex items-center justify-center">
                  {reviewerName.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs sm:text-sm font-bold text-slate-900">
                    {reviewerName}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                    <ShieldCheck className="w-3 h-3" />
                    Consumidor Verificado
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 block">
                  {user?.email}
                </span>
              </div>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              Publicação direta no Guiaponto
            </span>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            {/* Star Rating Selector */}
            <div className="md:col-span-5 min-w-0 space-y-2">
              <label className="text-xs font-bold text-slate-800 block">
                Sua Nota em Estrelas *
              </label>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onMouseEnter={() => setHoverRating(star)}
                    onMouseLeave={() => setHoverRating(0)}
                    onClick={() => setRating(star)}
                    aria-label={`Avaliar com ${star} ${star === 1 ? 'estrela' : 'estrelas'}`}
                    className="p-1.5 rounded-lg hover:bg-amber-50 transition-colors cursor-pointer"
                  >
                    <Star
                      className={`w-7 h-7 transition-transform hover:scale-110 ${
                        star <= activeStars
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-slate-300'
                      }`}
                    />
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="font-mono tabular-nums font-black text-slate-900">
                  {activeStars.toFixed(1)} / 5.0
                </span>
                <span className="text-slate-500">·</span>
                <span className="font-semibold text-amber-700">
                  {STAR_LABELS[activeStars]}
                </span>
              </div>
            </div>

            {/* Reviewer Name & Evaluated Service */}
            <div className="md:col-span-7 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="reviewer-name-input" className="text-xs font-bold text-slate-800 block">
                  Nome exibido na avaliação *
                </label>
                <input
                  id="reviewer-name-input"
                  type="text"
                  required
                  maxLength={120}
                  value={reviewerName}
                  onChange={(e) => setReviewerName(e.target.value)}
                  placeholder="Ex: Camila Oliveira"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#FE3A18]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reviewer-service-select" className="text-xs font-bold text-slate-800 block">
                  Serviço / Experiência Avaliada
                </label>
                <select
                  id="reviewer-service-select"
                  value={serviceEvaluated}
                  onChange={(e) => setServiceEvaluated(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#FE3A18]"
                >
                  {availableServices.map((srv) => (
                    <option key={srv} value={srv}>
                      {srv}
                    </option>
                  ))}
                  <option value="Atendimento Geral">Atendimento Geral</option>
                </select>
              </div>
            </div>
          </div>

          {/* Experience Highlights */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800">
                Pontos Fortes da Experiência (Opcional · +15 XP)
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {REVIEW_HIGHLIGHT_OPTIONS.map((tag) => {
                const selected = selectedHighlights.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleHighlight(tag)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Comment Field */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label htmlFor="reviewer-comment-input" className="font-bold text-slate-800">
                Seu Comentário sobre {businessName} *
              </label>
              <span className="font-mono tabular-nums text-slate-500">
                {trimmedLen >= 60
                  ? `${trimmedLen} caracteres · Bônus detalhista (+25 XP) ativo`
                  : `${trimmedLen}/60 caracteres para bônus +25 XP (mín. 15)`}
              </span>
            </div>
            <textarea
              id="reviewer-comment-input"
              rows={3}
              maxLength={1500}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={`Conte como foi o atendimento, qualidade e tempo de resposta em ${businessNeighborhood}...`}
              className="w-full px-4 py-3 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#FE3A18]"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              Recompensa estimada: +{50 + (trimmedLen >= 60 ? 25 : 0) + (selectedHighlights.length > 0 ? 15 : 0)} XP
            </span>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-6 py-3 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-bold text-xs sm:text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Publicando Avaliação...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Publicar Avaliação Verificada</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
