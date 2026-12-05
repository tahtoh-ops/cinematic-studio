import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type { UserRole } from '../../shared/contracts/studio.ts';
import { upsertUser, getUserById } from '../database/store.ts';

const OWNER_EMAIL = 'elt65132@gmail.com';

let firebaseAdminInitialized = false;

function ensureFirebaseAuthVerifier() {
  if (firebaseAdminInitialized) return;
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    if (raw.projectId && raw.projectId !== 'remixed-project-id') {
      if (getApps().length === 0) {
        initializeApp({ projectId: raw.projectId });
      }
      firebaseAdminInitialized = true;
    }
  }
}

export interface AuthenticatedUser {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  emailVerified: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export async function authenticateRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'Empty authentication token.' });
      return;
    }

    ensureFirebaseAuthVerifier();
    if (!firebaseAdminInitialized) {
      res.status(503).json({ error: 'Firebase project authentication is not configured.' });
      return;
    }

    const decoded = await getAuth().verifyIdToken(token);
    const email = (decoded.email || '').toLowerCase();
    const existing = getUserById(decoded.uid);

    let role: UserRole = existing?.role ?? 'MEMBER';
    if (email === OWNER_EMAIL && decoded.email_verified) {
      role = 'OWNER';
    }

    const displayName = decoded.name || email.split('@')[0] || 'Studio Director';
    const userRecord = upsertUser({
      uid: decoded.uid,
      email,
      displayName,
      role,
    });

    req.user = {
      uid: userRecord.uid,
      email: userRecord.email,
      displayName: userRecord.display_name,
      role: userRecord.role,
      emailVerified: Boolean(decoded.email_verified),
    };
    next();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid session token';
    res.status(401).json({ error: `Authentication failed: ${message}` });
  }
}

export function requireAdminOrOwner(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'OWNER' && req.user.role !== 'ADMIN') {
    res.status(403).json({ error: 'Forbidden: Studio Owner or Admin role required.' });
    return;
  }
  next();
}

export function requireOwner(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'OWNER') {
    res.status(403).json({ error: 'Forbidden: Studio Owner role required.' });
    return;
  }
  next();
}
