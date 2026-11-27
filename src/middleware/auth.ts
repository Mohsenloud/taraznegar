import { Request, Response, NextFunction } from 'express';
import { getAdminAuth } from '../lib/firebase-admin.ts';
import { DecodedIdToken } from 'firebase-admin/auth';
import {
  verifyLocalSessionToken,
  LocalSessionPayload,
  LOCAL_SESSION_COOKIE_NAME,
  parseCookieValue,
} from '../lib/local-auth.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  localSession?: LocalSessionPayload;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  let token = '';

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice('Bearer '.length).trim();
  } else {
    const cookieToken = parseCookieValue(req.headers.cookie, LOCAL_SESSION_COOKIE_NAME);
    if (cookieToken) {
      token = cookieToken;
    }
  }

  if (!token) {
    res.status(401).json({ error: 'احراز هویت انجام نشده است. لطفاً وارد شوید.' });
    return;
  }

  if (token.startsWith('local.')) {
    const payload = verifyLocalSessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'نشست کاربری منقضی شده یا نامعتبر است. لطفاً مجدداً وارد شوید.' });
      return;
    }
    req.localSession = payload;
    next();
    return;
  }

  try {
    const adminAuth = getAdminAuth();
    if (!adminAuth) {
      res.status(503).json({
        error: 'ورود با حساب گوگل روی این سرور پیکربندی نشده است. لطفاً با نام کاربری و رمز عبور وارد شوید.',
      });
      return;
    }
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'توکن احراز هویت گوگل نامعتبر یا منقضی شده است.' });
  }
};
