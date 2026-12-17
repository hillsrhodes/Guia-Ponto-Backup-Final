/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  auth,
  db,
  FirestoreErrorInfo,
  OperationType,
} from '../firebase';

export type DiagnosticLogLevel = 'DEBUG' | 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR';

export interface FirestoreDebugLogEntry {
  timestampIso: string;
  elapsedMs: number;
  level: DiagnosticLogLevel;
  step: string;
  message: string;
  details?: Record<string, unknown>;
}

export type DiagnosticStepStatus = 'passed' | 'failed' | 'skipped';

export interface FirestoreStepResult {
  id: string;
  label: string;
  operation: 'config' | 'read' | 'auth' | 'create' | 'update' | 'delete' | 'security';
  path: string;
  status: DiagnosticStepStatus;
  latencyMs: number;
  detail: string;
  errorCode?: string;
}

export interface FirestoreDiagnosticReport {
  runId: string;
  startedAtIso: string;
  finishedAtIso: string;
  totalDurationMs: number;
  overallStatus: 'healthy' | 'partial' | 'error';
  database: {
    projectId: string;
    firestoreDatabaseId: string;
    authDomain: string;
    navigatorOnline: boolean | null;
  };
  authSummary: {
    authenticated: boolean;
    uid: string | null;
    emailMasked: string | null;
    emailVerified: boolean;
    providers: string[];
  };
  readVerified: boolean;
  writeVerified: boolean | null; // null when skipped due to unauthenticated user
  steps: FirestoreStepResult[];
  logs: FirestoreDebugLogEntry[];
}

export interface FirestoreConnectionTestOptions {
  source?: 'frontend-utility' | 'admin-panel';
  keepTestDocument?: boolean;
  verifySecurityGateWhenUnauthenticated?: boolean;
  verboseConsole?: boolean;
}

function sanitizeId(raw: string): string {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9_\-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 128);
}

function maskEmail(email?: string | null): string | null {
  if (!email) return null;
  const parts = email.split('@');
  if (parts.length !== 2) return '***';
  const [local, domain] = parts;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

function extractErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof (error as any).code === 'string') {
    return (error as any).code;
  }
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('the client is offline')) return 'unavailable/offline';
  if (msg.includes('Missing or insufficient permissions')) return 'permission-denied';
  return 'unknown';
}

function buildTroubleshootingHint(errorCode: string, errorMessage: string): string {
  if (errorCode.includes('offline') || errorMessage.includes('the client is offline')) {
    return 'Verifique se o firestoreDatabaseId no firebase-applet-config.json corresponde ao banco provisionado e se há conexão de internet.';
  }
  if (errorCode.includes('permission-denied') || errorMessage.includes('Missing or insufficient permissions')) {
    return 'Verifique se o usuário está autenticado com e-mail verificado e se as regras em firestore.rules foram publicadas para este caminho.';
  }
  if (errorCode.includes('failed-precondition')) {
    return 'Índice composto ausente ou persistência local bloqueada.';
  }
  if (errorCode.includes('unavailable')) {
    return 'Serviço temporariamente indisponível ou bloqueio de rede/firewall ao endpoint firestore.googleapis.com.';
  }
  return 'Consulte os detalhes de FirestoreErrorInfo nos logs abaixo.';
}

function buildStructuredErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: maskEmail(auth.currentUser?.email),
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: maskEmail(p.email),
        })) || [],
    },
  };
}

