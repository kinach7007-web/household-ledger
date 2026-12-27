import fs from 'node:fs';
import path from 'node:path';
import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

interface AppletFirebaseConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

function readFirebaseConfig(): AppletFirebaseConfig {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(cfgPath, 'utf8');
  return JSON.parse(raw) as AppletFirebaseConfig;
}

export function getAdminServices() {
  const cfg = readFirebaseConfig();
  const saJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();

  const app = getApps().length
    ? getApp()
    : saJson
    ? initializeApp({
        credential: cert(JSON.parse(saJson)),
        projectId: cfg.projectId,
      })
    : initializeApp({
        projectId: cfg.projectId,
      });

  const db =
    cfg.firestoreDatabaseId && cfg.firestoreDatabaseId !== '(default)'
      ? getFirestore(app, cfg.firestoreDatabaseId)
      : getFirestore(app);

  const auth = getAuth(app);
  return { app, db, auth, hasServiceAccount: Boolean(saJson) };
}
