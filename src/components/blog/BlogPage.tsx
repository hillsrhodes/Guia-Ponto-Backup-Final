/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronRight,
  Clock,
  List,
  Minus,
  Plus,
  Search,
  Sparkles,
  X
} from 'lucide-react';
import {
  InsightArticle,
  InsightCategory
} from '../../data/businessInsightsData';
import {
  BLOG_ARTICLES_UPDATED_EVENT,
  loadBlogArticles
} from '../../services/blogArticlesStore';
import {
  applyDynamicArticleHeadSeo,
  buildArticleJsonLd,
  resolveEffectiveArticleSeo,
  restoreDefaultSiteHeadSeo
} from '../../services/blogSeoManager';
import { applyBlogIndexHeadSeo } from '../../services/siteSeoManager';
import { getBlogArticlesFromFirestore } from '../../services/firestoreSyncService';
import { GrowthTipsNewsletter } from '../sections/GrowthTipsNewsletter';
import { ArticleShareButtons } from './ArticleShareButtons';
import { ArticleNewsletterSignup } from './ArticleNewsletterSignup';

export type BlogCategoryFilter = 'Todos' | InsightCategory;

const CATEGORY_OPTIONS: BlogCategoryFilter[] = [
  'Todos',
  'SEO Local',
  'Marketing',
  'Crescimento Digital'
];

interface BlogPageProps {
  initialCategory?: BlogCategoryFilter;
  onBackToHome: () => void;
  onOpenDirectory: () => void;
  onOpenRegisterModal: () => void;
}

