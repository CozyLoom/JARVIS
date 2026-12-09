import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../../firebase-applet-config.json';
import { GoogleServiceId } from '../../types/jarvis';
import { getApiBaseUrl } from '../chat/chatStore';

const firebaseApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);

export const GOOGLE_SCOPES = {
  youtubeRead: 'https://www.googleapis.com/auth/youtube.readonly',
  youtubeManage: 'https://www.googleapis.com/auth/youtube',
  gmailRead: 'https://www.googleapis.com/auth/gmail.readonly',
  gmailCompose: 'https://www.googleapis.com/auth/gmail.compose',
  gmailSend: 'https://www.googleapis.com/auth/gmail.send',
  calendarEvents: 'https://www.googleapis.com/auth/calendar.events',
  driveFile: 'https://www.googleapis.com/auth/drive.file',
  contactsRead: 'https://www.googleapis.com/auth/contacts.readonly',
} as const;

export const SCOPE_DESCRIPTIONS: Record<string, { service: string; plainEnglish: string }> = {
  [GOOGLE_SCOPES.youtubeRead]: {
    service: 'YouTube',
    plainEnglish: 'View your YouTube channel, playlists, and search videos',
  },
  [GOOGLE_SCOPES.youtubeManage]: {
    service: 'YouTube',
    plainEnglish: 'Create or edit your YouTube playlists',
  },
  [GOOGLE_SCOPES.gmailRead]: {
    service: 'Gmail',
    plainEnglish: 'Read and summarize your emails',
  },
  [GOOGLE_SCOPES.gmailCompose]: {
    service: 'Gmail',
    plainEnglish: 'Create email drafts for your review',
  },
  [GOOGLE_SCOPES.gmailSend]: {
    service: 'Gmail',
    plainEnglish: 'Send emails after your confirmation',
  },
  [GOOGLE_SCOPES.calendarEvents]: {
    service: 'Google Calendar',
    plainEnglish: 'View and create calendar events',
  },
  [GOOGLE_SCOPES.driveFile]: {
    service: 'Google Drive',
    plainEnglish: 'View and save files created or opened with JARVIS',
  },
  [GOOGLE_SCOPES.contactsRead]: {
    service: 'Google Contacts',
    plainEnglish: 'Read your contacts list',
  },
};

export const SERVICE_SCOPE_MAP: Record<GoogleServiceId, string[]> = {
  youtube: [GOOGLE_SCOPES.youtubeRead],
  gmail: [GOOGLE_SCOPES.gmailRead],
  calendar: [GOOGLE_SCOPES.calendarEvents],
  drive: [GOOGLE_SCOPES.driveFile],
  contacts: [GOOGLE_SCOPES.contactsRead],
};

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: {
    prompt?: string;
    scope?: string;
    login_hint?: string;
  }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            include_granted_scopes?: boolean;
            callback: (resp: GisTokenResponse) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => GisTokenClient;
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

// Keep OAuth access token strictly in memory (never in localStorage or sessionStorage).
let cachedAccessToken: string | null = null;
let tokenExpiresAtMs = 0;
let grantedScopesSet = new Set<string>();
let customClientIdOverride = '';

export function setCustomGoogleClientId(clientId: string): void {
  customClientIdOverride = clientId.trim();
}

export async function resolveGoogleClientId(): Promise<string> {
  if (customClientIdOverride) return customClientIdOverride;
  const envClient = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  if (envClient) return envClient;

  try {
    const res = await fetch(`${getApiBaseUrl()}/api/connections/config`);
    if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
      const data = (await res.json()) as { googleClientId?: string };
      if (data.googleClientId) return data.googleClientId.trim();
    }
  } catch {
    // fallback to firebase config below
  }

  const fbClient = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId || '';
  return fbClient.trim();
}

export function subscribeGoogleAuth(
  onUserChange: (user: User | null, scopes: string[]) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedAccessToken = null;
      tokenExpiresAtMs = 0;
      grantedScopesSet.clear();
    }
    onUserChange(user, Array.from(grantedScopesSet));
  });
}

export function getGrantedScopes(): string[] {
  return Array.from(grantedScopesSet);
}

export function hasScope(scope: string): boolean {
  return grantedScopesSet.has(scope);
}

