import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth, Auth } from 'firebase-admin/auth';
import fs from 'fs';
import path from 'path';

function resolveFirebaseProjectId(): string | undefined {
  if (process.env.FIREBASE_PROJECT_ID?.trim()) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        projectId?: string;
      };
      if (parsed?.projectId) {
        return parsed.projectId;
      }
    }
  } catch (err) {
    console.warn('Could not read firebase-applet-config.json:', err);
  }
  return undefined;
}

let cachedAdminAuth: Auth | null = null;

export function getAdminAuth(): Auth | null {
  if (cachedAdminAuth) return cachedAdminAuth;
  const projectId = resolveFirebaseProjectId();
  if (!projectId) return null;
  if (!getApps().length) {
    initializeApp({ projectId });
  }
  cachedAdminAuth = getAuth();
  return cachedAdminAuth;
}