export function BlogPage({
  initialCategory = 'Todos',
  onBackToHome,
  onOpenDirectory,
  onOpenRegisterModal
}: BlogPageProps) {
  const [articles, setArticles] = useState<InsightArticle[]>(() => loadBlogArticles());
  const [selectedCategory, setSelectedCategory] = useState<BlogCategoryFilter>(initialCategory);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'readTime'>('recent');
  const [activeArticle, setActiveArticle] = useState<InsightArticle | null>(null);
  const [isReadingMode, setIsReadingMode] = useState(false);
  const [readingFontSize, setReadingFontSize] = useState<'normal' | 'large' | 'xlarge'>('normal');
  const [readProgress, setReadProgress] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});

  const hasAppliedDeepLinkRef = useRef(false);

  useEffect(() => {
    setSelectedCategory(initialCategory);
  }, [initialCategory]);

  // Open specific article automatically once when arriving via shared link (?blog=1&artigo=slug)
  useEffect(() => {
    if (typeof window === 'undefined' || hasAppliedDeepLinkRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const articleParam = params.get('artigo');
    if (!articleParam) {
      hasAppliedDeepLinkRef.current = true;
      return;
    }
    const matched = articles.find(
      (a) => a.slug === articleParam || a.id === articleParam
    );
    if (matched) {
      hasAppliedDeepLinkRef.current = true;
      setActiveArticle(matched);
    }
  }, [articles]);

  useEffect(() => {
    const syncLocal = () => {
      const updated = loadBlogArticles();
      setArticles(updated);
      setActiveArticle((prev) =>
        prev ? updated.find((a) => a.id === prev.id) || null : null
      );
    };

    window.addEventListener(BLOG_ARTICLES_UPDATED_EVENT, syncLocal);
    window.addEventListener('storage', syncLocal);

    // Sync public blog articles from Firestore if any exist
    void getBlogArticlesFromFirestore()
      .then((remoteDocs) => {
        if (!remoteDocs || remoteDocs.length === 0) return;
        const local = loadBlogArticles();
        const existingIds = new Set(local.map((a) => a.id));
        const mappedRemote: InsightArticle[] = remoteDocs
          .filter((doc: any) => doc && doc.id && !existingIds.has(String(doc.id)))
          .map((doc: any) => ({
            id: String(doc.id),
            slug: String(doc.slug || doc.id),
            category:
              doc.category === 'Marketing' || doc.category === 'Crescimento Digital'
                ? doc.category
                : 'SEO Local',
            title: String(doc.title || 'Artigo Guiaponto'),
            subtitle: String(doc.excerpt || ''),
            excerpt: String(doc.excerpt || ''),
            publishedAt: 'Publicado',
            isoDate: new Date().toISOString().slice(0, 10),
            readTime: String(doc.readTime || '5 min de leitura'),
            author: {
              name: String(doc.authorName || 'Equipe Guiaponto'),
              role: 'Editorial Guiaponto'
            },
            coverImage: String(doc.coverImage || local[0]?.coverImage || ''),
            coverAlt: String(doc.title || 'Capa do artigo Guiaponto'),
            featured: Boolean(doc.featured),
            impactMetric: 'Guia Prático Guiaponto',
            sections: [
              {
                heading: 'Resumo Executivo',
                paragraphs: [String(doc.excerpt || '')]
              }
            ],
            actionChecklist: [
              'Aplicar as recomendações na vitrine do seu negócio no Guiaponto'
            ]
          }));

        if (mappedRemote.length > 0) {
          setArticles([...mappedRemote, ...local]);
        }
      })
      .catch(() => {
        // Fallback silently to local editorial catalog
      });

    return () => {
      window.removeEventListener(BLOG_ARTICLES_UPDATED_EVENT, syncLocal);
      window.removeEventListener('storage', syncLocal);
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && activeArticle) {
        if (isReadingMode) {
          setIsReadingMode(false);
        } else {
          setActiveArticle(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeArticle, isReadingMode]);

  useEffect(() => {
    if (!activeArticle) {
      setIsReadingMode(false);
      setReadProgress(0);
      return;
    }

    const handleScroll = () => {
      const scrollTop = window.scrollY;
      const docHeight =
        document.documentElement.scrollHeight - window.innerHeight;
      if (docHeight <= 0) {
        setReadProgress(0);
        return;
      }
      const percent = Math.min(100, Math.max(0, (scrollTop / docHeight) * 100));
      setReadProgress(percent);
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [activeArticle, isReadingMode]);

  useEffect(() => {
    if (activeArticle) {
      applyDynamicArticleHeadSeo(activeArticle);
    } else {
      applyBlogIndexHeadSeo(selectedCategory);
    }
    return () => {
      restoreDefaultSiteHeadSeo();
    };
  }, [activeArticle, selectedCategory]);

  const categoryCounts = useMemo(() => {
    const counts: Record<BlogCategoryFilter, number> = {
      Todos: articles.length,
      'SEO Local': 0,
      Marketing: 0,
      'Crescimento Digital': 0
    };
    for (const art of articles) {
      if (art.category in counts) {
        counts[art.category] += 1;
      }
    }
    return counts;
  }, [articles]);

  const filteredArticles = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    const matched = articles.filter((article) => {
      const matchesCategory =
        selectedCategory === 'Todos' || article.category === selectedCategory;
      if (!matchesCategory) return false;

      if (!normalizedQuery) return true;

      const haystack = [
        article.title,
        article.subtitle,
        article.excerpt,
        article.category,
        article.author.name,
        ...(article.seo?.focusKeywords || [])
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(normalizedQuery);
    });

    if (sortBy === 'readTime') {
      return [...matched].sort((a, b) => {
        const minsA = parseInt(a.readTime, 10) || 5;
        const minsB = parseInt(b.readTime, 10) || 5;
        return minsA - minsB;
      });
    }

    return [...matched].sort((a, b) => (b.isoDate || '').localeCompare(a.isoDate || ''));
  }, [articles, selectedCategory, searchQuery, sortBy]);

  const leadArticle =
    filteredArticles.find((a) => a.featured) || filteredArticles[0] || null;
  const gridArticles = leadArticle
    ? filteredArticles.filter((a) => a.id !== leadArticle.id)
    : [];

  const handleImageError = (articleId: string) => {
    setFailedImages((prev) => ({ ...prev, [articleId]: true }));
  };

  const toggleChecklistStep = (articleId: string, stepIndex: number) => {
    const key = `${articleId}-${stepIndex}`;
    setCheckedSteps((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const openArticle = (article: InsightArticle) => {
    setActiveArticle(article);
    setReadProgress(0);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeArticle = () => {
    setIsReadingMode(false);
    setActiveArticle(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNextArticle = () => {
    if (!activeArticle || filteredArticles.length === 0) return;
    const idx = filteredArticles.findIndex((item) => item.id === activeArticle.id);
    const nextIdx = (idx + 1) % filteredArticles.length;
    openArticle(filteredArticles[nextIdx]);
  };

  const relatedArticles = useMemo(() => {
    if (!activeArticle) return [];
    const others = articles.filter((a) => a.id !== activeArticle.id);
    const sameCategory = others.filter((a) => a.category === activeArticle.category);
    const remaining = others.filter((a) => a.category !== activeArticle.category);
    return [...sameCategory, ...remaining].slice(0, 3);
  }, [activeArticle, articles]);

  const readingParagraphClass =
    readingFontSize === 'xlarge'
      ? 'text-[19px] sm:text-[21px] leading-[1.9]'
      : readingFontSize === 'large'
      ? 'text-[17px] sm:text-[19px] leading-[1.85]'
      : 'text-base sm:text-[17px] leading-[1.8]';

  const blogJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    name: 'Blog Guiaponto — Business Insights',
    description:
      'Guias práticos de SEO local, marketing regional e crescimento digital para negócios locais.',
    blogPost: articles.map((article) => buildArticleJsonLd(article))
  };

  const activeArticleSeo = activeArticle
    ? resolveEffectiveArticleSeo(activeArticle)
    : null;

  // Dedicated Article Page View (Normal Editorial + Distraction-Free Reading Mode)
  if (activeArticle) {
    if (isReadingMode) {
      return (
        <div className="min-h-screen bg-[#FAF9F6] text-stone-900 transition-colors duration-300">
          {/* Subtle Top Progress Bar */}
          <div className="fixed top-0 left-0 right-0 h-1 bg-stone-200/70 z-50">
            <div
              className="h-full bg-[#FE3A18] transition-[width] duration-150 ease-out"
              style={{ width: `${readProgress}%` }}
            />
          </div>

          {/* Minimal Distraction-Free Reading Toolbar */}
          <header className="sticky top-0 z-40 bg-[#FAF9F6]/95 backdrop-blur-md border-b border-stone-200/80">
            <div className="max-w-3xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-stone-500 min-w-0">
                <AlignLeft className="w-4 h-4 text-[#FE3A18] shrink-0" />
                <span className="font-bold text-stone-800 whitespace-nowrap">
                  Modo Leitura
                </span>
                <span aria-hidden="true" className="hidden sm:inline text-stone-300">
                  ·
                </span>
                <span className="hidden sm:inline truncate">
                  {activeArticle.readTime}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {/* Typography Size Controls */}
                <div
                  className="inline-flex items-center rounded-xl border border-stone-200 bg-white p-0.5"
                  aria-label="Tamanho da fonte"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setReadingFontSize((prev) =>
                        prev === 'xlarge' ? 'large' : 'normal'
                      )
                    }
                    disabled={readingFontSize === 'normal'}
                    title="Diminuir fonte"
                    aria-label="Diminuir tamanho da fonte"
                    className="px-2 py-1.5 rounded-lg text-xs font-bold text-stone-600 hover:bg-stone-100 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed inline-flex items-center gap-0.5"
                  >
                    <Minus className="w-3 h-3" />
                    <span>A</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setReadingFontSize((prev) =>
                        prev === 'normal' ? 'large' : 'xlarge'
                      )
                    }
                    disabled={readingFontSize === 'xlarge'}
                    title="Aumentar fonte"
                    aria-label="Aumentar tamanho da fonte"
                    className="px-2 py-1.5 rounded-lg text-xs font-bold text-stone-600 hover:bg-stone-100 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed inline-flex items-center gap-0.5"
                  >
                    <span>A</span>
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setIsReadingMode(false)}
                  aria-pressed={true}
                  className="px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Sair do Modo Leitura</span>
                </button>
              </div>
            </div>
          </header>

          {/* Centered Pure-Text Reading Column */}
          <main className="max-w-[68ch] mx-auto px-5 sm:px-8 py-10 sm:py-16">
            <article className="space-y-8 sm:space-y-10">
              <header className="space-y-4 pb-8 border-b border-stone-200/80">
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-stone-500">
                  <span className="font-bold text-[#FE3A18]">
                    {activeArticle.category}
                  </span>
                  <span aria-hidden="true">·</span>
                  <time dateTime={activeArticle.isoDate}>
                    {activeArticle.publishedAt}
                  </time>
                  <span aria-hidden="true">·</span>
                  <span>{activeArticle.readTime}</span>
                </div>

                <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-stone-900 leading-[1.2] text-balance">
                  {activeArticle.title}
                </h1>

                <p className="text-lg sm:text-xl text-stone-600 leading-relaxed">
                  {activeArticle.subtitle}
                </p>

                <p className="text-xs sm:text-sm text-stone-500 pt-1">
                  Por <strong className="text-stone-800">{activeArticle.author.name}</strong>
                  {' — '}
                  {activeArticle.author.role}
                </p>
              </header>

              <div className="space-y-9">
                {activeArticle.sections.map((section, idx) => (
                  <section key={idx} className="space-y-4">
                    <h2 className="text-xl sm:text-2xl font-black text-stone-900 tracking-tight leading-snug">
                      {section.heading}
                    </h2>
                    {section.paragraphs.map((paragraph, pIdx) => (
                      <p
                        key={pIdx}
                        className={`text-stone-800 ${readingParagraphClass}`}
                      >
                        {paragraph}
                      </p>
                    ))}
                  </section>
                ))}
              </div>

              {activeArticle.actionChecklist.length > 0 && (
                <section className="pt-8 border-t border-stone-200/80 space-y-4">
                  <h2 className="text-lg sm:text-xl font-black text-stone-900">
                    Resumo prático
                  </h2>
                  <ul className="space-y-2.5 list-disc pl-5 text-stone-700">
                    {activeArticle.actionChecklist.map((step, idx) => (
                      <li key={idx} className={readingParagraphClass}>
                        {step}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <footer className="pt-8 border-t border-stone-200/80 flex flex-wrap items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => setIsReadingMode(false)}
                  className="text-xs sm:text-sm font-bold text-stone-600 hover:text-stone-900 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Voltar à visualização completa</span>
                </button>

                <button
                  type="button"
                  onClick={handleNextArticle}
                  className="text-xs sm:text-sm font-bold text-[#FE3A18] hover:text-[#e33315] inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Próximo artigo</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </footer>
            </article>
          </main>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-slate-50 text-slate-900">
        {/* Reading Progress Bar */}
        <div className="fixed top-0 left-0 right-0 h-1 bg-slate-200/60 z-50">
          <div
            className="h-full bg-[#FE3A18] transition-[width] duration-150 ease-out"
            style={{ width: `${readProgress}%` }}
          />
        </div>

        {/* Sticky Article Header */}
        <header className="sticky top-0 z-40 backdrop-blur-md bg-white/95 border-b border-slate-200/80 shadow-xs">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-20 flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
              <button
                type="button"
                onClick={closeArticle}
                className="px-3 sm:px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="sm:hidden">Artigos</span>
                <span className="hidden sm:inline">Voltar ao Blog</span>
              </button>

              <div className="hidden md:flex items-center gap-2 text-xs font-semibold text-slate-500 truncate">
                <span className="font-bold text-[#FE3A18] shrink-0">
                  {activeArticle.category}
                </span>
                <span className="text-slate-300">/</span>
                <span className="truncate text-slate-700 font-bold">
                  {activeArticle.title}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsReadingMode(true)}
                aria-pressed={false}
                className="px-3.5 sm:px-4 py-2.5 rounded-xl border border-slate-300 bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-xs"
              >
                <AlignLeft className="w-3.5 h-3.5 text-[#FE3A18]" />
                <span>Modo Leitura</span>
              </button>

              <button
                type="button"
                onClick={onOpenDirectory}
                className="hidden lg:inline-flex px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Search className="w-3.5 h-3.5 text-[#FE3A18]" />
                <span>Buscar negócios</span>
              </button>

              <button
                type="button"
                onClick={onOpenRegisterModal}
                className="hidden sm:inline-flex px-4 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white text-xs font-extrabold shadow-md shadow-[#FE3A18]/20 items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Cadastrar meu negócio</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </header>

        {/* Full Article Page with Editorial Sidebar */}
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
            {/* Primary Article Content */}
            <article className="lg:col-span-8 bg-white rounded-3xl border border-slate-200/90 shadow-2xs overflow-hidden">
              <div className="p-5 sm:p-10 space-y-7 sm:space-y-8">
                {/* Article Meta + Reading Mode Trigger */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                    <span className="font-bold text-[#FE3A18]">
                      {activeArticle.category}
                    </span>
                    <span aria-hidden="true">·</span>
                    <time dateTime={activeArticle.isoDate}>
                      {activeArticle.publishedAt}
                    </time>
                    <span aria-hidden="true">·</span>
                    <span>{activeArticle.readTime}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsReadingMode(true)}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-900 text-slate-700 hover:text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <AlignLeft className="w-3.5 h-3.5" />
                    <span>Modo Leitura</span>
                  </button>
                </div>

                {/* Title & Subtitle */}
                <div className="space-y-4">
                  <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-slate-900 leading-tight text-balance">
                    {activeArticle.title}
                  </h1>
                  <p className="text-base sm:text-lg text-slate-600 leading-relaxed">
                    {activeArticle.subtitle}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 text-xs text-slate-500 border-t border-slate-100">
                    <span>
                      Escrito por{' '}
                      <strong className="text-slate-900">
                        {activeArticle.author.name}
                      </strong>{' '}
                      ({activeArticle.author.role})
                    </span>
                    <span className="font-mono tabular-nums font-bold text-emerald-700">
                      {activeArticle.impactMetric}
                    </span>
                  </div>

                  {/* Social Sharing Bar */}
                  <div className="pt-2">
                    <ArticleShareButtons
                      id={activeArticle.id}
                      slug={activeArticle.slug}
                      title={activeArticle.title}
                      variant="inline"
                    />
                  </div>
                </div>

                {/* Cover Image */}
                <div className="aspect-[16/9] w-full rounded-2xl overflow-hidden bg-slate-100 border border-slate-200/80">
                  {!failedImages[activeArticle.id] && Boolean(activeArticle.coverImage?.trim()) ? (
                    <img
                      src={activeArticle.coverImage.trim()}
                      alt={activeArticle.coverAlt}
                      fetchPriority="high"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={() => handleImageError(activeArticle.id)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-slate-900 flex items-center justify-center text-white p-6">
                      <BookOpen className="w-10 h-10 text-[#FE3A18]" />
                    </div>
                  )}
                </div>

                {/* Article Sections */}
                <div className="space-y-8">
                  {activeArticle.sections.map((section, idx) => (
                    <section
                      key={idx}
                      id={`article-section-${idx}`}
                      className="space-y-3 scroll-mt-28"
                    >
                      <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                        {section.heading}
                      </h2>
                      {section.paragraphs.map((paragraph, pIdx) => (
                        <p
                          key={pIdx}
                          className="text-slate-700 text-base leading-relaxed max-w-[70ch]"
                        >
                          {paragraph}
                        </p>
                      ))}
                    </section>
                  ))}
                </div>

                {/* Interactive Action Checklist */}
                <div className="pt-6 border-t border-slate-200 space-y-4">
                  <div className="space-y-1">
                    <h2 className="text-lg font-black text-slate-900">
                      Checklist Prático para Aplicar Hoje
                    </h2>
                    <p className="text-xs text-slate-500">
                      Marque os itens à medida que implementar no perfil do seu negócio.
                    </p>
                  </div>

                  <ul className="space-y-2.5">
                    {activeArticle.actionChecklist.map((step, idx) => {
                      const isChecked = Boolean(
                        checkedSteps[`${activeArticle.id}-${idx}`]
                      );
                      return (
                        <li key={idx}>
                          <button
                            type="button"
                            onClick={() => toggleChecklistStep(activeArticle.id, idx)}
                            className={`w-full text-left px-4 py-3 rounded-xl border transition-colors flex items-center gap-3 cursor-pointer ${
                              isChecked
                                ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                                : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100/70'
                            }`}
                          >
                            <span
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                isChecked
                                  ? 'bg-emerald-600 border-emerald-600 text-white'
                                  : 'bg-white border-slate-300'
                              }`}
                            >
                              {isChecked && <Check className="w-3.5 h-3.5" />}
                            </span>
                            <span
                              className={`text-sm font-medium ${
                                isChecked ? 'line-through text-emerald-800' : ''
                              }`}
                            >
                              {step}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                {activeArticleSeo && activeArticleSeo.focusKeywords.length > 0 && (
                  <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-bold text-slate-700">Temas SEO:</span>
                    <span>{activeArticleSeo.focusKeywords.join(' · ')}</span>
                  </div>
                )}

                <div className="pt-5 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <span className="text-xs font-bold text-slate-700">
                    Gostou deste conteúdo? Compartilhe com quem precisa:
                  </span>
                  <ArticleShareButtons
                    id={activeArticle.id}
                    slug={activeArticle.slug}
                    title={activeArticle.title}
                    variant="inline"
                  />
                </div>

                {/* Newsletter Signup at Bottom of Article */}
                <ArticleNewsletterSignup
                  articleSlug={activeArticle.slug}
                  articleTitle={activeArticle.title}
                  articleCategory={activeArticle.category}
                  source="blog-article"
                />
              </div>

              {/* Bottom Article Navigation Footer */}
              <footer className="px-5 sm:px-10 py-5 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleNextArticle}
                  className="text-xs sm:text-sm font-bold text-slate-700 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span>Próximo artigo</span>
                  <ChevronRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={onOpenRegisterModal}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-extrabold text-xs sm:text-sm transition-colors inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>Cadastrar meu negócio</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </footer>
            </article>

            {/* Right Editorial Sidebar (hidden when Modo Leitura is active) */}
            <aside className="lg:col-span-4 space-y-6 lg:sticky lg:top-28">
              {/* Reading Mode Callout Card */}
              <div className="bg-white rounded-3xl border border-slate-200/90 p-5 shadow-2xs space-y-3">
                <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-500">
                  <AlignLeft className="w-4 h-4 text-[#FE3A18]" />
                  <span>Experiência de Leitura</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Prefere ler sem distrações laterais? Ative o Modo Leitura para focar apenas no texto com ajuste de fonte.
                </p>
                <button
                  type="button"
                  onClick={() => setIsReadingMode(true)}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-[#FE3A18] text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <AlignLeft className="w-4 h-4" />
                  <span>Ativar Modo Leitura</span>
                </button>
              </div>

              {/* Social Share Sidebar Card */}
              <ArticleShareButtons
                id={activeArticle.id}
                slug={activeArticle.slug}
                title={activeArticle.title}
                variant="card"
              />

              {/* Table of Contents */}
              {activeArticle.sections.length > 0 && (
                <div className="bg-white rounded-3xl border border-slate-200/90 p-5 shadow-2xs space-y-3">
                  <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-500">
                    <List className="w-4 h-4 text-[#FE3A18]" />
                    <span>Neste Artigo</span>
                  </div>
                  <nav aria-label="Sumário do artigo">
                    <ul className="space-y-1.5">
                      {activeArticle.sections.map((section, idx) => (
                        <li key={idx}>
                          <a
                            href={`#article-section-${idx}`}
                            className="block text-xs font-semibold text-slate-600 hover:text-[#FE3A18] py-1.5 px-2.5 rounded-lg hover:bg-slate-50 transition-colors"
                          >
                            {idx + 1}. {section.heading}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </nav>
                </div>
              )}

              {/* Related Articles */}
              {relatedArticles.length > 0 && (
                <div className="bg-white rounded-3xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
                  <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-500">
                    <BookOpen className="w-4 h-4 text-[#FE3A18]" />
                    <span>Continue Lendo</span>
                  </div>
                  <div className="space-y-3">
                    {relatedArticles.map((related) => (
                      <button
                        key={related.id}
                        type="button"
                        onClick={() => openArticle(related)}
                        className="w-full text-left p-3 rounded-2xl border border-slate-100 hover:border-[#FE3A18]/40 hover:bg-slate-50 transition-all cursor-pointer group space-y-1"
                      >
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
                          <span className="text-[#FE3A18] font-bold">
                            {related.category}
                          </span>
                          <span>·</span>
                          <span>{related.readTime}</span>
                        </div>
                        <p className="text-xs sm:text-sm font-bold text-slate-900 group-hover:text-[#FE3A18] transition-colors line-clamp-2">
                          {related.title}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Business Conversion Card */}
              <div className="bg-slate-900 text-white rounded-3xl p-6 space-y-4 shadow-lg">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-[#FE3A18]">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Guiaponto para Negócios</span>
                </span>
                <h3 className="text-lg font-black leading-snug">
                  Coloque essas dicas em prática no perfil da sua empresa
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Cadastre seu negócio gratuitamente e comece a receber clientes direto no WhatsApp.
                </p>
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={onOpenRegisterModal}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span>Cadastrar meu negócio</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={onOpenDirectory}
                    className="w-full py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>Buscar negócios</span>
                  </button>
                </div>
              </div>
            </aside>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(blogJsonLd) }}
      />

      {/* Sticky Blog Navigation Header */}
      <header className="sticky top-0 z-40 backdrop-blur-md bg-white/95 border-b border-slate-200/80 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-20 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-5 min-w-0">
            <button
              type="button"
              onClick={onBackToHome}
              className="px-3 sm:px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="sm:hidden">Voltar</span>
              <span className="hidden sm:inline">Voltar à Home</span>
            </button>

            <div className="hidden sm:flex items-center gap-2 text-sm font-black text-slate-900 truncate">
              <BookOpen className="w-4 h-4 text-[#FE3A18] shrink-0" />
              <span>Blog Guiaponto</span>
              <span className="text-slate-300 font-normal">/</span>
              <span className="text-xs font-semibold text-slate-500">
                Business Insights
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenDirectory}
              className="hidden sm:inline-flex px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-[#FE3A18]" />
              <span>Buscar negócios</span>
            </button>
            <button
              type="button"
              onClick={onOpenRegisterModal}
              className="px-3.5 sm:px-5 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white text-xs font-extrabold shadow-md shadow-[#FE3A18]/20 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Cadastrar meu negócio</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-16 space-y-10 sm:space-y-12">
        {/* Editorial Hero + Filter & Search Toolbar */}
        <section className="space-y-8 border-b border-slate-200 pb-10">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="space-y-3 max-w-3xl">
              <div className="inline-flex items-center gap-2 text-xs font-bold tracking-wider uppercase text-[#FE3A18]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Blog Editorial Guiaponto</span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="text-slate-500 font-semibold">
                  {articles.length} artigos publicados
                </span>
              </div>
              <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-slate-900 leading-tight text-balance">
                Estratégias Reais de Marketing Local, SEO e Conversão
              </h1>
              <p className="text-slate-600 text-base sm:text-lg leading-relaxed">
                Explore todos os guias práticos preparados para ajudar empresas de todo o Brasil a aparecerem no topo das buscas e transformarem visitas em contatos no WhatsApp.
              </p>
            </div>
          </div>

          {/* Filter & Search Bar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Category Filter Tabs */}
            <div
              role="tablist"
              aria-label="Filtrar artigos do blog por categoria"
              className="flex flex-wrap items-center gap-1.5 p-1.5 bg-white border border-slate-200 rounded-2xl shadow-2xs w-full lg:w-auto"
            >
              {CATEGORY_OPTIONS.map((category) => {
                const isActive = selectedCategory === category;
                const count = categoryCounts[category];
                return (
                  <button
                    key={category}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setSelectedCategory(category)}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-2 ${
                      isActive
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <span>{category}</span>
                    <span
                      className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-md ${
                        isActive
                          ? 'bg-white/15 text-white'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Search & Sort Controls */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto">
              <div className="relative w-full sm:min-w-[260px] flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar por tema, palavra-chave..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-slate-200 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#FE3A18] focus:border-[#FE3A18]"
                />
              </div>

              <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2">
                <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <select
                  aria-label="Ordenar artigos"
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(e.target.value === 'readTime' ? 'readTime' : 'recent')
                  }
                  className="bg-transparent text-xs font-bold text-slate-700 focus:outline-none cursor-pointer"
                >
                  <option value="recent">Mais recentes</option>
                  <option value="readTime">Leitura mais rápida</option>
                </select>
              </div>
            </div>
          </div>
        </section>

        {/* Filtered Results Summary */}
        {filteredArticles.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
              <BookOpen className="w-7 h-7" />
            </div>
            <h2 className="text-xl font-black text-slate-900">
              Nenhum artigo encontrado para esse filtro
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Tente buscar por outro termo ou redefinir o filtro de categoria para visualizar todos os guias do Blog Guiaponto.
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('Todos');
                setSearchQuery('');
              }}
              className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-[#FE3A18] text-white text-xs font-bold transition-colors cursor-pointer"
            >
              Limpar filtros e mostrar todos
            </button>
          </div>
        ) : (
          <div className="space-y-10">
            {/* Lead Featured Article */}
            {leadArticle && (
              <article className="bg-white rounded-3xl border border-slate-200/90 overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch group transition-colors hover:border-slate-300 shadow-2xs">
                <div className="lg:col-span-7 relative min-h-[260px] sm:min-h-[360px] bg-slate-900 overflow-hidden">
                  {!failedImages[leadArticle.id] && Boolean(leadArticle.coverImage?.trim()) ? (
                    <img
                      src={leadArticle.coverImage.trim()}
                      alt={leadArticle.coverAlt}
                      fetchPriority="high"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={() => handleImageError(leadArticle.id)}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <div className="w-full h-full min-h-[280px] bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950 flex flex-col items-center justify-center p-8 text-center text-white space-y-3">
                      <BookOpen className="w-10 h-10 text-[#FE3A18]" />
                      <p className="text-sm font-bold max-w-xs">{leadArticle.title}</p>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 p-5 sm:p-10 flex flex-col justify-between gap-6 min-w-0">
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                      <span className="font-bold text-[#FE3A18]">
                        {leadArticle.category}
                      </span>
                      <span aria-hidden="true">·</span>
                      <time dateTime={leadArticle.isoDate}>
                        {leadArticle.publishedAt}
                      </time>
                      <span aria-hidden="true">·</span>
                      <span>{leadArticle.readTime}</span>
                    </div>

                    <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900 leading-tight text-balance">
                      <button
                        type="button"
                        onClick={() => openArticle(leadArticle)}
                        className="text-left hover:text-[#FE3A18] transition-colors cursor-pointer"
                      >
                        {leadArticle.title}
                      </button>
                    </h2>

                    <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
                      {leadArticle.excerpt}
                    </p>

                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <span className="font-semibold text-slate-800">
                        Por {leadArticle.author.name}
                      </span>
                      <span className="font-mono tabular-nums font-bold text-emerald-700">
                        {leadArticle.impactMetric}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => openArticle(leadArticle)}
                      className="w-full sm:w-auto justify-center px-5 py-3 rounded-xl bg-slate-900 hover:bg-[#FE3A18] text-white font-bold text-xs sm:text-sm transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <span>Ler Artigo Completo</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <span className="text-xs text-slate-400 font-medium hidden sm:inline">
                      Inclui checklist prático
                    </span>
                  </div>
                </div>
              </article>
            )}

            {/* Articles Grid */}
            {gridArticles.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                {gridArticles.map((article) => (
                  <article
                    key={article.id}
                    className="bg-white rounded-3xl border border-slate-200/90 overflow-hidden flex flex-col justify-between group hover:border-slate-300 transition-colors shadow-2xs"
                  >
                    <div>
                      <div className="aspect-[4/3] w-full bg-slate-100 overflow-hidden relative">
                        {!failedImages[article.id] && Boolean(article.coverImage?.trim()) ? (
                          <img
                            src={article.coverImage.trim()}
                            alt={article.coverAlt}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            onError={() => handleImageError(article.id)}
                            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-950 flex flex-col items-center justify-center p-6 text-center text-white space-y-2">
                            <BookOpen className="w-8 h-8 text-[#FE3A18]" />
                            <span className="text-xs font-bold">{article.category}</span>
                          </div>
                        )}
                      </div>

                      <div className="p-6 sm:p-7 space-y-3">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                          <span className="font-bold text-[#FE3A18]">
                            {article.category}
                          </span>
                          <span aria-hidden="true">·</span>
                          <time dateTime={article.isoDate}>{article.publishedAt}</time>
                          <span aria-hidden="true">·</span>
                          <span>{article.readTime}</span>
                        </div>

                        <h3 className="text-lg sm:text-xl font-black tracking-tight text-slate-900 leading-snug text-balance">
                          <button
                            type="button"
                            onClick={() => openArticle(article)}
                            className="text-left hover:text-[#FE3A18] transition-colors cursor-pointer"
                          >
                            {article.title}
                          </button>
                        </h3>

                        <p className="text-slate-600 text-sm leading-relaxed line-clamp-3">
                          {article.excerpt}
                        </p>
                      </div>
                    </div>

                    <div className="px-6 sm:px-7 pb-6 sm:pb-7 pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                      <span className="text-xs font-mono tabular-nums font-semibold text-slate-500 truncate">
                        {article.impactMetric}
                      </span>
                      <button
                        type="button"
                        onClick={() => openArticle(article)}
                        className="text-xs font-extrabold text-slate-900 hover:text-[#FE3A18] inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>Ler artigo</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Newsletter Section inside Blog Page */}
        <GrowthTipsNewsletter />
      </main>
    </div>
  );
}
