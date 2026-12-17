/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  X,
  ArrowRight,
  MapPin,
  ShieldCheck,
  Building2,
  Award,
  LogOut,
  CheckCircle2,
  Loader2,
  AlertCircle,
  Mail,
  Lock,
  KeyRound,
  ExternalLink,
} from 'lucide-react';
import {
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { auth } from '../../firebase';
import { ADMIN_EMAILS_LABEL, useFirebase } from '../../contexts/FirebaseContext';

interface LoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginMerchant?: () => void;
  onLoginAdmin?: () => void;
  onLoginContributor?: () => void;
}

export function LoginModal({
  isOpen,
  onClose,
  onLoginMerchant,
  onLoginAdmin,
  onLoginContributor,
}: LoginModalProps) {
  const {
    user,
    profile,
    isAuthenticated,
    isAdmin,
    isSigningIn,
    authError,
    signInWithGoogle,
    switchGoogleAccount,
    resolveAdminStatus,
    signOut,
  } = useFirebase();
  const [role, setRole] = useState<'merchant' | 'contributor' | 'admin'>('merchant');
  const [loggedIn, setLoggedIn] = useState(false);
  const [adminDeniedMsg, setAdminDeniedMsg] = useState<string | null>(null);

  // Email/Password & Password Reset State (Item 17)
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [showResetForm, setShowResetForm] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [emailAuthLoading, setEmailAuthLoading] = useState(false);
  const [emailAuthError, setEmailAuthError] = useState<string | null>(null);
  const [resetSuccessMsg, setResetSuccessMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const routeAfterAuth = (
    selectedRole: 'merchant' | 'contributor' | 'admin',
    adminVerified: boolean
  ) => {
    if (selectedRole === 'admin' && !adminVerified) {
      setAdminDeniedMsg(
        'A conta conectada não possui permissão de Administrador Master. Troque para uma conta autorizada ou acesse como Negócios.'
      );
      return;
    }
    setAdminDeniedMsg(null);
    setLoggedIn(true);
    setTimeout(() => {
      setLoggedIn(false);
      if (selectedRole === 'admin' && onLoginAdmin) {
        onLoginAdmin();
      } else if (selectedRole === 'contributor' && onLoginContributor) {
        onLoginContributor();
      } else if (onLoginMerchant) {
        onLoginMerchant();
      } else {
        onClose();
      }
    }, 650);
  };

  const handleGoogleSignIn = async (forceSwitch = false) => {
    setAdminDeniedMsg(null);
    setEmailAuthError(null);
    const preferredRole = role === 'contributor' ? 'consumer' : 'merchant';
    const signedInUser = forceSwitch
      ? await switchGoogleAccount(preferredRole)
      : await signInWithGoogle(preferredRole);
    if (signedInUser) {
      const adminOk = role === 'admin' ? await resolveAdminStatus(signedInUser) : false;
      routeAfterAuth(role, adminOk);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailAuthError(null);
    setResetSuccessMsg(null);
    const cleanEmail = emailInput.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setEmailAuthError('Informe um e-mail válido.');
      return;
    }
    if (!passwordInput) {
      setEmailAuthError('Informe sua senha.');
      return;
    }

    setEmailAuthLoading(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, passwordInput);
      if (!cred.user.emailVerified) {
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // ignore rate-limit on verification resend
        }
        await firebaseSignOut(auth).catch(() => {});
        setEmailAuthError(
          'Seu e-mail ainda não foi verificado. Reenviamos um link de confirmação para a sua caixa de entrada (verifique também o Spam) antes de entrar no painel.'
        );
        return;
      }
      const adminOk = role === 'admin' ? await resolveAdminStatus(cred.user) : false;
      routeAfterAuth(role, adminOk);
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setEmailAuthError(
          'O login por e-mail/senha ainda não foi habilitado no Firebase Authentication. Use o botão "Entrar com Google" acima ou ative o provedor E-mail/Senha no Firebase Console.'
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setEmailAuthError(
          'E-mail ou senha incorretos. Se você criou sua conta usando o botão do Google, clique em "Entrar com Google" acima.'
        );
      } else if (code === 'auth/too-many-requests') {
        setEmailAuthError(
          'Muitas tentativas seguidas. Aguarde alguns minutos ou use "Esqueci minha senha".'
        );
      } else {
        setEmailAuthError('Não foi possível entrar com e-mail e senha. Tente novamente.');
      }
    } finally {
      setEmailAuthLoading(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailAuthError(null);
    setResetSuccessMsg(null);
    const cleanEmail = emailInput.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setEmailAuthError('Informe o e-mail da sua conta para enviar o link de redefinição.');
      return;
    }

    setEmailAuthLoading(true);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setResetSuccessMsg(
        `Enviamos um link de redefinição de senha para ${cleanEmail}. Verifique também a pasta de Spam. Caso sua conta use Login com Google, recupere o acesso diretamente na sua Conta Google.`
      );
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/invalid-email') {
        setEmailAuthError('Formato de e-mail inválido.');
      } else if (code === 'auth/operation-not-allowed') {
        setEmailAuthError(
          'A redefinição por e-mail exige que o provedor E-mail/Senha esteja ativo no Firebase Console. Para contas Google, recupere sua senha diretamente na Conta Google.'
        );
      } else if (code === 'auth/user-not-found') {
        setEmailAuthError(
          'Não encontramos uma conta de e-mail/senha com este endereço. Se você acessa com Google, recupere a senha pela sua Conta Google.'
        );
      } else {
        setEmailAuthError(
          'Não foi possível enviar o e-mail de redefinição agora. Tente novamente em instantes.'
        );
      }
    } finally {
      setEmailAuthLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="bg-white rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden relative max-h-[92dvh] my-auto flex flex-col"
      >
        <div className="bg-gradient-to-r from-[#FE3A18] to-rose-600 p-5 sm:p-6 pr-16 text-white relative shrink-0">
          <button
            onClick={onClose}
            className="absolute top-4 right-4 sm:top-6 sm:right-6 w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors cursor-pointer"
            aria-label="Fechar login"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-2 mb-2">
            <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center">
              <MapPin className="w-4 h-4" />
            </div>
            <span className="text-xl font-black">Guiaponto</span>
          </div>
          <h3 className="text-xl sm:text-2xl font-black">Acesse sua Conta</h3>
          <p className="text-rose-100 text-xs sm:text-sm">
            Autenticação segura com Google ou e-mail e controle de permissões por perfil.
          </p>
        </div>

        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
          {loggedIn ? (
            <div className="text-center py-8 space-y-4">
              <div className="w-16 h-16 rounded-full bg-rose-100 text-[#FE3A18] flex items-center justify-center mx-auto animate-pulse">
                <MapPin className="w-8 h-8" />
              </div>
              <h4 className="text-xl font-bold text-slate-900">
                Login realizado com sucesso!
              </h4>
              <p className="text-sm text-slate-500">
                {role === 'admin'
                  ? 'Carregando Console Admin Master...'
                  : role === 'contributor'
                  ? 'Abrindo Perfil do Usuário Guiaponto (Badges & Níveis)...'
                  : 'Carregando Painel Executivo do Usuário...'}
              </p>
            </div>
          ) : (
            <>
              {/* Role Switcher */}
              <div className="grid grid-cols-3 gap-1 sm:gap-1.5 p-1 rounded-2xl bg-slate-100 border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setRole('merchant');
                    setAdminDeniedMsg(null);
                  }}
                  className={`py-2 sm:py-2.5 px-1.5 sm:px-2 rounded-xl text-[11px] sm:text-xs font-black flex flex-col sm:flex-row items-center justify-center gap-1 transition-all cursor-pointer min-w-0 ${
                    role === 'merchant'
                      ? 'bg-white text-[#FE3A18] shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Negócios</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRole('contributor');
                    setAdminDeniedMsg(null);
                  }}
                  className={`py-2 sm:py-2.5 px-1.5 sm:px-2 rounded-xl text-[11px] sm:text-xs font-black flex flex-col sm:flex-row items-center justify-center gap-1 transition-all cursor-pointer min-w-0 ${
                    role === 'contributor'
                      ? 'bg-white text-emerald-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Award className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Usuário</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRole('admin');
                    setAdminDeniedMsg(null);
                  }}
                  className={`py-2 sm:py-2.5 px-1.5 sm:px-2 rounded-xl text-[11px] sm:text-xs font-black flex flex-col sm:flex-row items-center justify-center gap-1 transition-all cursor-pointer min-w-0 ${
                    role === 'admin'
                      ? 'bg-indigo-950 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">Admin</span>
                </button>
              </div>

              {(authError || adminDeniedMsg || emailAuthError) && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{adminDeniedMsg || emailAuthError || authError}</span>
                </div>
              )}

              {resetSuccessMsg && (
                <div
                  role="status"
                  className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-start gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                  <span>{resetSuccessMsg}</span>
                </div>
              )}

              {isAuthenticated && user ? (
                <div className="space-y-4">
                  <div className="p-3.5 sm:p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {user.photoURL ? (
                        <img
                          src={user.photoURL}
                          alt={user.displayName || 'Usuário'}
                          loading="lazy"
                          decoding="async"
                          width={44}
                          height={44}
                          referrerPolicy="no-referrer"
                          className="w-11 h-11 rounded-full object-cover border border-emerald-300 shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-full bg-emerald-600 text-white font-black flex items-center justify-center shrink-0">
                          {(user.displayName || user.email || 'G').charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-black text-sm text-slate-900 truncate">
                            {profile?.displayName || user.displayName}
                          </span>
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        </div>
                        <p className="text-xs text-slate-600 truncate">{user.email}</p>
                        {isAdmin && (
                          <span className="inline-block mt-1 px-2 py-0.5 rounded bg-indigo-950 text-emerald-300 text-[10px] font-black uppercase tracking-wide">
                            Administrador Master Verificado
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAdminDeniedMsg(null);
                        void signOut();
                      }}
                      className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sair</span>
                    </button>
                  </div>

                  {role === 'admin' && !isAdmin ? (
                    <div className="space-y-2.5">
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
                        Esta conta não tem permissão de Administrador Master. O acesso à role <strong>admin</strong> é exclusivo das contas <strong>{ADMIN_EMAILS_LABEL}</strong>.
                      </div>
                      <button
                        type="button"
                        disabled={isSigningIn}
                        onClick={() => void handleGoogleSignIn(true)}
                        className="w-full py-3.5 px-4 rounded-xl bg-indigo-950 hover:bg-indigo-900 disabled:opacity-60 text-white font-bold text-sm shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {isSigningIn ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-4 h-4 text-emerald-400" />
                        )}
                        <span>Trocar Conta Google (Admin)</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => routeAfterAuth(role, isAdmin)}
                      className={`w-full py-3.5 px-4 rounded-xl text-white font-bold text-sm sm:text-base shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer ${
                        role === 'admin'
                          ? 'bg-indigo-950 hover:bg-indigo-900 shadow-indigo-950/25'
                          : 'bg-[#FE3A18] hover:bg-[#e33315] shadow-[#FE3A18]/25'
                      }`}
                    >
                      <span>
                        {role === 'admin'
                          ? 'Entrar no Painel Admin Master'
                          : role === 'contributor'
                          ? 'Acessar Perfil do Usuário'
                          : 'Entrar no Painel do Usuário'}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600 leading-relaxed">
                    {role === 'admin'
                      ? `Área restrita à gestão centralizada de usuários e negócios. Faça login com uma conta Google administradora (${ADMIN_EMAILS_LABEL}).`
                      : role === 'contributor'
                      ? 'Faça login com sua conta Google verificada para acompanhar seu perfil de usuário, avaliações e conquistas.'
                      : 'Faça login com sua conta Google ou e-mail e senha para gerenciar sua empresa, anúncio, leads e desempenho.'}
                  </div>

                  <button
                    type="button"
                    disabled={isSigningIn || emailAuthLoading}
                    onClick={() => void handleGoogleSignIn(false)}
                    className="w-full py-3.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-bold text-sm shadow-lg transition-all flex items-center justify-center gap-3 cursor-pointer"
                  >
                    {isSigningIn ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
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
                    )}
                    <span>
                      {isSigningIn
                        ? 'Conectando com Google...'
                        : role === 'admin'
                        ? 'Entrar com Google (Admin Master)'
                        : role === 'contributor'
                        ? 'Entrar com Google (Usuário)'
                        : 'Entrar com Google (Painel do Usuário)'}
                    </span>
                  </button>

                  {/* Explicit Google Recovery Guidance + Email/Password & Forgot Password Flow (Item 17) */}
                  <div className="pt-2 border-t border-slate-100 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setShowEmailForm((prev) => !prev);
                          setShowResetForm(false);
                          setEmailAuthError(null);
                          setResetSuccessMsg(null);
                        }}
                        className="font-bold text-slate-700 hover:text-[#FE3A18] transition-colors cursor-pointer inline-flex items-center gap-1"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>{showEmailForm ? 'Ocultar login com e-mail' : 'Entrar com e-mail e senha'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowResetForm((prev) => !prev);
                          setShowEmailForm(false);
                          setEmailAuthError(null);
                          setResetSuccessMsg(null);
                        }}
                        className="font-bold text-[#FE3A18] hover:underline cursor-pointer inline-flex items-center gap-1"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Esqueci minha senha</span>
                      </button>
                    </div>

                    {showEmailForm && (
                      <form onSubmit={handleEmailSignIn} className="space-y-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            E-mail da conta
                          </label>
                          <div className="relative">
                            <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="email"
                              required
                              value={emailInput}
                              onChange={(e) => setEmailInput(e.target.value)}
                              placeholder="seu@email.com.br"
                              className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#FE3A18]"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            Senha
                          </label>
                          <div className="relative">
                            <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="password"
                              required
                              value={passwordInput}
                              onChange={(e) => setPasswordInput(e.target.value)}
                              placeholder="••••••••"
                              className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#FE3A18]"
                            />
                          </div>
                        </div>
                        <button
                          type="submit"
                          disabled={emailAuthLoading}
                          className="w-full py-2.5 px-4 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                        >
                          {emailAuthLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Entrar com E-mail</span>
                        </button>
                      </form>
                    )}

                    {showResetForm && (
                      <form onSubmit={handlePasswordReset} className="space-y-3 p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200">
                        <p className="text-[11px] text-slate-700 leading-relaxed">
                          Informe seu e-mail cadastrado com senha para receber o link de redefinição do Firebase.
                        </p>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="email"
                            required
                            value={emailInput}
                            onChange={(e) => setEmailInput(e.target.value)}
                            placeholder="seu@email.com.br"
                            className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#FE3A18]"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={emailAuthLoading}
                          className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                        >
                          {emailAuthLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Enviar e-mail de redefinição</span>
                        </button>
                      </form>
                    )}

                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-[11px] text-slate-600 leading-relaxed">
                      <strong className="text-slate-800">Usa Login com Google?</strong> A senha da sua conta Google é gerenciada diretamente pelo Google.{' '}
                      <a
                        href="https://accounts.google.com/signin/recovery"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#FE3A18] font-bold hover:underline inline-flex items-center gap-0.5"
                      >
                        <span>Recuperar acesso Google</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </motion.div>
    </div>
  );
}
