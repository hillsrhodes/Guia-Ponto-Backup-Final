/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {
  Component,
  ErrorInfo,
  ReactNode,
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
} from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  setPersistence,
  browserLocalPersistence,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
} from '../firebase';
import {
  syncAdminPermissions,
  getPanelPermissions,
  PanelPermissionsConfig,
  DEFAULT_PANEL_PERMISSIONS,
  subscribeToPanelPermissions,
} from '../services/panelPermissionsService';

export type GuiaPontoUserRole = 'consumer' | 'merchant' | 'admin';

export interface FirebaseUserProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  role: GuiaPontoUserRole;
  city: string;
  xp: number;
  level: number;
  isAdmin: boolean;
}

export type AccessRole = 'guest' | 'user' | 'admin';

export const ADMIN_EMAIL = 'surfads01@gmail.com';
export const ADMIN_EMAILS = ['surfads01@gmail.com', 'guiaponto@gmail.com', 'agenciaguiaponto@gmail.com'] as const;
export const ADMIN_EMAILS_LABEL = ADMIN_EMAILS.join(' ou ');

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return (ADMIN_EMAILS as readonly string[]).includes(normalized);
}

export function isStudioDevEnvironment(): boolean {
  if (typeof window === 'undefined') {
    return Boolean(import.meta.env?.DEV);
  }
  const host = window.location.hostname.toLowerCase();
  const isDevHost =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.startsWith('ais-dev-');
  return Boolean(import.meta.env?.DEV) || isDevHost;
}

interface FirebaseContextValue {
  user: User | null;
  profile: FirebaseUserProfile | null;
  authReady: boolean;
  profileLoading: boolean;
  profileError: string | null;
  isAuthenticated: boolean;
  isRegisteredUser: boolean;
  isAdmin: boolean;
  isDevBypass: boolean;
  canAccessAdminPanel: boolean;
  accessRole: AccessRole;
  isSigningIn: boolean;
  authError: string | null;
  signInWithGoogle: (preferredRole?: GuiaPontoUserRole) => Promise<User | null>;
  switchGoogleAccount: (preferredRole?: GuiaPontoUserRole) => Promise<User | null>;
  resolveAdminStatus: (firebaseUser: User) => Promise<boolean>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | undefined>(undefined);

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 128);
}

const CACHED_USER_PROFILE_KEY = 'guiaponto_cached_user_profile_v1';
const PROFILE_SYNC_TTL_MS = 10 * 60 * 1000; // 10 minutes to avoid burning Firestore reads on every refresh

interface CachedUserProfileEntry extends FirebaseUserProfile {
  syncedAt: number;
}

function isQuotaOrUnavailableFirestoreError(error: unknown): boolean {
  const code = String((error as { code?: string })?.code || '').toLowerCase();
  const msg = String(
    error instanceof Error ? error.message : error ?? ''
  ).toLowerCase();
  return (
    code === 'resource-exhausted' ||
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    msg.includes('quota exceeded') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('resource_exhausted') ||
    msg.includes('client is offline') ||
    msg.includes('unavailable')
  );
}

