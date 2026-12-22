import type { NextFunction, Request, Response } from 'express';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../src/domain/identity.ts';
import { adminAuth, adminDb } from './firebaseAdmin.ts';

export interface AuthedUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
  isAdmin: boolean;
  providerId?: string;
}

export function extractToken(req: Request): string | null {
  const header = req.header('authorization');
  if (header && /^bearer\s+/i.test(header)) {
    return header.replace(/^bearer\s+/i, '').trim();
  }
  const queryToken = req.query.token;
  if (typeof queryToken === 'string' && queryToken.trim()) {
    return queryToken.trim();
  }
  return null;
}

export async function authenticateRequest(req: Request): Promise<AuthedUser | null> {
  if (!adminAuth) return null;
  const token = extractToken(req);
  if (!token) return null;

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    let isAdmin = Boolean(
      decoded.email &&
        decoded.email_verified &&
        decoded.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
    );

    if (!isAdmin && adminDb) {
      const adminSnap = await adminDb.collection('admins').doc(decoded.uid).get();
      isAdmin = adminSnap.exists;
    }

    let providerId: string | undefined;
    if (adminDb) {
      const providerSnap = await adminDb
        .collection('providers')
        .where('ownerUid', '==', decoded.uid)
        .limit(1)
        .get();
      if (!providerSnap.empty) providerId = providerSnap.docs[0].id;
    }

    return {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: Boolean(decoded.email_verified),
      isAdmin,
      providerId,
    };
  } catch {
    return null;
  }
}

function attachUser(req: Request, user: AuthedUser) {
  (req as Request & { user?: AuthedUser }).user = user;
}

export function getRequestUser(req: Request): AuthedUser | undefined {
  return (req as Request & { user?: AuthedUser }).user;
}

export function requireUser(req: Request, res: Response, next: NextFunction): void {
  void authenticateRequest(req).then((user) => {
    if (!user) {
      res.status(401).json({ ok: false, error: 'Authentication required' });
      return;
    }
    attachUser(req, user);
    next();
  });
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  void authenticateRequest(req).then((user) => {
    if (!user) {
      res.status(401).json({ ok: false, error: 'Authentication required' });
      return;
    }
    if (!user.isAdmin) {
      res.status(403).json({ ok: false, error: 'Administrator access required' });
      return;
    }
    attachUser(req, user);
    next();
  });
}

export function requireProviderOrAdmin(req: Request, res: Response, next: NextFunction): void {
  void authenticateRequest(req).then((user) => {
    if (!user) {
      res.status(401).json({ ok: false, error: 'Authentication required' });
      return;
    }
    if (!user.isAdmin && !user.providerId) {
      res.status(403).json({ ok: false, error: 'Provider or administrator access required' });
      return;
    }
    attachUser(req, user);
    next();
  });
}
