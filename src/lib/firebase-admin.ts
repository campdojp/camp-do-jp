import fs from 'node:fs';
import path from 'node:path';
import {
  cert,
  getApp,
  getApps,
  initializeApp,
  type App,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

interface AppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

const DEFAULT_PROJECT_ID = 'gen-lang-client-0974544160';
const DEFAULT_DATABASE_ID = 'ai-studio-210578af-ccf0-4119-aa21-b72595e42a37';

let cachedAppletConfig: AppletConfig | null = null;
let cachedServiceAccount: ServiceAccount | null | undefined;
let cachedAdminApp: App | null = null;
let cachedHasCert: boolean | null = null;
let cachedAdminAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

function readAppletConfig(): AppletConfig {
  if (cachedAppletConfig) return cachedAppletConfig;
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(process.cwd(), '../firebase-applet-config.json'),
  ];
  if (typeof __dirname === 'string') {
    candidates.push(
      path.resolve(__dirname, '../../firebase-applet-config.json'),
      path.resolve(__dirname, '../firebase-applet-config.json'),
      path.resolve(__dirname, 'firebase-applet-config.json'),
    );
  }
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        cachedAppletConfig = JSON.parse(fs.readFileSync(filePath, 'utf8')) as AppletConfig;
        return cachedAppletConfig;
      }
    } catch {
      // Try next candidate
    }
  }
  cachedAppletConfig = {};
  return cachedAppletConfig;
}

function resolveProjectId(): string {
  const cfg = readAppletConfig();
  return (
    process.env['FIREBASE_PROJECT_ID']?.trim() ||
    cfg.projectId ||
    DEFAULT_PROJECT_ID
  );
}

function resolveDatabaseId(): string {
  const cfg = readAppletConfig();
  return (
    process.env['FIREBASE_DATABASE_ID']?.trim() ||
    cfg.firestoreDatabaseId ||
    DEFAULT_DATABASE_ID
  );
}

function parseServiceAccountJson(raw: string): Record<string, unknown> | null {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    // Recover if pasted into Vercel env vars with literal newlines inside private_key
    try {
      const normalized = raw.replace(/\r?\n/g, '\\n');
      return JSON.parse(normalized) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
}

function resolveServiceAccount(): ServiceAccount | null {
  if (cachedServiceAccount !== undefined) {
    return cachedServiceAccount;
  }

  let rawJson = process.env['FIREBASE_SERVICE_ACCOUNT_JSON']?.trim();
  if (rawJson) {
    if (
      (rawJson.startsWith('"') && rawJson.endsWith('"')) ||
      (rawJson.startsWith("'") && rawJson.endsWith("'"))
    ) {
      rawJson = rawJson.slice(1, -1).trim();
    }
    try {
      const decoded = rawJson.startsWith('{')
        ? rawJson
        : Buffer.from(rawJson, 'base64').toString('utf8');
      const parsed = parseServiceAccountJson(decoded);
      if (parsed) {
        const projectId =
          (typeof parsed['project_id'] === 'string' && parsed['project_id']) ||
          (typeof parsed['projectId'] === 'string' && parsed['projectId']) ||
          resolveProjectId();
        const clientEmail =
          (typeof parsed['client_email'] === 'string' && parsed['client_email']) ||
          (typeof parsed['clientEmail'] === 'string' && parsed['clientEmail']) ||
          '';
        const privateKeyRaw =
          (typeof parsed['private_key'] === 'string' && parsed['private_key']) ||
          (typeof parsed['privateKey'] === 'string' && parsed['privateKey']) ||
          '';
        const privateKey = privateKeyRaw.replace(/\\n/g, '\n');
        if (clientEmail && privateKey) {
          cachedServiceAccount = { projectId, clientEmail, privateKey };
          return cachedServiceAccount;
        }
      } else {
        console.error('FIREBASE_SERVICE_ACCOUNT_JSON inválido: JSON malformado.');
      }
    } catch (err) {
      console.error('FIREBASE_SERVICE_ACCOUNT_JSON inválido:', err);
    }
  }

  const clientEmail = process.env['FIREBASE_CLIENT_EMAIL']?.trim();
  const privateKey = process.env['FIREBASE_PRIVATE_KEY']?.replace(/\\n/g, '\n').trim();
  if (clientEmail && privateKey) {
    cachedServiceAccount = {
      projectId: resolveProjectId(),
      clientEmail,
      privateKey,
    };
    return cachedServiceAccount;
  }

  const gacPath = process.env['GOOGLE_APPLICATION_CREDENTIALS']?.trim();
  if (gacPath && fs.existsSync(gacPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(gacPath, 'utf8')) as Record<string, unknown>;
      if (typeof parsed['client_email'] === 'string' && typeof parsed['private_key'] === 'string') {
        cachedServiceAccount = {
          projectId:
            (typeof parsed['project_id'] === 'string' && parsed['project_id']) ||
            resolveProjectId(),
          clientEmail: parsed['client_email'],
          privateKey: parsed['private_key'].replace(/\\n/g, '\n'),
        };
        return cachedServiceAccount;
      }
    } catch {
      // Ignore malformed file
    }
  }

  cachedServiceAccount = null;
  return null;
}

