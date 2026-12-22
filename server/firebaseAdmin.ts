import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

export const usingEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const projectId =
  process.env.GCLOUD_PROJECT ||
  process.env.GOOGLE_CLOUD_PROJECT ||
  process.env.FIREBASE_PROJECT_ID ||
  undefined;

let initError: string | null = null;
let app: ReturnType<typeof initializeApp> | null = null;

try {
  if (getApps().length > 0) {
    app = getApps()[0];
  } else {
    app = initializeApp({
      ...(projectId ? { projectId } : {}),
      ...(usingEmulator ? {} : { credential: applicationDefault() }),
    });
  }
} catch (error) {
  initError = error instanceof Error ? error.message : String(error);
  app = null;
}

export const adminApp = app;
export const adminDb = app ? getFirestore(app) : null;
export const adminAuth = app ? getAuth(app) : null;
export const isAdminConfigured = Boolean(app);
export const adminInitError = initError;
