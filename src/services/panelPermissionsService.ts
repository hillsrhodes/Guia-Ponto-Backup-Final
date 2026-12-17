/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  serverTimestamp,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import {
  db,
  OperationType,
  handleFirestoreError,
} from '../firebase';
import { ADMIN_EMAIL, isAdminEmail } from '../contexts/FirebaseContext';

export interface PanelPermissionsConfig {
  id: string;
  updatedByUid: string;
  requireLoginForUserPanel: boolean;
  requireVerifiedEmail: boolean;
  allowUserAdCreation: boolean;
  allowUserAdEditing: boolean;
  allowUserAiAssistant: boolean;
  allowUserAiOptimizer: boolean;
  allowUserAnalyticsExport: boolean;
  allowContributorReviews: boolean;
  freePlanAdLimit: number;
  freePlanAiQuota: number;
  freePlanOptimizerQuota: number;
  freePlanClickLimit?: number;
  freePlanPhotoLimit?: number;
  cityCentralizationEnabled?: boolean;
  aiAutoModerationEnabled?: boolean;
  maintenanceMode: boolean;
  createdAt?: any;
  updatedAt?: any;
}

export const DEFAULT_PANEL_PERMISSIONS: PanelPermissionsConfig = {
  id: 'global',
  updatedByUid: 'system',
  requireLoginForUserPanel: true,
  requireVerifiedEmail: true,
  allowUserAdCreation: true,
  allowUserAdEditing: true,
  allowUserAiAssistant: false,
  allowUserAiOptimizer: false,
  allowUserAnalyticsExport: true,
  allowContributorReviews: true,
  freePlanAdLimit: 1,
  freePlanAiQuota: 0,
  freePlanOptimizerQuota: 0,
  freePlanClickLimit: 10,
  freePlanPhotoLimit: 1,
  cityCentralizationEnabled: true,
  aiAutoModerationEnabled: true,
  maintenanceMode: false,
};

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 128);
}

/**
 * Automatically checks if the authenticated user has an authorized admin email (surfads01@gmail.com or guiaponto@gmail.com).
 * If verified, assigns the 'admin' role in /users/{uid}/public/profile, ensures /admins/{uid} registry
 * exists, and initializes /panelPermissions/global.
 */