export function getAdminApp(): { app: App; hasCert: boolean } {
  if (cachedAdminApp && cachedHasCert !== null) {
    return { app: cachedAdminApp, hasCert: cachedHasCert };
  }

  const sa = resolveServiceAccount();
  const projectId = resolveProjectId();

  if (getApps().length > 0) {
    cachedAdminApp = getApp();
    cachedHasCert = Boolean(sa);
    return { app: cachedAdminApp, hasCert: cachedHasCert };
  }

  if (sa) {
    if (sa.projectId && sa.projectId !== projectId) {
      console.warn(
        `Aviso: project_id da conta de serviço (${sa.projectId}) difere de ${projectId}; mantendo ${projectId} para validação de tokens.`,
      );
    }
    try {
      cachedAdminApp = initializeApp({
        credential: cert(sa),
        projectId,
      });
      cachedHasCert = true;
      return { app: cachedAdminApp, hasCert: true };
    } catch (err) {
      console.error('Falha ao inicializar credencial Firebase Admin; usando fallback por projectId:', err);
    }
  }

  cachedAdminApp = initializeApp({ projectId });
  cachedHasCert = false;
  return { app: cachedAdminApp, hasCert: false };
}

export function getAdminAuth(): Auth {
  if (!cachedAdminAuth) {
    const { app } = getAdminApp();
    cachedAdminAuth = getAuth(app);
  }
  return cachedAdminAuth;
}

export function hasAdminDbCredentials(): boolean {
  return Boolean(resolveServiceAccount());
}

export function getAdminDb(): Firestore {
  const { app, hasCert } = getAdminApp();
  if (!hasCert) {
    throw new AdminCredentialsMissingError();
  }
  if (!cachedDb) {
    const databaseId = resolveDatabaseId();
    cachedDb =
      databaseId && databaseId !== '(default)'
        ? getFirestore(app, databaseId)
        : getFirestore(app);
  }
  return cachedDb;
}

export const ADMIN_DB_MISSING_MESSAGE =
  'Credenciais de servidor do Firebase Admin não configuradas. Adicione a variável de ambiente FIREBASE_SERVICE_ACCOUNT_JSON (ou FIREBASE_CLIENT_EMAIL e FIREBASE_PRIVATE_KEY) na Vercel / .env para habilitar gravações seguras no servidor.';

export class AdminCredentialsMissingError extends Error {
  readonly code = 'ADMIN_CREDENTIALS_MISSING';
  constructor() {
    super(ADMIN_DB_MISSING_MESSAGE);
    this.name = 'AdminCredentialsMissingError';
  }
}

export function getFirebaseAdminStatus() {
  return {
    projectId: resolveProjectId(),
    databaseId: resolveDatabaseId(),
    hasServiceAccount: Boolean(resolveServiceAccount()),
  };
}