function readCachedUserProfile(uid: string): CachedUserProfileEntry | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.localStorage.getItem(`${CACHED_USER_PROFILE_KEY}:${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedUserProfileEntry>;
    if (!parsed || parsed.uid !== uid) return null;
    return {
      uid,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : 'Usuário Guiaponto',
      photoURL: typeof parsed.photoURL === 'string' ? parsed.photoURL : undefined,
      role:
        parsed.role === 'admin' || parsed.role === 'merchant' || parsed.role === 'consumer'
          ? parsed.role
          : 'consumer',
      city: typeof parsed.city === 'string' && parsed.city.trim() ? parsed.city : 'Brasil',
      xp: typeof parsed.xp === 'number' ? parsed.xp : 0,
      level: typeof parsed.level === 'number' ? parsed.level : 1,
      isAdmin: Boolean(parsed.isAdmin),
      syncedAt: typeof parsed.syncedAt === 'number' ? parsed.syncedAt : 0,
    };
  } catch {
    return null;
  }
}

function writeCachedUserProfile(profile: FirebaseUserProfile): void {
  if (typeof window === 'undefined' || !profile.uid) return;
  try {
    const entry: CachedUserProfileEntry = {
      ...profile,
      syncedAt: Date.now(),
    };
    window.localStorage.setItem(
      `${CACHED_USER_PROFILE_KEY}:${profile.uid}`,
      JSON.stringify(entry)
    );
  } catch {
    // Non-fatal in restricted storage environments
  }
}

function buildBaselineUserProfile(
  firebaseUser: User,
  preferredRole: GuiaPontoUserRole = 'consumer'
): FirebaseUserProfile {
  const uid = sanitizeId(firebaseUser.uid);
  const isAdminUser = Boolean(firebaseUser.emailVerified && isAdminEmail(firebaseUser.email));
  const cached = readCachedUserProfile(uid);
  const defaultDisplayName = (
    firebaseUser.displayName?.trim() ||
    (isAdminUser ? 'Administrador Master' : 'Usuário Guiaponto')
  ).slice(0, 120);

  const resolvedRole: GuiaPontoUserRole = isAdminUser
    ? 'admin'
    : cached?.role && cached.role !== 'admin'
    ? cached.role
    : preferredRole;

  return {
    uid,
    displayName: cached?.displayName || defaultDisplayName,
    photoURL: firebaseUser.photoURL || cached?.photoURL || undefined,
    role: resolvedRole,
    city: cached?.city || 'Brasil',
    xp: cached?.xp ?? (isAdminUser ? 1000 : 0),
    level: cached?.level ?? (isAdminUser ? 5 : 1),
    isAdmin: isAdminUser,
  };
}

function withTimeout<T>(promise: Promise<T>, ms = 4000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Firestore operation timed out (unavailable)'));
    }, ms);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export const FirebaseProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<FirebaseUserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const pendingPreferredRoleRef = useRef<GuiaPontoUserRole>('consumer');
  const pendingSyncRef = useRef<Map<string, Promise<FirebaseUserProfile | null>>>(new Map());
  const lastAuthUidRef = useRef<string | null>(null);

  const resolveAdminStatus = useCallback(async (firebaseUser: User): Promise<boolean> => {
    if (!firebaseUser.emailVerified) return false;
    return isAdminEmail(firebaseUser.email);
  }, []);

  const ensureUserDocuments = useCallback(
    async (
      firebaseUser: User,
      preferredRole?: GuiaPontoUserRole,
      forceSync = false
    ): Promise<FirebaseUserProfile | null> => {
      const uid = sanitizeId(firebaseUser.uid);
      if (!uid || !firebaseUser.emailVerified) return null;

      const roleToUse = preferredRole ?? pendingPreferredRoleRef.current ?? 'consumer';
      const baselineProfile = buildBaselineUserProfile(firebaseUser, roleToUse);

      // Immediately ensure verified session has an active profile so login is never blocked
      setProfile((prev) => (prev && prev.uid === uid ? { ...prev, isAdmin: baselineProfile.isAdmin, role: baselineProfile.isAdmin ? 'admin' : prev.role } : baselineProfile));
      setProfileError(null);

      const existingSync = pendingSyncRef.current.get(uid);
      if (existingSync) {
        return existingSync;
      }

      const syncPromise = (async (): Promise<FirebaseUserProfile | null> => {
        const isAdminUser = baselineProfile.isAdmin;
        const cached = readCachedUserProfile(uid);

        // If we synced this user recently in this browser, reuse cached profile to preserve Firestore daily quota
        if (
          !forceSync &&
          cached &&
          Date.now() - cached.syncedAt < PROFILE_SYNC_TTL_MS &&
          cached.isAdmin === isAdminUser
        ) {
          setProfile(baselineProfile);
          return baselineProfile;
        }

        let resolvedRole: GuiaPontoUserRole = baselineProfile.role;
        let resolvedXp = baselineProfile.xp;
        let resolvedLevel = baselineProfile.level;
        let resolvedCity = baselineProfile.city;
        let resolvedDisplayName = baselineProfile.displayName;

        const publicPath = `users/${uid}/public/profile`;
        const privatePath = `users/${uid}/private/info`;
        const publicRef = doc(db, 'users', uid, 'public', 'profile');
        const privateRef = doc(db, 'users', uid, 'private', 'info');

        let firestoreUnavailable = false;

        try {
          const existingPublic = await withTimeout(getDoc(publicRef), 4000);
          if (!existingPublic.exists()) {
            await withTimeout(
              setDoc(publicRef, {
                uid,
                displayName: resolvedDisplayName,
                ...(firebaseUser.photoURL ? { photoURL: firebaseUser.photoURL.slice(0, 500) } : {}),
                role: isAdminUser ? 'admin' : roleToUse,
                city: resolvedCity,
                xp: isAdminUser ? 1000 : 0,
                level: isAdminUser ? 5 : 1,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              }),
              4000
            );
          } else {
            const data = existingPublic.data();
            resolvedRole =
              isAdminUser
                ? 'admin'
                : data.role === 'merchant'
                ? 'merchant'
                : 'consumer';
            resolvedXp = typeof data.xp === 'number' ? data.xp : resolvedXp;
            resolvedLevel = typeof data.level === 'number' ? data.level : resolvedLevel;
            resolvedCity =
              typeof data.city === 'string' && data.city.trim() ? data.city : resolvedCity;
            resolvedDisplayName =
              typeof data.displayName === 'string' && data.displayName.trim()
                ? data.displayName.trim()
                : resolvedDisplayName;
          }
        } catch (error) {
          firestoreUnavailable = true;
          if (isQuotaOrUnavailableFirestoreError(error)) {
            console.warn(
              `[FirebaseContext] Firestore indisponível/cota excedida em ${publicPath}; mantendo sessão autenticada pelo Firebase Auth.`
            );
          } else {
            console.warn(
              `[FirebaseContext] Aviso não bloqueante ao sincronizar ${publicPath}; mantendo sessão autenticada pelo Firebase Auth:`,
              error
            );
          }
        }

        if (!firestoreUnavailable && firebaseUser.email) {
          try {
            const existingPrivate = await withTimeout(getDoc(privateRef), 4000);
            if (!existingPrivate.exists()) {
              await withTimeout(
                setDoc(privateRef, {
                  uid,
                  email: firebaseUser.email.slice(0, 180),
                  notifyOnWhatsAppForm: true,
                  notifyOnLandingPageForm: true,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                }),
                4000
              );
            }
          } catch (error) {
            firestoreUnavailable = true;
            console.warn(
              `[FirebaseContext] Aviso não bloqueante ao sincronizar ${privatePath}:`,
              error
            );
          }
        }

        if (isAdminUser) {
          resolvedRole = 'admin';
          if (!firestoreUnavailable) {
            try {
              await withTimeout(syncAdminPermissions(firebaseUser), 4000);
            } catch (adminSyncErr) {
              console.warn('Falha na sincronização automática de admin no Firestore:', adminSyncErr);
            }
          }
        }

        const resolvedProfile: FirebaseUserProfile = {
          uid,
          displayName: resolvedDisplayName,
          photoURL: firebaseUser.photoURL || undefined,
          role: resolvedRole,
          city: resolvedCity,
          xp: resolvedXp,
          level: resolvedLevel,
          isAdmin: isAdminUser,
        };

        if (!firestoreUnavailable) {
          writeCachedUserProfile(resolvedProfile);
        }
        setProfile(resolvedProfile);
        setProfileError(null);
        return resolvedProfile;
      })();

      pendingSyncRef.current.set(uid, syncPromise);
      try {
        return await syncPromise;
      } finally {
        pendingSyncRef.current.delete(uid);
      }
    },
    []
  );

  useEffect(() => {
    let isCancelled = false;

    // Explicitly enforce browserLocalPersistence so users remain logged in across page refreshes
    const initAuth = async () => {
      try {
        await setPersistence(auth, browserLocalPersistence);
      } catch (err) {
        console.warn('Erro ao configurar browserLocalPersistence no Firebase Auth:', err);
      }

      if (isCancelled) return;

      const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
        const nextUid = firebaseUser && firebaseUser.emailVerified ? sanitizeId(firebaseUser.uid) : null;
        if (lastAuthUidRef.current !== nextUid) {
          lastAuthUidRef.current = nextUid;
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('guiaponto:auth-changed', { detail: { uid: nextUid } }));
          }
        }
        if (firebaseUser && firebaseUser.emailVerified) {
          setUser(firebaseUser);
          setProfile(buildBaselineUserProfile(firebaseUser, pendingPreferredRoleRef.current));
          setProfileError(null);
          setProfileLoading(false);
          setAuthReady(true);
          // Sync with Firestore in the background without blocking login
          void ensureUserDocuments(firebaseUser);
        } else {
          setUser(null);
          setProfile(null);
          setProfileError(null);
          setProfileLoading(false);
          setAuthReady(true);
        }
      });

      return unsubscribe;
    };

    const cleanupPromise = initAuth();

    return () => {
      isCancelled = true;
      void cleanupPromise.then((unsub) => {
        if (typeof unsub === 'function') unsub();
      });
    };
  }, [ensureUserDocuments]);

  const signInWithGoogle = useCallback(
    async (preferredRole: GuiaPontoUserRole = 'consumer') => {
      setIsSigningIn(true);
      setAuthError(null);
      setProfileError(null);
      pendingPreferredRoleRef.current = preferredRole;
      try {
        try {
          await setPersistence(auth, browserLocalPersistence);
        } catch (pErr) {
          console.warn('setPersistence warning during signInWithGoogle:', pErr);
        }
        const result = await signInWithPopup(auth, googleProvider);
        if (result.user) {
          if (!result.user.emailVerified) {
            await firebaseSignOut(auth);
            setUser(null);
            setProfile(null);
            setAuthError(
              'Sua conta Google precisa estar com o e-mail verificado para acessar os painéis.'
            );
            return null;
          }
          setUser(result.user);
          setProfile(buildBaselineUserProfile(result.user, preferredRole));
          setProfileError(null);
          setProfileLoading(false);
          // Run Firestore profile sync asynchronously so login completes immediately even if Firestore quota is exceeded
          void ensureUserDocuments(result.user, preferredRole);
        }
        return result.user;
      } catch (error: any) {
        const code = error?.code as string | undefined;
        const message =
          code === 'auth/popup-closed-by-user'
            ? 'Login cancelado. Feche ou tente novamente com sua conta Google.'
            : code === 'auth/popup-blocked'
            ? 'O pop-up de login foi bloqueado pelo navegador. Libere pop-ups para continuar.'
            : code === 'auth/cancelled-popup-request'
            ? 'Já existe uma janela de login aberta. Conclua ou tente novamente.'
            : code === 'auth/unauthorized-domain'
            ? 'Este domínio ainda não está autorizado no Firebase Authentication. Recarregue ou verifique os domínios autorizados.'
            : code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found'
            ? 'O provedor de login com Google ainda não está ativo no Firebase Authentication.'
            : code === 'auth/network-request-failed'
            ? 'Falha de conexão com a rede ao autenticar. Verifique sua internet e tente novamente.'
            : error?.message || 'Erro ao autenticar com o Google.';
        setAuthError(message);
        return null;
      } finally {
        setIsSigningIn(false);
      }
    },
    [ensureUserDocuments]
  );

  const signOut = useCallback(async () => {
    setAuthError(null);
    setProfileError(null);
    setProfileLoading(false);
    pendingSyncRef.current.clear();
    lastAuthUidRef.current = null;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('guiaponto:auth-changed', { detail: { uid: null } }));
    }
    await firebaseSignOut(auth);
    setUser(null);
    setProfile(null);
  }, []);

  const switchGoogleAccount = useCallback(
    async (preferredRole: GuiaPontoUserRole = 'consumer') => {
      await signOut();
      return signInWithGoogle(preferredRole);
    },
    [signOut, signInWithGoogle]
  );

  const refreshProfile = useCallback(async () => {
    if (auth.currentUser && auth.currentUser.emailVerified) {
      setProfileLoading(true);
      setProfileError(null);
      try {
        await ensureUserDocuments(auth.currentUser, undefined, true);
      } finally {
        setProfileLoading(false);
      }
    }
  }, [ensureUserDocuments]);

  const isAuthenticated = Boolean(user && user.emailVerified);
  const isRegisteredUser = Boolean(isAuthenticated);
  const isAdmin = Boolean(isAuthenticated && isAdminEmail(user?.email));
  // Real authentication is strictly enforced across all environments (including dev/incognito preview)
  const isDevBypass = false;
  const canAccessAdminPanel = isAdmin;
  const accessRole: AccessRole = !isAuthenticated ? 'guest' : isAdmin ? 'admin' : 'user';

  return (
    <FirebaseContext.Provider
      value={{
        user,
        profile,
        authReady,
        profileLoading,
        profileError,
        isAuthenticated,
        isRegisteredUser,
        isAdmin,
        isDevBypass,
        canAccessAdminPanel,
        accessRole,
        isSigningIn,
        authError,
        signInWithGoogle,
        switchGoogleAccount,
        resolveAdminStatus,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used inside a FirebaseProvider.');
  }
  return ctx;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorKind: 'chunk' | 'firestore' | 'quota' | 'runtime';
}

function classifyBoundaryError(error: Error): ErrorBoundaryState['errorKind'] {
  const msg = String(error?.message || '');
  if (/Quota exceeded|RESOURCE_EXHAUSTED/i.test(msg)) {
    return 'quota';
  }
  if (
    /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError|Outdated Optimize Dep|error loading dynamically imported module/i.test(
      msg
    )
  ) {
    return 'chunk';
  }
  if (/operationType|permission-denied|PERMISSION_DENIED|firestore|FirebaseError/i.test(msg)) {
    return 'firestore';
  }
  return 'runtime';
}

export class FirebaseErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    errorKind: 'runtime',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Erro inesperado na aplicação.',
      errorKind: classifyBoundaryError(error),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Guiaponto ErrorBoundary caught error:', error, info);
  }

  handleReset = () => {
    this.setState({
      hasError: false,
      errorMessage: '',
      errorKind: 'runtime',
    });
  };

  render() {
    if (this.state.hasError) {
      const { errorKind, errorMessage } = this.state;

      const title =
        errorKind === 'chunk'
          ? 'Nova versão disponível'
          : errorKind === 'quota'
          ? 'Limite diário do banco de dados atingido'
          : 'Ops! Algo deu errado';

      const description =
        errorKind === 'chunk'
          ? 'A plataforma foi atualizada recentemente e um módulo antigo ficou em cache no navegador. Recarregue a página para aplicar a versão mais recente.'
          : errorKind === 'quota'
          ? 'O limite gratuito diário de leituras do Firestore foi temporariamente atingido. A cota é renovada automaticamente no dia seguinte.'
          : errorKind === 'firestore'
          ? 'Ocorreu uma falha de permissão ou conexão ao sincronizar dados com o Firestore. Tente novamente ou recarregue a página.'
          : 'Ocorreu um erro inesperado ao exibir esta tela. Você pode tentar novamente ou recarregar a aplicação.';

      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
          <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-8 shadow-xl text-center space-y-4">
            <h2 className="text-xl font-black text-slate-900">{title}</h2>
            <p className="text-sm text-slate-600 break-words leading-relaxed">
              {description}
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
              {errorKind !== 'chunk' && (
                <button
                  type="button"
                  onClick={this.handleReset}
                  className="w-full sm:w-auto px-5 py-3 rounded-xl bg-slate-100 text-slate-800 font-bold text-sm hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  Tentar Novamente
                </button>
              )}
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#FE3A18] text-white font-bold text-sm hover:bg-[#e33315] transition-colors cursor-pointer"
              >
                Recarregar Aplicação
              </button>
            </div>
            {errorMessage && (
              <details className="text-left pt-2 border-t border-slate-100">
                <summary className="text-[11px] font-semibold text-slate-400 hover:text-slate-600 cursor-pointer select-none">
                  Detalhes técnicos
                </summary>
                <pre className="mt-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 font-mono whitespace-pre-wrap break-all max-h-32 overflow-y-auto">
                  {errorMessage}
                </pre>
              </details>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
