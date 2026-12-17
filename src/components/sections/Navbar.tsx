/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import {
  Search,
  Menu,
  X,
  ArrowRight,
  Sparkles,
  BookOpen,
  ShieldCheck,
  LogOut,
} from 'lucide-react';
import { useFirebase } from '../../contexts/FirebaseContext';

interface NavbarProps {
  onOpenRegisterModal: () => void;
  onOpenLoginModal: () => void;
  onOpenExecutiveDashboard: () => void;
  onOpenAdminPanel?: () => void;
  onOpenDirectory?: () => void;
  onOpenBlog?: () => void;
  activeTab: 'business' | 'consumer';
  setActiveTab: (tab: 'business' | 'consumer') => void;
}

export function Navbar({
  onOpenRegisterModal,
  onOpenLoginModal,
  onOpenExecutiveDashboard,
  onOpenAdminPanel,
  onOpenDirectory,
  onOpenBlog,
  setActiveTab: _setActiveTab,
}: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { user, profile, isAuthenticated, canAccessAdminPanel, signOut } = useFirebase();

  const firstName =
    (profile?.displayName || user?.displayName || user?.email || 'Minha Conta')
      .split(' ')[0]
      .slice(0, 16);

  const handleMeuPainelClick = () => {
    if (isAuthenticated) {
      onOpenExecutiveDashboard();
    } else {
      onOpenLoginModal();
    }
  };

  return (
    <header className="sticky top-0 z-40 backdrop-blur-md bg-white/90 border-b border-slate-200/80 transition-all duration-300 shadow-xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-20 flex items-center justify-between gap-2">
        
        {/* Left: Logo, Buscar negócios & Blog */}
        <div className="flex items-center gap-3 sm:gap-6 min-w-0">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center group shrink-0"
            aria-label="Guiaponto — Página inicial"
          >
            <img
              src="/assets/aistudio/LOGO_Guiaponto_74ed481f.png"
              alt="Guiaponto"
              width={140}
              height={45}
              decoding="async"
              fetchPriority="high"
              referrerPolicy="no-referrer"
              className="h-8 sm:h-9 w-auto object-contain group-hover:scale-[1.03] transition-transform"
            />
          </a>

          {/* Buscar negócios & Blog right after logo */}
          <div className="hidden md:flex items-center gap-2">
            {onOpenDirectory && (
              <button
                onClick={onOpenDirectory}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-extrabold text-xs transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5 text-[#FE3A18]" />
                <span>Buscar negócios</span>
              </button>
            )}

            {onOpenBlog && (
              <button
                onClick={onOpenBlog}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-extrabold text-xs transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#FE3A18]" />
                <span>Blog</span>
              </button>
            )}
          </div>
        </div>

        {/* Right Action Buttons */}
        <div className="hidden md:flex items-center gap-2.5 lg:gap-3">
          {canAccessAdminPanel && onOpenAdminPanel && (
            <button
              onClick={onOpenAdminPanel}
              className="px-3.5 py-2.5 rounded-2xl bg-indigo-950 hover:bg-indigo-900 text-emerald-300 font-extrabold text-xs shadow-md transition-all flex items-center gap-1.5 cursor-pointer"
              title="Abrir Painel Admin Master"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Admin</span>
            </button>
          )}

          <button
            onClick={handleMeuPainelClick}
            className="px-4 py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs shadow-md transition-all flex items-center gap-2 cursor-pointer hover:scale-[1.02]"
          >
            <Sparkles className="w-4 h-4 text-[#FE3A18]" />
            <span>Meu painel</span>
          </button>

          {isAuthenticated && user && (
            <div className="flex items-center gap-1.5 pl-1 pr-2 py-1 rounded-2xl bg-slate-100 border border-slate-200">
              <button
                type="button"
                onClick={onOpenExecutiveDashboard}
                className="flex items-center gap-2 px-2 py-1 rounded-xl hover:bg-white transition-colors cursor-pointer"
                title={user.email || 'Conta conectada'}
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={firstName}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 rounded-full object-cover border border-slate-300"
                  />
                ) : (
                  <div className="w-6 h-6 rounded-full bg-[#FE3A18] text-white text-[10px] font-black flex items-center justify-center">
                    {firstName.charAt(0).toUpperCase()}
                  </div>
                )}
                <span className="text-xs font-bold text-slate-800 max-w-[90px] truncate">
                  {firstName}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                title="Sair da conta"
                aria-label="Sair da conta"
                className="p-1.5 rounded-xl text-slate-500 hover:text-rose-600 hover:bg-white transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            onClick={onOpenRegisterModal}
            className="px-6 py-3 rounded-2xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-extrabold text-sm shadow-xl shadow-[#FE3A18]/25 hover:shadow-[#FE3A18]/40 hover:scale-[1.02] active:scale-[0.98] transition-all flex items-center gap-2 cursor-pointer"
          >
            <span>Cadastrar meu negócio</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {/* Mobile Hamburger / Menu Toggle */}
        <div className="flex md:hidden items-center gap-2 shrink-0">
          <button
            onClick={handleMeuPainelClick}
            className="min-w-[44px] min-h-[44px] p-2.5 rounded-xl bg-slate-900 text-white shadow-sm flex items-center justify-center cursor-pointer"
            title="Meu painel"
            aria-label="Meu painel"
          >
            <Sparkles className="w-4 h-4 text-[#FE3A18]" />
          </button>
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="min-w-[44px] min-h-[44px] p-2.5 rounded-xl text-slate-700 hover:bg-slate-100 transition-colors flex items-center justify-center cursor-pointer"
            aria-label={mobileMenuOpen ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
      </div>

      {/* Mobile & Tablet Menu Dropdown */}
      {mobileMenuOpen && (
        <div className="md:hidden absolute top-16 sm:top-20 left-0 right-0 max-h-[calc(100dvh-4.5rem)] overflow-y-auto bg-white border-b border-slate-200 shadow-2xl py-6 px-4 sm:px-6 space-y-4 animate-in fade-in slide-in-from-top-4">
          {isAuthenticated && user && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={firstName}
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-full object-cover border border-emerald-300 shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-emerald-600 text-white font-black text-xs flex items-center justify-center shrink-0">
                    {firstName.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <span className="block text-xs font-black text-slate-900 truncate">
                    {profile?.displayName || user.displayName}
                  </span>
                  <span className="block text-[11px] text-slate-600 truncate">
                    {user.email}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void signOut();
                }}
                className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-rose-600 flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sair</span>
              </button>
            </div>
          )}

          <div className="space-y-3 pt-2">
            {onOpenDirectory && (
              <button
                onClick={() => { setMobileMenuOpen(false); onOpenDirectory(); }}
                className="w-full py-3.5 px-4 rounded-2xl bg-white border-2 border-slate-200 text-slate-900 font-extrabold text-sm flex items-center justify-center gap-2 shadow-xs hover:border-[#FE3A18]/40"
              >
                <Search className="w-4 h-4 text-[#FE3A18]" />
                <span>Buscar negócios</span>
              </button>
            )}

            {onOpenBlog && (
              <button
                onClick={() => { setMobileMenuOpen(false); onOpenBlog(); }}
                className="w-full py-3.5 px-4 rounded-2xl bg-white border-2 border-slate-200 text-slate-900 font-extrabold text-sm flex items-center justify-center gap-2 shadow-xs hover:border-[#FE3A18]/40"
              >
                <BookOpen className="w-4 h-4 text-[#FE3A18]" />
                <span>Blog & Business Insights</span>
              </button>
            )}

            {canAccessAdminPanel && onOpenAdminPanel && (
              <button
                onClick={() => { setMobileMenuOpen(false); onOpenAdminPanel(); }}
                className="w-full py-3.5 px-4 rounded-2xl bg-indigo-950 text-emerald-300 font-extrabold text-sm flex items-center justify-center gap-2 shadow-md"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>Painel Admin Master</span>
              </button>
            )}

            <button
              onClick={() => {
                setMobileMenuOpen(false);
                handleMeuPainelClick();
              }}
              className="w-full py-3.5 px-4 rounded-2xl bg-slate-900 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md"
            >
              <Sparkles className="w-4 h-4 text-[#FE3A18]" />
              <span>Meu painel</span>
            </button>

            <button
              onClick={() => { setMobileMenuOpen(false); onOpenRegisterModal(); }}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#FE3A18] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-[#FE3A18]/30"
            >
              <span>Cadastrar meu negócio</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
