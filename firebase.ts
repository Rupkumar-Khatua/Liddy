import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  onAuthStateChanged,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from './firebase-applet-config.json';
import { safeLocalStorage } from './utils/safeStorage';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const gmailProvider = new GoogleAuthProvider();
gmailProvider.addScope('https://www.googleapis.com/auth/gmail.send');
gmailProvider.setCustomParameters({ prompt: 'consent', include_granted_scopes: 'true' });

export const workspaceProvider = new GoogleAuthProvider();
workspaceProvider.addScope('https://www.googleapis.com/auth/gmail.send');
workspaceProvider.addScope('https://www.googleapis.com/auth/gmail.readonly');
workspaceProvider.addScope('https://www.googleapis.com/auth/drive.readonly');
workspaceProvider.addScope('https://www.googleapis.com/auth/spreadsheets.readonly');
workspaceProvider.setCustomParameters({ prompt: 'consent', include_granted_scopes: 'true' });

// Strictly in-memory OAuth access token (never stored in localStorage or sessionStorage)
let inMemoryWorkspaceAccessToken: string | null = null;
let inMemoryWorkspaceTokenEmail: string | null = null;

if (typeof window !== 'undefined') {
  onAuthStateChanged(auth, (user) => {
    if (!user) {
      inMemoryWorkspaceAccessToken = null;
      inMemoryWorkspaceTokenEmail = null;
    }
  });
}

export const getWorkspaceAccessToken = (): string | null => inMemoryWorkspaceAccessToken;
export const getWorkspaceConnectedEmail = (): string | null => inMemoryWorkspaceTokenEmail;
export const hasWorkspaceAccessToken = (): boolean => Boolean(inMemoryWorkspaceAccessToken);
export const disconnectGoogleWorkspace = () => {
  inMemoryWorkspaceAccessToken = null;
  inMemoryWorkspaceTokenEmail = null;
};

export const getGmailAccessToken = getWorkspaceAccessToken;
export const getGmailTokenEmail = getWorkspaceConnectedEmail;
export const hasGmailAccessToken = hasWorkspaceAccessToken;
export const clearGmailAccessToken = disconnectGoogleWorkspace;