export async function syncAdminPermissions(firebaseUser: User): Promise<boolean> {
  if (!firebaseUser || !firebaseUser.emailVerified) {
    return false;
  }

  const isTargetAdmin = isAdminEmail(firebaseUser.email);
  if (!isTargetAdmin) {
    return false;
  }

  const uid = sanitizeId(firebaseUser.uid);
  if (!uid) return false;

  const publicProfilePath = `users/${uid}/public/profile`;
  const adminRegistryPath = `admins/${uid}`;
  const panelPermissionsPath = `panelPermissions/global`;

  try {
    // 1. Assign role 'admin' on user public profile in Firestore
    const publicProfileRef = doc(db, 'users', uid, 'public', 'profile');
    const existingProfile = await getDoc(publicProfileRef);
    const displayName = (firebaseUser.displayName?.trim() || 'Administrador Master').slice(0, 120);

    if (existingProfile.exists()) {
      const data = existingProfile.data();
      if (data.role !== 'admin') {
        await setDoc(
          publicProfileRef,
          {
            role: 'admin',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
    } else {
      await setDoc(publicProfileRef, {
        uid,
        displayName,
        ...(firebaseUser.photoURL ? { photoURL: firebaseUser.photoURL.slice(0, 500) } : {}),
        role: 'admin',
        city: 'Brasil',
        xp: 1000,
        level: 5,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // 2. Ensure /admins/{uid} document exists
    const adminRef = doc(db, 'admins', uid);
    const existingAdmin = await getDoc(adminRef);
    if (!existingAdmin.exists()) {
      const normalizedAdminEmail = (firebaseUser.email || ADMIN_EMAIL).trim().toLowerCase();
      await setDoc(adminRef, {
        uid,
        email: normalizedAdminEmail,
        displayName,
        role: 'admin',
        active: true,
        assignedBy: 'auto-email-policy',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingAdminData = existingAdmin.data();
      if (
        existingAdminData.role !== 'admin' ||
        existingAdminData.active !== true ||
        existingAdminData.displayName !== displayName
      ) {
        await setDoc(
          adminRef,
          {
            displayName,
            role: 'admin',
            active: true,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
    }

    // 3. Ensure centralized /panelPermissions/global exists
    const permissionsRef = doc(db, 'panelPermissions', 'global');
    const existingPermissions = await getDoc(permissionsRef);
    if (!existingPermissions.exists()) {
      await setDoc(permissionsRef, {
        ...DEFAULT_PANEL_PERMISSIONS,
        id: 'global',
        updatedByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return true;
  } catch (error) {
    const code = String((error as { code?: string })?.code || '').toLowerCase();
    const msg = String(error instanceof Error ? error.message : error ?? '').toLowerCase();
    if (
      code === 'resource-exhausted' ||
      code === 'unavailable' ||
      msg.includes('quota exceeded') ||
      msg.includes('quota limit exceeded') ||
      msg.includes('resource_exhausted') ||
      msg.includes('client is offline')
    ) {
      console.warn(
        '[syncAdminPermissions] Cota do Firestore excedida ou indisponível; sincronização adiada:',
        error
      );
      return false;
    }
    console.error('Erro ao sincronizar permissões de admin no Firestore:', error);
    handleFirestoreError(error, OperationType.WRITE, publicProfilePath);
    return false;
  }
}

/**
 * Reads centralized panel permissions from Firestore (/panelPermissions/global).
 * Falls back to default secure settings (requiring login) if offline or uninitialized.
 */
export async function getPanelPermissions(): Promise<PanelPermissionsConfig> {
  const path = 'panelPermissions/global';
  try {
    const docRef = doc(db, 'panelPermissions', 'global');
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const data = snap.data();
      return {
        ...DEFAULT_PANEL_PERMISSIONS,
        ...data,
        id: 'global',
      };
    }
    return DEFAULT_PANEL_PERMISSIONS;
  } catch (error) {
    console.warn('Fallback para permissões padrão do painel:', error);
    return DEFAULT_PANEL_PERMISSIONS;
  }
}

/**
 * Updates centralized panel permissions in Firestore (/panelPermissions/global).
 * Exclusively allowed for verified admin users by Firestore security rules.
 */
export async function updatePanelPermissions(
  updaterUid: string,
  updates: Partial<Omit<PanelPermissionsConfig, 'id' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const path = 'panelPermissions/global';
  const cleanUid = sanitizeId(updaterUid);
  if (!cleanUid) {
    throw new Error('Identificador de usuário inválido para atualizar permissões.');
  }

  const sanitizedUpdates: Record<string, unknown> = {};
  const allowedKeys: Array<keyof Omit<PanelPermissionsConfig, 'id' | 'createdAt' | 'updatedAt'>> = [
    'requireLoginForUserPanel',
    'requireVerifiedEmail',
    'allowUserAdCreation',
    'allowUserAdEditing',
    'allowUserAiAssistant',
    'allowUserAiOptimizer',
    'allowUserAnalyticsExport',
    'allowContributorReviews',
    'freePlanAdLimit',
    'freePlanAiQuota',
    'freePlanOptimizerQuota',
    'freePlanClickLimit',
    'freePlanPhotoLimit',
    'cityCentralizationEnabled',
    'aiAutoModerationEnabled',
    'maintenanceMode',
  ];

  for (const key of allowedKeys) {
    if (updates[key] !== undefined) {
      sanitizedUpdates[key] = updates[key];
    }
  }

  try {
    const docRef = doc(db, 'panelPermissions', 'global');
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      await setDoc(
        docRef,
        {
          ...sanitizedUpdates,
          updatedByUid: cleanUid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } else {
      await setDoc(docRef, {
        ...DEFAULT_PANEL_PERMISSIONS,
        ...sanitizedUpdates,
        id: 'global',
        updatedByUid: cleanUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Listens in real-time to centralized panel permissions changes from Firestore.
 */
export function subscribeToPanelPermissions(
  callback: (permissions: PanelPermissionsConfig) => void
): () => void {
  const path = 'panelPermissions/global';
  try {
    const docRef = doc(db, 'panelPermissions', 'global');
    return onSnapshot(
      docRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          callback({
            ...DEFAULT_PANEL_PERMISSIONS,
            ...data,
            id: 'global',
          });
        } else {
          callback(DEFAULT_PANEL_PERMISSIONS);
        }
      },
      (error) => {
        console.warn(`Falha temporária ao ouvir ${path} no Firestore:`, error);
        callback(DEFAULT_PANEL_PERMISSIONS);
      }
    );
  } catch (err) {
    console.warn('Erro ao assinar permissões em tempo real:', err);
    callback(DEFAULT_PANEL_PERMISSIONS);
    return () => {};
  }
}
