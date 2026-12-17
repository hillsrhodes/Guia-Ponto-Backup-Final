/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Shield, ShieldCheck, ArrowUp, Instagram, Linkedin, Facebook, Youtube, Cookie, FileText } from 'lucide-react';
import { LegalTabType } from '../legal/LegalComplianceHub';

interface FooterProps {
  onGoHome?: () => void;
  onNavigateSection?: (sectionId: string) => void;
  onSelectCategory?: (categoryName: string) => void;
  onOpenDirectory?: () => void;
  onOpenBlog?: () => void;
  onOpenLegalModal?: (tab: LegalTabType) => void;
  onOpenAdminPanel?: () => void;
}

const FOOTER_EXPLORE_CATEGORIES = [
  'Restaurantes & Gastronomia',
  'Casa de Repouso & Cuidado',
  'Imobiliárias & Arquitetura',
  'Oficinas & Automotivo',
  'Serviços Profissionais',
];

const FOOTER_SECTION_LINKS: Array<{ id: string; label: string }> = [
  { id: 'categorias', label: 'Explorar' },
  { id: 'como-funciona', label: 'Como Funciona' },
  { id: 'destaques', label: 'Negócios Destaque' },
  { id: 'planos', label: 'Planos & Preços' },
  { id: 'faq', label: 'Dúvidas Frequentes' },
];