export const connectGoogleWorkspace = async (): Promise<{ accessToken: string; email: string }> => {
  const result = await signInWithPopup(auth, workspaceProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken;
  if (!token) {
    throw new Error('Google did not return an OAuth access token. Please allow access in the Google popup.');
  }
  inMemoryWorkspaceAccessToken = token;
  inMemoryWorkspaceTokenEmail = result.user.email || '';
  return { accessToken: token, email: inMemoryWorkspaceTokenEmail };
};

export const connectGmailForReceipts = async (): Promise<{ accessToken: string; email: string }> => {
  const result = await signInWithPopup(auth, gmailProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken;
  if (!token) {
    throw new Error('Google did not return an OAuth access token for Gmail delivery.');
  }
  inMemoryWorkspaceAccessToken = token;
  inMemoryWorkspaceTokenEmail = result.user.email || '';
  return { accessToken: token, email: inMemoryWorkspaceTokenEmail };
};

export async function testGoogleWorkspaceConnector(
  slug: string,
  accessToken: string
): Promise<{ ok: boolean; message: string; latencyMs: number; toolsCount: number; accountEmail?: string }> {
  const started = Date.now();
  if (!accessToken) {
    return {
      ok: false,
      message: 'Google Workspace OAuth session is not active. Click Connect with Google first.',
      latencyMs: Date.now() - started,
      toolsCount: 0,
    };
  }
  const s = slug.toLowerCase();
  try {
    if (s.includes('gmail')) {
      const resp = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const latencyMs = Date.now() - started;
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          ok: false,
          message: data?.error?.message || `Gmail API check failed (HTTP ${resp.status}). Reconnect Google Workspace.`,
          latencyMs,
          toolsCount: 0,
        };
      }
      return {
        ok: true,
        message: `Live Gmail API verified (${data.emailAddress || 'authorized mailbox'}, ${data.messagesTotal ?? 0} messages indexed).`,
        latencyMs,
        toolsCount: 3,
        accountEmail: data.emailAddress || undefined,
      };
    }

    if (s.includes('sheet')) {
      const q = encodeURIComponent("mimeType='application/vnd.google-apps.spreadsheet' and trashed=false");
      const resp = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=5&fields=files(id,name)`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      const latencyMs = Date.now() - started;
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          ok: false,
          message: data?.error?.message || `Google Sheets API check failed (HTTP ${resp.status}). Reconnect Google Workspace.`,
          latencyMs,
          toolsCount: 0,
        };
      }
      const files = Array.isArray(data?.files) ? data.files : [];
      return {
        ok: true,
        message: `Live Google Sheets API verified (${files.length} recent spreadsheet${files.length === 1 ? '' : 's'} accessible).`,
        latencyMs,
        toolsCount: 3,
      };
    }

    // Google Drive default
    const resp = await fetch('https://www.googleapis.com/drive/v3/about?fields=user', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const latencyMs = Date.now() - started;
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        ok: false,
        message: data?.error?.message || `Google Drive API check failed (HTTP ${resp.status}). Reconnect Google Workspace.`,
        latencyMs,
        toolsCount: 0,
      };
    }
    return {
      ok: true,
      message: `Live Google Drive API verified (${data?.user?.emailAddress || 'authorized drive'}).`,
      latencyMs,
      toolsCount: 3,
      accountEmail: data?.user?.emailAddress || undefined,
    };
  } catch (err: any) {
    return {
      ok: false,
      message: err?.message || 'Unable to reach Google Workspace REST API.',
      latencyMs: Date.now() - started,
      toolsCount: 0,
    };
  }
}

export async function fetchGoogleWorkspaceContext(
  enabledSlugs: string[],
  accessToken: string | null
): Promise<string> {
  if (!accessToken || enabledSlugs.length === 0) return '';
  const slugs = enabledSlugs.map((s) => s.toLowerCase());
  const sections: string[] = [];

  const tasks: Array<Promise<void>> = [];

  if (slugs.some((s) => s.includes('gmail'))) {
    tasks.push(
      (async () => {
        try {
          const listResp = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(
              'invoice OR receipt OR payment OR billing OR statement'
            )}&maxResults=5`,
            { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(4500) }
          );
          if (!listResp.ok) return;
          const listData = await listResp.json().catch(() => ({}));
          const ids: string[] = Array.isArray(listData?.messages)
            ? listData.messages.slice(0, 5).map((m: any) => String(m.id || '')).filter(Boolean)
            : [];
          if (ids.length === 0) {
            sections.push('[Gmail]: Connected — no recent invoice/receipt threads matched.');
            return;
          }
          const lines = await Promise.all(
            ids.map(async (id) => {
              try {
                const msgResp = await fetch(
                  `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
                  { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(3500) }
                );
                if (!msgResp.ok) return null;
                const msg = await msgResp.json().catch(() => ({}));
                const hdrs: Array<{ name: string; value: string }> = Array.isArray(msg?.payload?.headers)
                  ? msg.payload.headers
                  : [];
                const subj = hdrs.find((h) => h.name === 'Subject')?.value || '(no subject)';
                const from = hdrs.find((h) => h.name === 'From')?.value || 'unknown';
                const snippet = String(msg?.snippet || '').slice(0, 120);
                return `  - ${subj} (from ${from}): ${snippet}`;
              } catch {
                return null;
              }
            })
          );
          const clean = lines.filter(Boolean);
          if (clean.length > 0) {
            sections.push(`[Gmail Billing Threads]:\n${clean.join('\n')}`);
          }
        } catch {}
      })()
    );
  }

  if (slugs.some((s) => s.includes('drive'))) {
    tasks.push(
      (async () => {
        try {
          const resp = await fetch(
            'https://www.googleapis.com/drive/v3/files?q=trashed%3Dfalse&pageSize=6&orderBy=modifiedTime%20desc&fields=files(name,mimeType,modifiedTime)',
            { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(4500) }
          );
          if (!resp.ok) return;
          const data = await resp.json().catch(() => ({}));
          const files = Array.isArray(data?.files) ? data.files : [];
          if (files.length > 0) {
            const list = files
              .map((f: any) => `  - ${f.name} (modified ${String(f.modifiedTime || '').slice(0, 10)})`)
              .join('\n');
            sections.push(`[Google Drive Recent Files]:\n${list}`);
          } else {
            sections.push('[Google Drive]: Connected — 0 recent files found.');
          }
        } catch {}
      })()
    );
  }

  if (slugs.some((s) => s.includes('sheet'))) {
    tasks.push(
      (async () => {
        try {
          const q = encodeURIComponent("mimeType='application/vnd.google-apps.spreadsheet' and trashed=false");
          const resp = await fetch(
            `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=5&orderBy=modifiedTime%20desc&fields=files(name,modifiedTime)`,
            { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(4500) }
          );
          if (!resp.ok) return;
          const data = await resp.json().catch(() => ({}));
          const files = Array.isArray(data?.files) ? data.files : [];
          if (files.length > 0) {
            const list = files
              .map((f: any) => `  - ${f.name} (updated ${String(f.modifiedTime || '').slice(0, 10)})`)
              .join('\n');
            sections.push(`[Google Sheets Workbooks]:\n${list}`);
          } else {
            sections.push('[Google Sheets]: Connected — 0 spreadsheets found.');
          }
        } catch {}
      })()
    );
  }

  await Promise.allSettled(tasks);
  return sections.join('\n\n').slice(0, 2400);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map((provider) => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL,
      })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export const testConnection = async () => {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
};

// testConnection is exported for explicit diagnostics instead of blocking initial module import.

export const signInWithGoogle = async () => {
  try {
    const userCredential = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(userCredential);
    if (credential?.accessToken) {
      inMemoryWorkspaceAccessToken = credential.accessToken;
      inMemoryWorkspaceTokenEmail = userCredential.user.email || '';
    }
    return userCredential.user;
  } catch (error) {
    console.error("Error signing in with Google", error);
    throw error;
  }
};

export const signUpWithEmail = async (email: string, pass: string, displayName?: string) => {
  try {
    const userCredential = await createUserWithEmailAndPassword(auth, email, pass);
    if (displayName && userCredential.user) {
      try {
        await updateProfile(userCredential.user, { displayName });
      } catch (profileErr) {
        console.warn("Profile name update deferred", profileErr);
      }
    }
    return userCredential.user;
  } catch (error) {
    console.error("Error creating account with email", error);
    throw error;
  }
};

export const signInWithEmail = async (email: string, pass: string) => {
  try {
    const userCredential = await signInWithEmailAndPassword(auth, email, pass);
    return userCredential.user;
  } catch (error) {
    console.error("Error signing in with email", error);
    throw error;
  }
};

export const sendPasswordReset = async (email: string) => {
  try {
    await sendPasswordResetEmail(auth, email);
  } catch (error) {
    console.error("Error sending password reset email", error);
    throw error;
  }
};

export const logout = async () => {
  try {
    clearGmailAccessToken();
    await signOut(auth);
    safeLocalStorage.removeItem('liddy_user_session');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('liddy_auth_change', { detail: null }));
    }
  } catch (error) {
    console.error("Error signing out", error);
    throw error;
  }
};