export async function runFirestoreConnectionTest(
  options: FirestoreConnectionTestOptions = {}
): Promise<FirestoreDiagnosticReport> {
  const {
    source = 'frontend-utility',
    keepTestDocument = false,
    verifySecurityGateWhenUnauthenticated = true,
    verboseConsole = true,
  } = options;

  const startedMs = Date.now();
  const startedAtIso = new Date(startedMs).toISOString();
  const runId = `diag-${startedMs}-${Math.random().toString(36).slice(2, 7)}`;

  const logs: FirestoreDebugLogEntry[] = [];
  const steps: FirestoreStepResult[] = [];

  const addLog = (
    level: DiagnosticLogLevel,
    step: string,
    message: string,
    details?: Record<string, unknown>
  ) => {
    const entry: FirestoreDebugLogEntry = {
      timestampIso: new Date().toISOString(),
      elapsedMs: Date.now() - startedMs,
      level,
      step,
      message,
      ...(details ? { details } : {}),
    };
    logs.push(entry);

    if (!verboseConsole) return;
    const prefix = `[FirestoreDiag +${entry.elapsedMs}ms][${level}][${step}] ${message}`;
    if (level === 'ERROR') {
      console.error(prefix, details ?? '');
    } else if (level === 'WARN') {
      console.warn(prefix, details ?? '');
    } else if (level === 'DEBUG') {
      console.debug(prefix, details ?? '');
    } else {
      console.info(prefix, details ?? '');
    }
  };

  if (verboseConsole && typeof console.groupCollapsed === 'function') {
    console.groupCollapsed(
      `%c[Guiaponto Firestore Diagnostics] Run ${runId}`,
      'color: #FE3A18; font-weight: bold;'
    );
  }

  // -------------------------------------------------------------------------
  // 1. CONFIGURATION & BROWSER ENVIRONMENT CHECK
  // -------------------------------------------------------------------------
  const navigatorOnline =
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
      ? navigator.onLine
      : null;

  const dbMeta = {
    projectId: firebaseConfig.projectId || '',
    firestoreDatabaseId: firebaseConfig.firestoreDatabaseId || '(default)',
    authDomain: firebaseConfig.authDomain || '',
    navigatorOnline,
  };

  addLog('INFO', 'config_check', 'Iniciando diagnóstico de conexão com o Cloud Firestore.', {
    runId,
    source,
    ...dbMeta,
    hasApiKey: Boolean(firebaseConfig.apiKey),
    hasAppId: Boolean(firebaseConfig.appId),
  });

  const configValid = Boolean(
    firebaseConfig.projectId &&
      firebaseConfig.apiKey &&
      firebaseConfig.firestoreDatabaseId
  );

  steps.push({
    id: 'config_check',
    label: 'Configuração SDK & Rede',
    operation: 'config',
    path: 'firebase-applet-config.json',
    status: configValid ? 'passed' : 'failed',
    latencyMs: Date.now() - startedMs,
    detail: configValid
      ? `Projeto ${dbMeta.projectId} · Banco ${dbMeta.firestoreDatabaseId} · Online: ${navigatorOnline ?? 'N/A'}`
      : 'Campos obrigatórios ausentes em firebase-applet-config.json.',
  });

  // -------------------------------------------------------------------------
  // 2. SERVER HANDSHAKE (test/connection)
  // -------------------------------------------------------------------------
  let readVerified = true;
  {
    const t0 = Date.now();
    const handshakePath = 'test/connection';
    addLog('DEBUG', 'server_handshake', `Executando getDocFromServer('${handshakePath}')...`);
    try {
      const snap = await getDocFromServer(doc(db, 'test', 'connection'));
      const latencyMs = Date.now() - t0;
      const detail = `Servidor alcançado (${latencyMs} ms) · fromCache=${snap.metadata.fromCache} · docExists=${snap.exists()}`;
      addLog('SUCCESS', 'server_handshake', detail, {
        path: handshakePath,
        latencyMs,
        fromCache: snap.metadata.fromCache,
        exists: snap.exists(),
      });
      steps.push({
        id: 'server_handshake',
        label: 'Handshake com Servidor Firestore',
        operation: 'read',
        path: handshakePath,
        status: 'passed',
        latencyMs,
        detail,
      });
    } catch (error) {
      readVerified = false;
      const latencyMs = Date.now() - t0;
      const errorCode = extractErrorCode(error);
      const errInfo = buildStructuredErrorInfo(error, OperationType.GET, handshakePath);
      const hint = buildTroubleshootingHint(errorCode, errInfo.error);
      addLog('ERROR', 'server_handshake', `Falha no handshake: ${errInfo.error}`, {
        errorCode,
        hint,
        firestoreErrorInfo: errInfo,
      });
      steps.push({
        id: 'server_handshake',
        label: 'Handshake com Servidor Firestore',
        operation: 'read',
        path: handshakePath,
        status: 'failed',
        latencyMs,
        detail: `${errInfo.error} (${hint})`,
        errorCode,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 3. PUBLIC COLLECTION SERVER READS
  // -------------------------------------------------------------------------
  const publicReadChecks = [
    {
      id: 'read_categories',
      label: 'Leitura Pública: Categorias SEO',
      path: 'categories',
      q: query(collection(db, 'categories'), limit(5)),
    },
    {
      id: 'read_businesses',
      label: 'Leitura Pública: Empresas Ativas',
      path: 'businesses',
      q: query(collection(db, 'businesses'), where('status', '==', 'active'), limit(5)),
    },
    {
      id: 'read_blog',
      label: 'Leitura Pública: Artigos do Blog',
      path: 'blogArticles',
      q: query(collection(db, 'blogArticles'), limit(5)),
    },
    {
      id: 'read_reviews',
      label: 'Leitura Pública: Avaliações Publicadas',
      path: 'businessReviews',
      q: query(collection(db, 'businessReviews'), where('status', '==', 'published'), limit(5)),
    },
  ];

  for (const check of publicReadChecks) {
    const t0 = Date.now();
    addLog('DEBUG', check.id, `Consultando servidor em '${check.path}' (limit 5)...`);
    try {
      const snap = await getDocsFromServer(check.q);
      const latencyMs = Date.now() - t0;
      const sampleIds = snap.docs.map((d) => d.id);
      const detail = `${snap.size} documento(s) lido(s) do servidor em ${latencyMs} ms (fromCache=${snap.metadata.fromCache}).`;
      addLog('SUCCESS', check.id, detail, {
        path: check.path,
        count: snap.size,
        latencyMs,
        fromCache: snap.metadata.fromCache,
        sampleIds,
      });
      steps.push({
        id: check.id,
        label: check.label,
        operation: 'read',
        path: check.path,
        status: 'passed',
        latencyMs,
        detail,
      });
    } catch (error) {
      readVerified = false;
      const latencyMs = Date.now() - t0;
      const errorCode = extractErrorCode(error);
      const errInfo = buildStructuredErrorInfo(error, OperationType.LIST, check.path);
      const hint = buildTroubleshootingHint(errorCode, errInfo.error);
      addLog('ERROR', check.id, `Falha na leitura de '${check.path}': ${errInfo.error}`, {
        errorCode,
        hint,
        firestoreErrorInfo: errInfo,
      });
      steps.push({
        id: check.id,
        label: check.label,
        operation: 'read',
        path: check.path,
        status: 'failed',
        latencyMs,
        detail: `${errInfo.error} (${hint})`,
        errorCode,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 4. AUTHENTICATION INSPECTION
  // -------------------------------------------------------------------------
  const currentUser = auth.currentUser;
  const uid = currentUser?.uid ? sanitizeId(currentUser.uid) : null;
  const emailVerified = Boolean(currentUser?.emailVerified);
  const providers =
    currentUser?.providerData?.map((p) => p.providerId).filter(Boolean) || [];

  const authSummary = {
    authenticated: Boolean(currentUser),
    uid,
    emailMasked: maskEmail(currentUser?.email),
    emailVerified,
    providers,
  };

  addLog(
    currentUser && emailVerified ? 'INFO' : 'WARN',
    'auth_check',
    currentUser
      ? `Usuário autenticado: uid=${uid}, emailVerified=${emailVerified}, provedores=[${providers.join(', ')}]`
      : 'Nenhum usuário autenticado no Firebase Auth. Testes de escrita autenticada serão ignorados.',
    authSummary
  );

  steps.push({
    id: 'auth_check',
    label: 'Sessão Firebase Auth',
    operation: 'auth',
    path: 'firebase/auth',
    status: currentUser && emailVerified ? 'passed' : 'skipped',
    latencyMs: 0,
    detail: currentUser
      ? emailVerified
        ? `Autenticado (${authSummary.emailMasked} · UID ${uid})`
        : `Autenticado (${authSummary.emailMasked}), porém e-mail não verificado.`
      : 'Não autenticado — faça login com Google para testar escrita/atualização/exclusão.',
  });

  // -------------------------------------------------------------------------
  // 5. WRITE -> READ-BACK -> UPDATE -> DELETE ROUND-TRIP (AUTHENTICATED)
  // -------------------------------------------------------------------------
  let writeVerified: boolean | null = null;

  if (currentUser && emailVerified && uid) {
    writeVerified = true;
    const probePath = `connectionTests/${uid}`;
    const probeRef = doc(db, 'connectionTests', uid);
    const probeId = sanitizeId(`probe-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);

    // 5a. CREATE / SET
    let createSucceeded = false;
    {
      const t0 = Date.now();
      const createPayload = {
        ownerId: uid,
        probeId,
        source,
        note: `Teste inicial frontend (${runId})`.slice(0, 160),
        checkCount: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      addLog('DEBUG', 'write_create', `Escrevendo documento de sonda em '${probePath}'...`, {
        probeId,
        source,
        checkCount: 1,
      });

      try {
        await setDoc(probeRef, createPayload);
        const latencyMs = Date.now() - t0;
        createSucceeded = true;
        addLog('SUCCESS', 'write_create', `Escrita (setDoc) confirmada em ${latencyMs} ms.`, {
          path: probePath,
          probeId,
          latencyMs,
        });
        steps.push({
          id: 'write_create',
          label: 'Escrita no Firestore (Create/Set)',
          operation: 'create',
          path: probePath,
          status: 'passed',
          latencyMs,
          detail: `Documento gravado com probeId=${probeId} em ${latencyMs} ms.`,
        });
      } catch (error) {
        writeVerified = false;
        const latencyMs = Date.now() - t0;
        const errorCode = extractErrorCode(error);
        const errInfo = buildStructuredErrorInfo(error, OperationType.WRITE, probePath);
        const hint = buildTroubleshootingHint(errorCode, errInfo.error);
        addLog('ERROR', 'write_create', `Falha na escrita (setDoc): ${errInfo.error}`, {
          errorCode,
          hint,
          firestoreErrorInfo: errInfo,
        });
        steps.push({
          id: 'write_create',
          label: 'Escrita no Firestore (Create/Set)',
          operation: 'create',
          path: probePath,
          status: 'failed',
          latencyMs,
          detail: `${errInfo.error} (${hint})`,
          errorCode,
        });
      }
    }

    // 5b. READ-BACK FROM SERVER AFTER CREATE
    if (createSucceeded) {
      const t0 = Date.now();
      addLog('DEBUG', 'write_readback_create', `Lendo '${probePath}' direto do servidor (getDocFromServer)...`);
      try {
        const snap = await getDocFromServer(probeRef);
        const latencyMs = Date.now() - t0;
        const data = snap.data();
        const matches = snap.exists() && data?.probeId === probeId && data?.checkCount === 1;
        if (!matches) {
          writeVerified = false;
        }
        addLog(
          matches ? 'SUCCESS' : 'ERROR',
          'write_readback_create',
          matches
            ? `Round-trip Create confirmado via servidor em ${latencyMs} ms (fromCache=${snap.metadata.fromCache}).`
            : 'Documento lido não corresponde ao probeId gravado.',
          {
            exists: snap.exists(),
            fromCache: snap.metadata.fromCache,
            receivedProbeId: data?.probeId,
            expectedProbeId: probeId,
            receivedCheckCount: data?.checkCount,
            latencyMs,
          }
        );
        steps.push({
          id: 'write_readback_create',
          label: 'Leitura Pós-Escrita (Servidor)',
          operation: 'read',
          path: probePath,
          status: matches ? 'passed' : 'failed',
          latencyMs,
          detail: matches
            ? `Dados confirmados no servidor (probeId=${data?.probeId}, checkCount=${data?.checkCount}) em ${latencyMs} ms.`
            : 'Divergência entre o payload gravado e o retornado pelo servidor.',
        });
      } catch (error) {
        writeVerified = false;
        const latencyMs = Date.now() - t0;
        const errorCode = extractErrorCode(error);
        const errInfo = buildStructuredErrorInfo(error, OperationType.GET, probePath);
        addLog('ERROR', 'write_readback_create', `Erro ao reler documento criado: ${errInfo.error}`, {
          errorCode,
          firestoreErrorInfo: errInfo,
        });
        steps.push({
          id: 'write_readback_create',
          label: 'Leitura Pós-Escrita (Servidor)',
          operation: 'read',
          path: probePath,
          status: 'failed',
          latencyMs,
          detail: errInfo.error,
          errorCode,
        });
      }

      // 5c. UPDATE
      let updateSucceeded = false;
      {
        const t0 = Date.now();
        const updatedNote = `Teste atualizado frontend (${runId})`.slice(0, 160);
        addLog('DEBUG', 'write_update', `Atualizando documento '${probePath}' (checkCount -> 2)...`);
        try {
          await updateDoc(probeRef, {
            note: updatedNote,
            checkCount: 2,
            updatedAt: serverTimestamp(),
          });
          const latencyMs = Date.now() - t0;
          updateSucceeded = true;
          addLog('SUCCESS', 'write_update', `Atualização (updateDoc) confirmada em ${latencyMs} ms.`, {
            path: probePath,
            checkCount: 2,
            latencyMs,
          });
          steps.push({
            id: 'write_update',
            label: 'Atualização no Firestore (Update)',
            operation: 'update',
            path: probePath,
            status: 'passed',
            latencyMs,
            detail: `Campo checkCount atualizado para 2 em ${latencyMs} ms.`,
          });
        } catch (error) {
          writeVerified = false;
          const latencyMs = Date.now() - t0;
          const errorCode = extractErrorCode(error);
          const errInfo = buildStructuredErrorInfo(error, OperationType.UPDATE, probePath);
          addLog('ERROR', 'write_update', `Falha na atualização (updateDoc): ${errInfo.error}`, {
            errorCode,
            firestoreErrorInfo: errInfo,
          });
          steps.push({
            id: 'write_update',
            label: 'Atualização no Firestore (Update)',
            operation: 'update',
            path: probePath,
            status: 'failed',
            latencyMs,
            detail: errInfo.error,
            errorCode,
          });
        }
      }

      // 5d. READ-BACK AFTER UPDATE
      if (updateSucceeded) {
        const t0 = Date.now();
        try {
          const snap = await getDocFromServer(probeRef);
          const latencyMs = Date.now() - t0;
          const data = snap.data();
          const verifiedUpdate = snap.exists() && data?.checkCount === 2;
          if (!verifiedUpdate) writeVerified = false;
          addLog(
            verifiedUpdate ? 'SUCCESS' : 'ERROR',
            'write_readback_update',
            verifiedUpdate
              ? `Leitura pós-update confirmada (checkCount=${data?.checkCount}) em ${latencyMs} ms.`
              : 'Valor atualizado não refletido na leitura do servidor.',
            { checkCount: data?.checkCount, latencyMs }
          );
          steps.push({
            id: 'write_readback_update',
            label: 'Validação Pós-Update (Servidor)',
            operation: 'read',
            path: probePath,
            status: verifiedUpdate ? 'passed' : 'failed',
            latencyMs,
            detail: verifiedUpdate
              ? `Update confirmado no servidor (checkCount=2) em ${latencyMs} ms.`
              : 'Update não confirmado pelo servidor.',
          });
        } catch (error) {
          writeVerified = false;
          const latencyMs = Date.now() - t0;
          const errInfo = buildStructuredErrorInfo(error, OperationType.GET, probePath);
          addLog('ERROR', 'write_readback_update', `Erro na leitura pós-update: ${errInfo.error}`, {
            firestoreErrorInfo: errInfo,
          });
          steps.push({
            id: 'write_readback_update',
            label: 'Validação Pós-Update (Servidor)',
            operation: 'read',
            path: probePath,
            status: 'failed',
            latencyMs,
            detail: errInfo.error,
            errorCode: extractErrorCode(error),
          });
        }
      }

      // 5e. CLEANUP DELETE
      if (!keepTestDocument) {
        const t0 = Date.now();
        addLog('DEBUG', 'write_cleanup_delete', `Removendo documento de sonda '${probePath}'...`);
        try {
          await deleteDoc(probeRef);
          const latencyMs = Date.now() - t0;
          addLog('SUCCESS', 'write_cleanup_delete', `Limpeza (deleteDoc) concluída em ${latencyMs} ms.`, {
            path: probePath,
            latencyMs,
          });
          steps.push({
            id: 'write_cleanup_delete',
            label: 'Limpeza do Registro de Teste (Delete)',
            operation: 'delete',
            path: probePath,
            status: 'passed',
            latencyMs,
            detail: `Documento temporário removido em ${latencyMs} ms.`,
          });
        } catch (error) {
          writeVerified = false;
          const latencyMs = Date.now() - t0;
          const errInfo = buildStructuredErrorInfo(error, OperationType.DELETE, probePath);
          addLog('ERROR', 'write_cleanup_delete', `Falha ao limpar documento de teste: ${errInfo.error}`, {
            firestoreErrorInfo: errInfo,
          });
          steps.push({
            id: 'write_cleanup_delete',
            label: 'Limpeza do Registro de Teste (Delete)',
            operation: 'delete',
            path: probePath,
            status: 'failed',
            latencyMs,
            detail: errInfo.error,
            errorCode: extractErrorCode(error),
          });
        }
      } else {
        steps.push({
          id: 'write_cleanup_delete',
          label: 'Limpeza do Registro de Teste (Delete)',
          operation: 'delete',
          path: probePath,
          status: 'skipped',
          latencyMs: 0,
          detail: 'Mantido conforme opção keepTestDocument=true.',
        });
      }
    }
  } else {
    steps.push({
      id: 'write_roundtrip',
      label: 'Ciclo Escrita / Update / Delete Autenticado',
      operation: 'create',
      path: 'connectionTests/{uid}',
      status: 'skipped',
      latencyMs: 0,
      detail: 'Requer login com Google verificado para validar escrita protegida por regras.',
    });

    if (verifySecurityGateWhenUnauthenticated) {
      const t0 = Date.now();
      const gatePath = 'users/probeUnauth/private/info';
      addLog('DEBUG', 'security_gate_check', `Verificando bloqueio anônimo em '${gatePath}'...`);
      try {
        await getDocFromServer(doc(db, 'users', 'probeUnauth', 'private', 'info'));
        const latencyMs = Date.now() - t0;
        addLog('WARN', 'security_gate_check', 'Leitura privada não autenticada não foi bloqueada!', {
          path: gatePath,
        });
        steps.push({
          id: 'security_gate_check',
          label: 'Barreira de Segurança (Sem Auth)',
          operation: 'security',
          path: gatePath,
          status: 'failed',
          latencyMs,
          detail: 'Leitura sem autenticação não retornou permission-denied.',
        });
      } catch (error) {
        const latencyMs = Date.now() - t0;
        const code = extractErrorCode(error);
        const blockedProperly = code.includes('permission-denied');
        addLog(
          blockedProperly ? 'SUCCESS' : 'WARN',
          'security_gate_check',
          blockedProperly
            ? `Regras de segurança ativas: acesso privado sem auth bloqueado (${code}) em ${latencyMs} ms.`
            : `Resposta inesperada no teste de barreira: ${code}`,
          { path: gatePath, code, latencyMs }
        );
        steps.push({
          id: 'security_gate_check',
          label: 'Barreira de Segurança (Sem Auth)',
          operation: 'security',
          path: gatePath,
          status: blockedProperly ? 'passed' : 'failed',
          latencyMs,
          detail: blockedProperly
            ? `Acesso privado anônimo bloqueado corretamente (${code}) em ${latencyMs} ms.`
            : `Código retornado: ${code}`,
          errorCode: code,
        });
      }
    }
  }

  const finishedMs = Date.now();
  const totalDurationMs = finishedMs - startedMs;
  const hasFailed = steps.some((s) => s.status === 'failed');
  const hasSkipped = steps.some((s) => s.status === 'skipped');
  const overallStatus: FirestoreDiagnosticReport['overallStatus'] = hasFailed
    ? 'error'
    : hasSkipped
    ? 'partial'
    : 'healthy';

  const report: FirestoreDiagnosticReport = {
    runId,
    startedAtIso,
    finishedAtIso: new Date(finishedMs).toISOString(),
    totalDurationMs,
    overallStatus,
    database: dbMeta,
    authSummary,
    readVerified,
    writeVerified,
    steps,
    logs,
  };

  addLog('INFO', 'summary', `Diagnóstico concluído (${overallStatus.toUpperCase()}) em ${totalDurationMs} ms.`, {
    readVerified,
    writeVerified,
    passed: steps.filter((s) => s.status === 'passed').length,
    failed: steps.filter((s) => s.status === 'failed').length,
    skipped: steps.filter((s) => s.status === 'skipped').length,
  });

  if (verboseConsole) {
    if (typeof console.table === 'function') {
      console.table(
        steps.map((s) => ({
          Etapa: s.label,
          Operação: s.operation,
          Caminho: s.path,
          Status: s.status.toUpperCase(),
          Latência: `${s.latencyMs}ms`,
          Detalhe: s.detail,
        }))
      );
    }
    if (typeof console.groupEnd === 'function') {
      console.groupEnd();
    }
  }

  return report;
}

export function formatFirestoreDiagnosticReport(report: FirestoreDiagnosticReport): string {
  const header = [
    `=== Guiaponto Firestore Connection Diagnostic ===`,
    `Run ID: ${report.runId}`,
    `Status Geral: ${report.overallStatus.toUpperCase()}`,
    `Duração Total: ${report.totalDurationMs} ms`,
    `Projeto: ${report.database.projectId} | Banco: ${report.database.firestoreDatabaseId}`,
    `Leitura Servidor: ${report.readVerified ? 'OK' : 'FALHA'} | Escrita Autenticada: ${
      report.writeVerified === null ? 'IGNORADA (sem login)' : report.writeVerified ? 'OK' : 'FALHA'
    }`,
    `Auth: ${
      report.authSummary.authenticated
        ? `${report.authSummary.emailMasked} (uid=${report.authSummary.uid}, verified=${report.authSummary.emailVerified})`
        : 'Não autenticado'
    }`,
    ``,
    `--- ETAPAS ---`,
    ...report.steps.map(
      (s) =>
        `[${s.status.toUpperCase()}] ${s.label} (${s.path}) · ${s.latencyMs}ms — ${s.detail}`
    ),
    ``,
    `--- LOGS DETALHADOS ---`,
    ...report.logs.map((l) => {
      const extra = l.details ? ` | ${JSON.stringify(l.details)}` : '';
      return `${l.timestampIso} (+${l.elapsedMs}ms) [${l.level}] [${l.step}] ${l.message}${extra}`;
    }),
  ];
  return header.join('\n');
}

if (typeof window !== 'undefined') {
  (window as any).runFirestoreConnectionTest = runFirestoreConnectionTest;
}
