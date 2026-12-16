import fs from 'node:fs';
import path from 'node:path';
import { cert, getApp, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

interface AppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

const DEFAULT_PROJECT_ID = 'gen-lang-client-0974544160';
const DEFAULT_DATABASE_ID = 'ai-studio-210578af-ccf0-4119-aa21-b72595e42a37';

function readAppletConfig(): AppletConfig {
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
        return JSON.parse(fs.readFileSync(filePath, 'utf8')) as AppletConfig;
      }
    } catch {
      // Try next candidate
    }
  }
  return {};
}

const appletConfig = readAppletConfig();

function resolveProjectId(): string {
  return (
    process.env['FIREBASE_PROJECT_ID']?.trim() ||
    appletConfig.projectId ||
    DEFAULT_PROJECT_ID
  );
}

function resolveDatabaseId(): string {
  return (
    process.env['FIREBASE_DATABASE_ID']?.trim() ||
    appletConfig.firestoreDatabaseId ||
    DEFAULT_DATABASE_ID
  );
}

function resolveServiceAccount(): ServiceAccount | null {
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
      const parsed = JSON.parse(decoded) as Record<string, unknown>;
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
        return { projectId, clientEmail, privateKey };
      }
    } catch (err) {
      console.error('FIREBASE_SERVICE_ACCOUNT_JSON inválido:', err);
    }
  }

  const clientEmail = process.env['FIREBASE_CLIENT_EMAIL']?.trim();
  const privateKey = process.env['FIREBASE_PRIVATE_KEY']?.replace(/\\n/g, '\n').trim();
  if (clientEmail && privateKey) {
    return {
      projectId: resolveProjectId(),
      clientEmail,
      privateKey,
    };
  }

  const gacPath = process.env['GOOGLE_APPLICATION_CREDENTIALS']?.trim();
  if (gacPath && fs.existsSync(gacPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(gacPath, 'utf8')) as Record<string, unknown>;
      if (typeof parsed['client_email'] === 'string' && typeof parsed['private_key'] === 'string') {
        return {
          projectId:
            (typeof parsed['project_id'] === 'string' && parsed['project_id']) ||
            resolveProjectId(),
          clientEmail: parsed['client_email'],
          privateKey: parsed['private_key'].replace(/\\n/g, '\n'),
        };
      }
    } catch {
      // Ignore malformed file
    }
  }

  return null;
}

const serviceAccount = resolveServiceAccount();
const projectId = resolveProjectId();
const databaseId = resolveDatabaseId();

function createAdminApp(): { app: App; hasCert: boolean } {
  if (getApps().length > 0) {
    return { app: getApp(), hasCert: Boolean(serviceAccount) };
  }
  if (serviceAccount) {
    if (serviceAccount.projectId && serviceAccount.projectId !== projectId) {
      console.warn(
        `Aviso: project_id da conta de serviço (${serviceAccount.projectId}) difere de ${projectId}; mantendo ${projectId} para validação de tokens.`,
      );
    }
    try {
      return {
        app: initializeApp({
          credential: cert(serviceAccount),
          projectId,
        }),
        hasCert: true,
      };
    } catch (err) {
      console.error('Falha ao inicializar credencial Firebase Admin; usando fallback por projectId:', err);
    }
  }
  return {
    app: initializeApp({ projectId }),
    hasCert: false,
  };
}

const { app: adminApp, hasCert } = createAdminApp();

export const adminAuth = getAuth(adminApp);

let cachedDb: Firestore | null = null;

export function hasAdminDbCredentials(): boolean {
  return hasCert;
}

export function getAdminDb(): Firestore {
  if (!hasCert) {
    throw new AdminCredentialsMissingError();
  }
  if (!cachedDb) {
    cachedDb = databaseId && databaseId !== '(default)'
      ? getFirestore(adminApp, databaseId)
      : getFirestore(adminApp);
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
    projectId,
    databaseId,
    hasServiceAccount: hasCert,
  };
}
