/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  ADMIN_EMAILS_LABEL,
  isAdminEmail,
  useFirebase,
} from '../../contexts/FirebaseContext';

export type PanelRole = 'user' | 'admin';

interface PanelAuthGateProps {
  requiredRole: PanelRole;
  allowedRoles?: ReadonlyArray<PanelRole>;
  onBackToHome: () => void;
  onSwitchToUserPanel?: () => void;
  onOpenRegister?: () => void;
  pendingBusinessName?: string;
  children: React.ReactNode;
}

function GoogleIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 5c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 1.09 14.97 0 12 0 7.31 0 3.25 2.69 1.27 6.61l3.67 2.84C5.8 6.86 8.65 5 12 5z"
      />
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.71 2.88c2.17-2 3.71-4.94 3.71-8.7z"
      />
      <path
        fill="#FBBC05"
        d="M4.94 14.55c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09L1.27 7.53C.46 9.15 0 10.97 0 12.46s.46 3.31 1.27 4.93l3.67-2.84z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.71-2.88c-1.08.72-2.45 1.16-4.22 1.16-3.35 0-6.2-1.86-7.06-4.45l-3.67 2.84C3.25 21.31 7.31 24 12 24z"
      />
    </svg>
  );
}

export const PanelAuthGate: React.FC<PanelAuthGateProps> = ({
  requiredRole,
  allowedRoles,
  onBackToHome,
  onSwitchToUserPanel,
  onOpenRegister,
  pendingBusinessName,
  children,
}) => {
  const {
    user,
    profile,
    authReady,
    profileLoading,
    profileError,
    isAuthenticated,
    isRegisteredUser,
    isAdmin,
    isDevBypass,
    accessRole,
    isSigningIn,
    authError,
    signInWithGoogle,
    switchGoogleAccount,
    refreshProfile,
    signOut,
  } = useFirebase();

  const isAdminPanel =
    requiredRole === 'admin' ||
    Boolean(allowedRoles && allowedRoles.length === 1 && allowedRoles[0] === 'admin');

  const isAuthorizedAdminUser = Boolean(
    isAuthenticated &&
      user?.emailVerified &&
      isAdminEmail(user?.email) &&
      isAdmin &&
      accessRole === 'admin'
  );
  const currentRole: 'guest' | PanelRole = !isRegisteredUser
    ? 'guest'
    : isAuthorizedAdminUser
    ? 'admin'
    : 'user';
  const effectiveAllowedRoles: ReadonlyArray<PanelRole> =
    allowedRoles && allowedRoles.length > 0
      ? allowedRoles
      : requiredRole === 'admin'
      ? ['admin']
      : ['user', 'admin'];
  const hasRoleAccess =
    currentRole !== 'guest' && effectiveAllowedRoles.includes(currentRole);

  // 1. Wait for Firebase Auth initialization before deciding access
  if (!authReady || (isAuthenticated && profileLoading && !profile)) {
    return (
      <div
        className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 gap-4"
        role="status"
        aria-live="polite"
      >
        <div className="w-14 h-14 rounded-2xl bg-[#FE3A18]/20 border border-[#FE3A18]/40 flex items-center justify-center">
          <Loader2 className="w-7 h-7 text-[#FE3A18] animate-spin" />
        </div>
        <div className="text-center space-y-1">
          <p className="text-sm font-black tracking-tight">
            {isAdminPanel
              ? 'Verificando credenciais do Administrador Master...'
              : 'Verificando cadastro e sessão do usuário...'}
          </p>
          <p className="text-xs text-slate-400">
            Validando permissões de acesso e sincronizando perfil.
          </p>
        </div>
      </div>
    );
  }

  // 2. Authenticated Firebase user with an explicit blocking profile validation error -> allow retry or sign out
  if (isAuthenticated && user && !profile && profileError) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden">
          <div className="bg-gradient-to-br from-[#FE3A18] to-rose-600 p-6 sm:p-7 text-white">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-[11px] font-bold uppercase tracking-wider mb-3">
              <AlertCircle className="w-3.5 h-3.5" />
              <span>Cadastro em Validação</span>
            </div>
            <h1 className="text-2xl font-black tracking-tight">
              Não foi possível validar seu cadastro
            </h1>
            <p className="text-xs sm:text-sm text-white/85 mt-1.5 leading-relaxed">
              {profileError ||
                'O acesso ao Painel do Usuário exige um cadastro ativo vinculado à sua conta. Tente revalidar sua sessão ou entre com outra conta Google.'}
            </p>
          </div>

          <div className="p-6 sm:p-7 space-y-3">
            <button
              type="button"
              disabled={profileLoading}
              onClick={() => void refreshProfile()}
              className="w-full py-3.5 px-5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Tentar Validar Cadastro Novamente</span>
            </button>

            <button
              type="button"
              onClick={() => void signOut()}
              className="w-full py-3 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sair e Entrar com Outra Conta</span>
            </button>

            <button
              type="button"
              onClick={onBackToHome}
              className="w-full py-3 px-4 rounded-2xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Voltar para a Home Pública</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. Unauthenticated visitor -> Require verified Google Sign-In
  if (!isAuthenticated || !user) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden">
          <div
            className={`p-6 sm:p-7 text-white ${
              isAdminPanel
                ? 'bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900'
                : 'bg-gradient-to-br from-[#FE3A18] to-rose-600'
            }`}
          >
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-[11px] font-bold uppercase tracking-wider mb-3">
              {isAdminPanel ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Acesso Restrito · Admin Master</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  <span>Acesso Exclusivo · Usuários Cadastrados</span>
                </>
              )}
            </div>
            <h1 className="text-2xl font-black tracking-tight">
              {isAdminPanel
                ? 'Autenticação do Painel Admin'
                : 'Login Obrigatório · Painel do Usuário'}
            </h1>
            <p className="text-xs sm:text-sm text-white/85 mt-1.5 leading-relaxed">
              {isAdminPanel
                ? `Área exclusiva para gestão centralizada de usuários e negócios. Entre com uma conta Google administradora autorizada (${ADMIN_EMAILS_LABEL}).`
                : 'O acesso ao Painel do Usuário é permitido apenas para usuários cadastrados. Faça login com sua conta Google verificada para gerenciar seus anúncios, leads e avaliações.'}
            </p>
          </div>

          <div className="p-6 sm:p-7 space-y-4">
            {pendingBusinessName && !isAdminPanel && (
              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2.5">
                <Building2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  O cadastro de <strong>{pendingBusinessName}</strong> está pronto! Faça login com Google abaixo para concluir seu registro e acessar o Painel do Usuário.
                </span>
              </div>
            )}

            {authError && (
              <div
                role="alert"
                className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={isSigningIn}
              onClick={() => void signInWithGoogle('merchant')}
              className={`w-full py-3.5 px-5 rounded-2xl font-extrabold text-sm text-white shadow-lg transition-all flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60 ${
                isAdminPanel
                  ? 'bg-indigo-950 hover:bg-indigo-900 shadow-indigo-950/20'
                  : 'bg-slate-900 hover:bg-slate-800 shadow-slate-900/20'
              }`}
            >
              {isSigningIn ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <GoogleIcon />
              )}
              <span>
                {isSigningIn
                  ? 'Conectando com Google...'
                  : isAdminPanel
                  ? 'Entrar com Google (Administrador)'
                  : 'Entrar com Google (Usuário Cadastrado)'}
              </span>
            </button>

            {!isAdminPanel && onOpenRegister && (
              <button
                type="button"
                onClick={onOpenRegister}
                className="w-full py-3 px-4 rounded-2xl bg-orange-50 hover:bg-orange-100 border border-orange-200 text-[#FE3A18] font-extrabold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Building2 className="w-4 h-4" />
                <span>Ainda não tem cadastro? Cadastrar meu negócio</span>
              </button>
            )}

            <button
              type="button"
              onClick={onBackToHome}
              className="w-full py-3 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Voltar para a Home Pública</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. Enforce role-based access control: reject any non-authorized role (including non-surfads01@gmail.com users on admin routes)
  if (!hasRoleAccess) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden">
          <div className="bg-gradient-to-br from-rose-700 to-slate-900 p-6 sm:p-7 text-white">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-[11px] font-bold uppercase tracking-wider mb-3">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-300" />
              <span>Acesso Restrito · Role &apos;admin&apos; Necessária</span>
            </div>
            <h1 className="text-2xl font-black tracking-tight">
              Acesso Negado ao Painel Admin
            </h1>
            <p className="text-xs sm:text-sm text-rose-100 mt-1.5 leading-relaxed">
              A gestão centralizada de usuários e negócios e as funcionalidades administrativas são exclusivas das contas <strong className="text-white">{ADMIN_EMAILS_LABEL}</strong>.
            </p>
          </div>

          <div className="p-6 sm:p-7 space-y-4">
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={profile?.displayName || 'Usuário'}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-full object-cover border border-slate-300 shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-slate-900 text-white font-black flex items-center justify-center shrink-0">
                    {(profile?.displayName || user.email || 'U').charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-black text-slate-900 truncate">
                    {profile?.displayName || user.displayName || 'Usuário'}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 text-[10px] font-bold uppercase shrink-0">
                Role: {currentRole}
              </span>
            </div>

            {authError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={isSigningIn}
                onClick={() => void switchGoogleAccount('merchant')}
                className="w-full py-3.5 px-4 rounded-2xl bg-indigo-950 hover:bg-indigo-900 disabled:opacity-60 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <RefreshCw className={`w-4 h-4 ${isSigningIn ? 'animate-spin' : ''}`} />
                <span>Trocar para Conta Google Admin</span>
              </button>

              {onSwitchToUserPanel && (
                <button
                  type="button"
                  onClick={onSwitchToUserPanel}
                  className="w-full py-3 px-4 rounded-2xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>Ir para o Painel do Usuário</span>
                </button>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sair da Conta</span>
                </button>
                <button
                  type="button"
                  onClick={onBackToHome}
                  className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Voltar à Home</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 4. Authenticated and authorized
  return <>{children}</>;
};
