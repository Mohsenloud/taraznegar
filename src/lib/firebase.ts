import { initializeApp, type FirebaseOptions } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';

const configModules = import.meta.glob<{ default?: FirebaseOptions }>(
  '../../firebase-applet-config.json',
  { eager: true }
);

function resolveClientFirebaseConfig(): FirebaseOptions | null {
  const fileConfig = Object.values(configModules)[0]?.default;
  if (fileConfig?.apiKey && fileConfig?.projectId) {
    return fileConfig;
  }

  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
  const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN;
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
  const appId = import.meta.env.VITE_FIREBASE_APP_ID;

  if (apiKey && projectId) {
    return {
      apiKey,
      authDomain: authDomain || `${projectId}.firebaseapp.com`,
      projectId,
      appId,
    };
  }

  return null;
}

const resolvedConfig = resolveClientFirebaseConfig();
const app = resolvedConfig ? initializeApp(resolvedConfig) : null;

export const auth: Auth | null = app ? getAuth(app) : null;
export const googleAuthProvider: GoogleAuthProvider | null = app
  ? new GoogleAuthProvider()
  : null;
export const isFirebaseEnabled: boolean = Boolean(auth && googleAuthProvider);