export function hasActiveToken(): boolean {
  return Boolean(cachedAccessToken && Date.now() < tokenExpiresAtMs - 15_000);
}

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  const result = await signInWithPopup(auth, provider);
  const cred = GoogleAuthProvider.credentialFromResult(result);
  if (cred?.accessToken) {
    cachedAccessToken = cred.accessToken;
    tokenExpiresAtMs = Date.now() + 50 * 60 * 1000;
  }
  return result.user;
}

async function requestViaGis(
  clientId: string,
  scopes: string[],
  promptMode: '' | 'consent' | 'select_account',
  loginHint?: string
): Promise<GisTokenResponse> {
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('GIS_UNAVAILABLE');
  }

  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: scopes.join(' '),
      include_granted_scopes: true,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'Authorization was cancelled.'));
          return;
        }
        resolve(resp);
      },
      error_callback: (err) => {
        reject(new Error(err.message || err.type || 'Google sign-in popup was closed.'));
      },
    });

    client.requestAccessToken({
      prompt: promptMode,
      scope: scopes.join(' '),
      ...(loginHint ? { login_hint: loginHint } : {}),
    });
  });
}

export async function requestIncrementalScopes(newScopes: string[]): Promise<string[]> {
  const merged = Array.from(new Set([...grantedScopesSet, ...newScopes]));
  const clientId = await resolveGoogleClientId();
  const currentUser = auth.currentUser;

  if (clientId && window.google?.accounts?.oauth2) {
    try {
      const resp = await requestViaGis(
        clientId,
        merged,
        'consent',
        currentUser?.email || undefined
      );
      cachedAccessToken = resp.access_token || null;
      tokenExpiresAtMs = Date.now() + ((resp.expires_in || 3600) - 60) * 1000;
      const returnedScopes = (resp.scope || '').split(/\s+/).filter(Boolean);
      grantedScopesSet = new Set([...grantedScopesSet, ...returnedScopes, ...newScopes]);
      if (!auth.currentUser) {
        await signInWithGoogle().catch(() => null);
      }
      return Array.from(grantedScopesSet);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('GIS_UNAVAILABLE')) {
        throw err;
      }
    }
  }

  // Fallback to Firebase Auth popup with incremental scopes
  const provider = new GoogleAuthProvider();
  merged.forEach((s) => provider.addScope(s));
  const result = await signInWithPopup(auth, provider);
  const cred = GoogleAuthProvider.credentialFromResult(result);
  if (!cred?.accessToken) {
    throw new Error('Google did not return an access token. Please try again.');
  }
  cachedAccessToken = cred.accessToken;
  tokenExpiresAtMs = Date.now() + 50 * 60 * 1000;
  merged.forEach((s) => grantedScopesSet.add(s));
  return Array.from(grantedScopesSet);
}

export async function ensureFreshToken(requiredScopes: string[]): Promise<string> {
  if (cachedAccessToken && Date.now() < tokenExpiresAtMs - 20_000) {
    return cachedAccessToken;
  }

  const clientId = await resolveGoogleClientId();
  const scopeList = Array.from(new Set([...grantedScopesSet, ...requiredScopes]));
  if (clientId && window.google?.accounts?.oauth2 && auth.currentUser?.email) {
    try {
      const resp = await requestViaGis(clientId, scopeList, '', auth.currentUser.email);
      if (resp.access_token) {
        cachedAccessToken = resp.access_token;
        tokenExpiresAtMs = Date.now() + ((resp.expires_in || 3600) - 60) * 1000;
        return cachedAccessToken;
      }
    } catch {
      // Silent refresh failed; caller will ask user to reconnect clearly
    }
  }

  throw new Error('TOKEN_EXPIRED');
}

export function disconnectScopes(scopesToRemove: string[]): string[] {
  scopesToRemove.forEach((s) => grantedScopesSet.delete(s));
  return Array.from(grantedScopesSet);
}

export async function revokeAllGoogleAccess(): Promise<void> {
  const token = cachedAccessToken;
  cachedAccessToken = null;
  tokenExpiresAtMs = 0;
  grantedScopesSet.clear();

  if (token && window.google?.accounts?.oauth2) {
    await new Promise<void>((resolve) => {
      try {
        window.google!.accounts!.oauth2!.revoke(token, () => resolve());
      } catch {
        resolve();
      }
    });
  }

  await auth.signOut();
}

