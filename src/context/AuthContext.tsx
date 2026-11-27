import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  auth,
  googleAuthProvider,
  isFirebaseEnabled,
} from '../lib/firebase.ts';

const LOCAL_TOKEN_STORAGE_KEY = 'taraznegar_local_token';
const LOCAL_USER_STORAGE_KEY = 'taraznegar_local_user';

export interface AuthSessionUser {
  uid: string | null;
  email: string | null;
  displayName: string | null;
  username?: string | null;
  mode: 'firebase' | 'local';
}

interface AuthContextValue {
  user: AuthSessionUser | null;
  token: string | null;
  loading: boolean;
  error: string | null;
  clearError: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithCredentials: (identifier: string, password: string) => Promise<void>;
  signOut: (reasonMessage?: string) => Promise<void>;
  getFreshToken: () => Promise<string | null>;
  isFirebaseEnabled: boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function readStoredLocalSession(): {
  token: string;
  user: AuthSessionUser;
} | null {
  try {
    const token = localStorage.getItem(LOCAL_TOKEN_STORAGE_KEY);
    const rawUser = localStorage.getItem(LOCAL_USER_STORAGE_KEY);
    if (!token || !token.startsWith('local.') || !rawUser) return null;
    const parsed = JSON.parse(rawUser);
    return {
      token,
      user: {
        uid: null,
        email: parsed.email || null,
        displayName: parsed.name || parsed.username || null,
        username: parsed.username || null,
        mode: 'local',
      },
    };
  } catch {
    return null;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firebaseToken, setFirebaseToken] = useState<string | null>(null);
  const [localSession, setLocalSession] = useState<{
    token: string;
    user: AuthSessionUser;
  } | null>(() => readStoredLocalSession());
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const localTokenRef = useRef<string | null>(localSession?.token || null);
  localTokenRef.current = localSession?.token || null;

  const firebaseTokenRef = useRef<string | null>(firebaseToken);
  firebaseTokenRef.current = firebaseToken;

  useEffect(() => {
    if (!auth) {
      setLoading(false);
      return;
    }

    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (!active) return;
      if (currentUser) {
        try {
          const idToken = await currentUser.getIdToken();
          if (!active) return;
          firebaseTokenRef.current = idToken;
          setFirebaseToken(idToken);
          setFirebaseUser(currentUser);
        } catch (err) {
          console.error('Error getting ID token:', err);
          if (!active) return;
          firebaseTokenRef.current = null;
          setFirebaseToken(null);
          setFirebaseUser(currentUser);
        }
      } else {
        firebaseTokenRef.current = null;
        setFirebaseToken(null);
        setFirebaseUser(null);
      }
      setLoading(false);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const user = useMemo<AuthSessionUser | null>(() => {
    if (localSession) {
      return localSession.user;
    }
    if (firebaseUser) {
      return {
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        displayName: firebaseUser.displayName,
        mode: 'firebase',
      };
    }
    return null;
  }, [
    localSession,
    firebaseUser?.uid,
    firebaseUser?.email,
    firebaseUser?.displayName,
  ]);

  const token: string | null = localSession
    ? localSession.token
    : firebaseToken;

  const clearLocalStorageSession = useCallback(() => {
    localTokenRef.current = null;
    try {
      localStorage.removeItem(LOCAL_TOKEN_STORAGE_KEY);
      localStorage.removeItem(LOCAL_USER_STORAGE_KEY);
    } catch {
      // ignore storage failure
    }
    setLocalSession(null);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!auth || !googleAuthProvider) {
      setError('ورود با حساب گوگل در این سرور پیکربندی نشده است.');
      return;
    }
    setError(null);
    clearLocalStorageSession();
    try {
      const result = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await result.user.getIdToken();
      firebaseTokenRef.current = idToken;
      setFirebaseToken(idToken);
      setFirebaseUser(result.user);
    } catch (err: any) {
      console.error('Google Sign-In Error:', err);
      setError(
        err?.message || 'خطا در ورود با حساب گوگل. لطفاً مجدداً تلاش کنید.'
      );
    }
  }, [clearLocalStorageSession]);

  const signInWithCredentials = useCallback(async (identifier: string, password: string) => {
    setError(null);
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: identifier.trim(), password }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.token || !data.user) {
      const msg = data.error || 'نام کاربری یا رمز عبور نادرست است.';
      setError(msg);
      throw new Error(msg);
    }

    // Ensure no conflicting Firebase user session remains active
    if (auth?.currentUser) {
      await firebaseSignOut(auth).catch(() => {});
      firebaseTokenRef.current = null;
      setFirebaseUser(null);
      setFirebaseToken(null);
    }

    const sessionUser: AuthSessionUser = {
      uid: null,
      email: data.user.email || null,
      displayName: data.user.name || data.user.username || null,
      username: data.user.username || null,
      mode: 'local',
    };

    localTokenRef.current = data.token;
    try {
      localStorage.setItem(LOCAL_TOKEN_STORAGE_KEY, data.token);
      localStorage.setItem(
        LOCAL_USER_STORAGE_KEY,
        JSON.stringify({
          name: data.user.name,
          username: data.user.username,
          email: data.user.email,
        })
      );
    } catch {
      // ignore storage failure
    }

    setLocalSession({ token: data.token, user: sessionUser });
  }, []);

  const signOut = useCallback(async (reasonMessage?: string) => {
    setError(reasonMessage || null);
    clearLocalStorageSession();
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      }).catch(() => {});
      if (auth?.currentUser) {
        await firebaseSignOut(auth);
      }
      firebaseTokenRef.current = null;
      setFirebaseUser(null);
      setFirebaseToken(null);
    } catch (err: any) {
      console.error('Sign-Out Error:', err);
      if (!reasonMessage) {
        setError('خطا در خروج از حساب کاربری.');
      }
    }
  }, [clearLocalStorageSession]);

  const getFreshToken = useCallback(async (): Promise<string | null> => {
    if (localTokenRef.current) {
      return localTokenRef.current;
    }
    if (!auth?.currentUser) {
      return firebaseTokenRef.current;
    }
    try {
      const fresh = await auth.currentUser.getIdToken();
      if (fresh !== firebaseTokenRef.current) {
        firebaseTokenRef.current = fresh;
        setFirebaseToken(fresh);
      }
      return fresh;
    } catch {
      return firebaseTokenRef.current;
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        error,
        clearError,
        signInWithGoogle,
        signInWithCredentials,
        signOut,
        getFreshToken,
        isFirebaseEnabled,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
