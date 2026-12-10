import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

function resolveProjectId(): string {
  if (process.env['FIREBASE_PROJECT_ID']?.trim()) {
    return process.env['FIREBASE_PROJECT_ID'].trim();
  }
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../firebase-applet-config.json'),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { projectId?: string };
        if (raw.projectId) return raw.projectId;
      }
    } catch {
      // Try next candidate
    }
  }
  return 'gen-lang-client-0974544160';
}

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: resolveProjectId(),
    });

export const adminAuth = getAuth(adminApp);