async function googleApiJson<T>(url: string, requiredScopes: string[], init?: RequestInit): Promise<T> {
  const token = await ensureFreshToken(requiredScopes);
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });

  if (res.status === 401) {
    cachedAccessToken = null;
    tokenExpiresAtMs = 0;
    throw new Error('TOKEN_EXPIRED');
  }
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Google API returned ${res.status}: ${txt.slice(0, 140)}`);
  }
  return (await res.json()) as T;
}

export async function testYouTubeConnection(): Promise<string> {
  const data = await googleApiJson<{
    items?: Array<{ snippet?: { title?: string }; statistics?: { subscriberCount?: string } }>;
  }>(
    'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
    [GOOGLE_SCOPES.youtubeRead]
  );
  const ch = data.items?.[0];
  if (!ch) return 'Connected, but no YouTube channel was found on this account.';
  const title = ch.snippet?.title || 'YouTube Channel';
  const subs = ch.statistics?.subscriberCount;
  return subs ? `Channel: ${title} (${subs} subscribers)` : `Channel: ${title}`;
}

export async function testGmailConnection(): Promise<string> {
  const list = await googleApiJson<{ messages?: Array<{ id: string }> }>(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=3',
    [GOOGLE_SCOPES.gmailRead]
  );
  const ids = (list.messages || []).slice(0, 3).map((m) => m.id);
  if (ids.length === 0) return 'Connected — your inbox has no recent messages.';

  const subjects = await Promise.all(
    ids.map(async (id) => {
      const msg = await googleApiJson<{
        payload?: { headers?: Array<{ name?: string; value?: string }> };
      }>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Subject`,
        [GOOGLE_SCOPES.gmailRead]
      );
      const subj =
        msg.payload?.headers?.find((h) => h.name?.toLowerCase() === 'subject')?.value ||
        '(No subject)';
      return subj;
    })
  );
  return `Latest 3 emails: ${subjects.map((s, i) => `${i + 1}) ${s}`).join('  |  ')}`;
}

export async function sendGmailDraftOrEmail(opts: {
  to: string;
  subject: string;
  body: string;
}): Promise<string> {
  const rawMime = [
    `To: ${opts.to}`,
    `Subject: ${opts.subject}`,
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    opts.body,
  ].join('\r\n');
  const encoded = btoa(unescape(encodeURIComponent(rawMime)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  await googleApiJson(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    [GOOGLE_SCOPES.gmailSend],
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw: encoded }),
    }
  );
  return `Sent email "${opts.subject}" to ${opts.to}.`;
}

export async function testCalendarConnection(): Promise<string> {
  const nowIso = new Date().toISOString();
  const data = await googleApiJson<{
    items?: Array<{ summary?: string; start?: { dateTime?: string; date?: string } }>;
  }>(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=3&singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(nowIso)}`,
    [GOOGLE_SCOPES.calendarEvents]
  );
  const events = data.items || [];
  if (events.length === 0) return 'Connected — no upcoming events on your primary calendar.';
  return `Upcoming: ${events.map((e) => e.summary || 'Untitled event').join('  |  ')}`;
}

export async function testDriveConnection(): Promise<string> {
  const data = await googleApiJson<{
    files?: Array<{ name?: string }>;
  }>(
    'https://www.googleapis.com/drive/v3/files?pageSize=3&fields=files(id,name,mimeType)',
    [GOOGLE_SCOPES.driveFile]
  );
  const files = data.files || [];
  if (files.length === 0) return 'Connected — no JARVIS-created Drive files yet.';
  return `Drive files: ${files.map((f) => f.name || 'Untitled').join(', ')}`;
}

export async function testContactsConnection(): Promise<string> {
  const data = await googleApiJson<{
    connections?: Array<{ names?: Array<{ displayName?: string }> }>;
    totalPeople?: number;
  }>(
    'https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses&pageSize=3',
    [GOOGLE_SCOPES.contactsRead]
  );
  const names = (data.connections || [])
    .map((c) => c.names?.[0]?.displayName)
    .filter(Boolean);
  if (names.length === 0) return 'Connected — 0 contacts returned.';
  return `Sample contacts (${data.totalPeople ?? names.length}): ${names.join(', ')}`;
}