export function Footer({
  onGoHome,
  onNavigateSection,
  onSelectCategory,
  onOpenDirectory,
  onOpenBlog,
  onOpenLegalModal,
  onOpenAdminPanel,
}: FooterProps = {}) {
  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSectionClick = (sectionId: string) => {
    if (onNavigateSection) {
      onNavigateSection(sectionId);
      return;
    }
    const target = document.getElementById(sectionId);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleCategoryClick = (categoryName: string) => {
    if (onSelectCategory) {
      onSelectCategory(categoryName);
    } else if (onOpenDirectory) {
      onOpenDirectory();
    }
  };

  return (
    <footer className="bg-slate-950 text-slate-400 py-16 border-t border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Main Footer Links */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-10 mb-12">
          
          {/* Brand Info & Social Media */}
          <div className="lg:col-span-2 space-y-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  if (onGoHome) {
                    onGoHome();
                  } else {
                    scrollToTop();
                  }
                }}
                aria-label="Guiaponto — Voltar à página inicial"
                className="h-10 flex items-center justify-center hover:opacity-90 transition-opacity cursor-pointer bg-transparent border-0 p-0"
              >
                <img
                  src="/assets/aistudio/LOGO_Guiaponto_74ed481f.png"
                  alt="Guiaponto"
                  loading="lazy"
                  decoding="async"
                  width={140}
                  height={42}
                  referrerPolicy="no-referrer"
                  className="h-10 w-auto object-contain"
                />
              </button>
            </div>
            <p className="text-sm text-slate-300 max-w-sm leading-relaxed">
              Simples e inteligente: o Guiaponto transforma a experiência entre negócios e pessoas da sua cidade, posiciona empresas no Google e abre conversa direto no WhatsApp.
            </p>

            {/* Social Media Section */}
            <div className="space-y-3">
              <span className="block text-xs font-bold uppercase tracking-wider text-slate-300">Redes Sociais Oficiais</span>
              <div className="flex items-center gap-3">
                <a
                  href="https://instagram.com/guiaponto"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-11 h-11 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-300 hover:text-white hover:bg-[#FE3A18] hover:border-[#FE3A18] hover:scale-110 transition-all duration-300 shadow-md cursor-pointer"
                  title="Instagram Guiaponto"
                >
                  <Instagram className="w-5 h-5" />
                </a>
                <a
                  href="https://linkedin.com/company/guiaponto"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-11 h-11 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-300 hover:text-white hover:bg-[#FE3A18] hover:border-[#FE3A18] hover:scale-110 transition-all duration-300 shadow-md cursor-pointer"
                  title="LinkedIn Guiaponto"
                >
                  <Linkedin className="w-5 h-5" />
                </a>
                <a
                  href="https://facebook.com/guiaponto"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-11 h-11 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-300 hover:text-white hover:bg-[#FE3A18] hover:border-[#FE3A18] hover:scale-110 transition-all duration-300 shadow-md cursor-pointer"
                  title="Facebook Guiaponto"
                >
                  <Facebook className="w-5 h-5" />
                </a>
                <a
                  href="https://www.youtube.com/@guiaponto"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-11 h-11 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-300 hover:text-white hover:bg-[#FE3A18] hover:border-[#FE3A18] hover:scale-110 transition-all duration-300 shadow-md cursor-pointer"
                  title="YouTube Guiaponto"
                >
                  <Youtube className="w-5 h-5" />
                </a>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500 pt-2">
              <Shield className="w-4 h-4 text-emerald-400" />
              <span>Ambiente seguro, verificado e adequado à LGPD</span>
            </div>
          </div>

          {/* Links 1 */}
          <div className="space-y-3">
            <h4 className="text-sm font-bold uppercase tracking-wider text-white">Navegação</h4>
            <ul className="space-y-2 text-sm">
              {onOpenDirectory && (
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                      onOpenDirectory();
                    }}
                    className="text-[#FE3A18] hover:text-white font-bold transition-colors cursor-pointer flex items-center gap-1.5 text-left"
                  >
                    <span>Buscar negócios</span>
                  </button>
                </li>
              )}
              {FOOTER_SECTION_LINKS.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => handleSectionClick(item.id)}
                    className="hover:text-white transition-colors cursor-pointer text-left"
                  >
                    {item.label}
                  </button>
                </li>
              ))}
              <li>
                {onOpenBlog ? (
                  <button
                    type="button"
                    onClick={() => {
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                      onOpenBlog();
                    }}
                    className="hover:text-white transition-colors cursor-pointer text-left"
                  >
                    Blog &amp; Business Insights
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSectionClick('business-insights')}
                    className="hover:text-white transition-colors cursor-pointer text-left"
                  >
                    Business Insights
                  </button>
                )}
              </li>
              {onOpenAdminPanel && (
                <li className="pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                      onOpenAdminPanel();
                    }}
                    className="text-emerald-400 hover:text-white font-bold transition-colors cursor-pointer flex items-center gap-1.5 text-left"
                  >
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Painel Admin</span>
                  </button>
                </li>
              )}
            </ul>
          </div>

          {/* Links 2 */}
          <div className="space-y-3">
            <h4 className="text-sm font-bold uppercase tracking-wider text-white">Explorar Negócios</h4>
            <ul className="space-y-2 text-sm">
              {FOOTER_EXPLORE_CATEGORIES.map((categoryName) => (
                <li key={categoryName}>
                  <button
                    type="button"
                    onClick={() => handleCategoryClick(categoryName)}
                    className="hover:text-white transition-colors cursor-pointer text-left"
                  >
                    {categoryName}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Links 3: Legal & LGPD */}
          <div className="space-y-3">
            <h4 className="text-sm font-bold uppercase tracking-wider text-white">Legal, Privacidade & LGPD</h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => onOpenLegalModal?.('terms')}
                  className="hover:text-white transition-colors cursor-pointer flex items-center gap-2 text-left"
                >
                  <FileText className="w-3.5 h-3.5 text-[#FE3A18] shrink-0" />
                  <span>Termos de Uso</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onOpenLegalModal?.('privacy')}
                  className="hover:text-white transition-colors cursor-pointer flex items-center gap-2 text-left"
                >
                  <Shield className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Política de Privacidade (LGPD)</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onOpenLegalModal?.('cookies')}
                  className="hover:text-white transition-colors cursor-pointer flex items-center gap-2 text-left"
                >
                  <Cookie className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Política de Cookies</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onOpenLegalModal?.('cookies')}
                  className="mt-1 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-bold text-slate-200 hover:text-white transition-all cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Cookie className="w-3.5 h-3.5 text-[#FE3A18]" />
                  <span>Gerenciar Cookies</span>
                </button>
              </li>
            </ul>
          </div>

        </div>

        {/* Bottom Bar */}
        <div className="pt-8 border-t border-slate-900 flex flex-col lg:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-4 text-center sm:text-left">
            <p>© {new Date().getFullYear()} Guiaponto Brasil. Todos os direitos reservados.</p>
            <div className="flex flex-wrap items-center justify-center gap-3 text-slate-400 font-semibold">
              <button
                type="button"
                onClick={() => onOpenLegalModal?.('privacy')}
                className="hover:text-white underline cursor-pointer"
              >
                Privacidade
              </button>
              <span>•</span>
              <button
                type="button"
                onClick={() => onOpenLegalModal?.('terms')}
                className="hover:text-white underline cursor-pointer"
              >
                Termos de Uso
              </button>
              <span>•</span>
              <button
                type="button"
                onClick={() => onOpenLegalModal?.('cookies')}
                className="hover:text-white underline cursor-pointer"
              >
                Política de Cookies
              </button>
              {onOpenAdminPanel && (
                <>
                  <span>•</span>
                  <button
                    type="button"
                    onClick={() => {
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                      onOpenAdminPanel();
                    }}
                    className="inline-flex items-center gap-1 text-emerald-400 hover:text-white underline cursor-pointer font-bold"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Painel Admin</span>
                  </button>
                </>
              )}
            </div>
          </div>
          
          <button
            onClick={scrollToTop}
            className="p-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white transition-colors flex items-center gap-2 cursor-pointer"
          >
            <span>Voltar ao topo</span>
            <ArrowUp className="w-4 h-4" />
          </button>
        </div>

      </div>
    </footer>
  );
}
