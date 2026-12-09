import React, { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Contact,
  Copy,
  ExternalLink,
  FolderOpen,
  History,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Mic,
  Music,
  PlaySquare,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Video,
  X,
} from 'lucide-react';
import {
  disconnectScopes,
  GOOGLE_SCOPES,
  hasActiveToken,
  hasScope,
  requestIncrementalScopes,
  resolveGoogleClientId,
  revokeAllGoogleAccess,
  SCOPE_DESCRIPTIONS,
  sendGmailDraftOrEmail,
  SERVICE_SCOPE_MAP,
  setCustomGoogleClientId,
  signInWithGoogle,
  subscribeGoogleAuth,
  testCalendarConnection,
  testContactsConnection,
  testDriveConnection,
  testGmailConnection,
  testYouTubeConnection,
} from '../modules/connections/googleConnections';
import {
  formatActivityTimestamp,
  loadEncryptedActivityLog,
  saveEncryptedActivityLog,
} from '../modules/connections/activityVault';
import { QUICK_EASE, prefersReducedMotion } from '../modules/theme/blueTheme';
import {
  ActivityLogEntry,
  ConnectionStatus,
  GoogleServiceId,
  PendingConfirmAction,
} from '../types/jarvis';

interface ConnectionsScreenProps {
  onClose: () => void;
}

type DevicePermId = 'microphone' | 'camera' | 'location' | 'notifications' | 'contacts';
type DevicePermState = 'granted' | 'denied' | 'prompt' | 'unsupported';

interface OtherAppItem {
  id: string;
  name: string;
  description: string;
  href: string;
  accentClass: string;
  icon: React.ReactNode;
}

const OTHER_APPS: OtherAppItem[] = [
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    description: 'JARVIS prepares your chat link; tap to send inside WhatsApp.',
    href: 'https://wa.me/',
    accentClass: 'text-emerald-300 border-emerald-400/30',
    icon: <MessageCircle className="h-5 w-5 text-emerald-300" />,
  },
  {
    id: 'telegram',
    name: 'Telegram',
    description: 'JARVIS prepares the message link; tap to open Telegram.',
    href: 'https://t.me/',
    accentClass: 'text-sky-300 border-sky-400/30',
    icon: <Send className="h-5 w-5 text-sky-300" />,
  },
  {
    id: 'instagram',
    name: 'Instagram',
    description: 'Opens Instagram directly so you stay in control of posts.',
    href: 'https://www.instagram.com/',
    accentClass: 'text-pink-300 border-pink-400/30',
    icon: <Camera className="h-5 w-5 text-pink-300" />,
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    description: 'Opens TikTok directly; JARVIS never posts without you.',
    href: 'https://www.tiktok.com/',
    accentClass: 'text-cyan-300 border-cyan-400/30',
    icon: <Video className="h-5 w-5 text-cyan-300" />,
  },
  {
    id: 'spotify',
    name: 'Spotify',
    description: 'Opens Spotify to search or play your music.',
    href: 'https://open.spotify.com/',
    accentClass: 'text-emerald-300 border-emerald-400/30',
    icon: <Music className="h-5 w-5 text-emerald-300" />,
  },
  {
    id: 'maps',
    name: 'Maps',
    description: 'Opens Google Maps for directions and nearby places.',
    href: 'https://maps.google.com/',
    accentClass: 'text-[#4FC3FF] border-[#4FC3FF]/30',
    icon: <Compass className="h-5 w-5 text-[#4FC3FF]" />,
  },
];

function statusDotAndLabel(status: ConnectionStatus): {
  label: string;
  dotClass: string;
  textClass: string;
} {
  if (status === 'connected') {
    return {
      label: 'Connected',
      dotClass: 'bg-emerald-400 shadow-[0_0_8px_#34D399]',
      textClass: 'text-emerald-300',
    };
  }
  if (status === 'needs_attention') {
    return {
      label: 'Needs attention',
      dotClass: 'bg-amber-400 shadow-[0_0_8px_#FBBF24]',
      textClass: 'text-amber-300',
    };
  }
  return {
    label: 'Not connected',
    dotClass: 'bg-slate-400',
    textClass: 'text-[#EAF4FF]/60',
  };
}

export const ConnectionsScreen: React.FC<ConnectionsScreenProps> = ({ onClose }) => {
  const reduced = prefersReducedMotion();

  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [grantedScopes, setGrantedScopes] = useState<string[]>([]);
  const [clientId, setClientId] = useState<string>('');
  const [customClientInput, setCustomClientInput] = useState<string>('');
  const [showSetupGuide, setShowSetupGuide] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [isSigningIn, setIsSigningIn] = useState(false);
  const [busyService, setBusyService] = useState<string | null>(null);
  const [authBannerError, setAuthBannerError] = useState<string | null>(null);
  const [needsReconnect, setNeedsReconnect] = useState<Record<GoogleServiceId, boolean>>({
    youtube: false,
    gmail: false,
    calendar: false,
    drive: false,
    contacts: false,
  });
  const [testResults, setTestResults] = useState<Record<GoogleServiceId, string>>({
    youtube: '',
    gmail: '',
    calendar: '',
    drive: '',
    contacts: '',
  });

  // Safe Gmail draft/send preview (always confirms before sending)
  const [showGmailComposer, setShowGmailComposer] = useState(false);
  const [emailTo, setEmailTo] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');

  // Device permissions state
  const [devicePerms, setDevicePerms] = useState<Record<DevicePermId, DevicePermState>>({
    microphone: 'prompt',
    camera: 'prompt',
    location: 'prompt',
    notifications: 'prompt',
    contacts: 'unsupported',
  });
  const [deviceFeedback, setDeviceFeedback] = useState<string | null>(null);

  // Encrypted Activity Log & Safety Confirmation Modal
  const [activityLog, setActivityLog] = useState<ActivityLogEntry[]>([]);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction | null>(null);

  const recordLog = useCallback(
    (service: string, action: string, detail: string, status: 'ok' | 'cancelled' | 'error' = 'ok') => {
      const entry: ActivityLogEntry = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: formatActivityTimestamp(),
        service,
        action,
        detail,
        status,
      };
      setActivityLog((prev) => {
        const next = [entry, ...prev].slice(0, 120);
        void saveEncryptedActivityLog(next);
        return next;
      });
    },
    []
  );

  const refreshDevicePermissions = useCallback(async () => {
    const queryPerm = async (name: PermissionName): Promise<DevicePermState> => {
      try {
        if (!navigator.permissions?.query) return 'prompt';
        const status = await navigator.permissions.query({ name });
        return status.state as DevicePermState;
      } catch {
        return 'prompt';
      }
    };

    const [mic, cam, loc] = await Promise.all([
      queryPerm('microphone' as PermissionName),
      queryPerm('camera' as PermissionName),
      queryPerm('geolocation'),
    ]);

    let notif: DevicePermState = 'unsupported';
    if (typeof Notification !== 'undefined') {
      notif =
        Notification.permission === 'granted'
          ? 'granted'
          : Notification.permission === 'denied'
          ? 'denied'
          : 'prompt';
    }

    const navContacts = navigator as unknown as { contacts?: { select?: unknown } };
    const contactsSupport: DevicePermState =
      navContacts.contacts && typeof navContacts.contacts.select === 'function'
        ? 'granted'
        : 'unsupported';

    setDevicePerms({
      microphone: mic,
      camera: cam,
      location: loc,
      notifications: notif,
      contacts: contactsSupport,
    });
  }, []);

  useEffect(() => {
    const unsub = subscribeGoogleAuth((user, scopes) => {
      setGoogleUser(user);
      setGrantedScopes(scopes);
    });
    void resolveGoogleClientId().then((id) => {
      setClientId(id);
      if (!id) setShowSetupGuide(true);
    });
    void loadEncryptedActivityLog().then(setActivityLog);
    void refreshDevicePermissions();
    return unsub;
  }, [refreshDevicePermissions]);

  const getServiceStatus = (serviceId: GoogleServiceId): ConnectionStatus => {
    if (needsReconnect[serviceId]) return 'needs_attention';
    const required = SERVICE_SCOPE_MAP[serviceId];
    const hasAll = required.every((s) => grantedScopes.includes(s));
    if (!hasAll) return 'not_connected';
    if (!hasActiveToken()) return 'needs_attention';
    return 'connected';
  };

  const handleGoogleSignIn = async () => {
    setAuthBannerError(null);
    setIsSigningIn(true);
    try {
      const user = await signInWithGoogle();
      setGoogleUser(user);
      recordLog('Google Account', 'Signed in', user.email || user.displayName || 'Google user');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      setAuthBannerError(msg);
      recordLog('Google Account', 'Sign in failed', msg, 'error');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleConnectScopes = async (
    serviceId: GoogleServiceId,
    scopes: string[],
    label: string
  ) => {
    setAuthBannerError(null);
    setBusyService(serviceId);
    try {
      const updated = await requestIncrementalScopes(scopes);
      setGrantedScopes(updated);
      setNeedsReconnect((prev) => ({ ...prev, [serviceId]: false }));
      recordLog(label, 'Connected permission', `${scopes.length} scope(s) granted`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not authorize access.';
      setAuthBannerError(msg);
      recordLog(label, 'Connect failed', msg, 'error');
    } finally {
      setBusyService(null);
    }
  };

  const handleDisconnectService = (serviceId: GoogleServiceId, scopes: string[], label: string) => {
    const updated = disconnectScopes(scopes);
    setGrantedScopes(updated);
    setNeedsReconnect((prev) => ({ ...prev, [serviceId]: false }));
    setTestResults((prev) => ({ ...prev, [serviceId]: '' }));
    recordLog(label, 'Disconnected', 'Access turned off by user');
  };

  const handleTestService = async (serviceId: GoogleServiceId, label: string) => {
    setAuthBannerError(null);
    setBusyService(`test_${serviceId}`);
    try {
      let summary = '';
      if (serviceId === 'youtube') summary = await testYouTubeConnection();
      else if (serviceId === 'gmail') summary = await testGmailConnection();
      else if (serviceId === 'calendar') summary = await testCalendarConnection();
      else if (serviceId === 'drive') summary = await testDriveConnection();
      else if (serviceId === 'contacts') summary = await testContactsConnection();

      setNeedsReconnect((prev) => ({ ...prev, [serviceId]: false }));
      setTestResults((prev) => ({ ...prev, [serviceId]: summary }));
      recordLog(label, 'Tested connection', summary);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Test failed.';
      if (msg === 'TOKEN_EXPIRED') {
        setNeedsReconnect((prev) => ({ ...prev, [serviceId]: true }));
        const expiredMsg = `Your ${label} session expired. Tap Reconnect to sign in again.`;
        setTestResults((prev) => ({ ...prev, [serviceId]: expiredMsg }));
        recordLog(label, 'Session expired', expiredMsg, 'error');
      } else {
        setTestResults((prev) => ({ ...prev, [serviceId]: msg }));
        recordLog(label, 'Test failed', msg, 'error');
      }
    } finally {
      setBusyService(null);
    }
  };

  const handleRequestSendEmail = () => {
    const to = emailTo.trim();
    const subj = emailSubject.trim() || '(No subject)';
    const body = emailBody.trim();
    if (!to || !body) {
      setAuthBannerError('Enter a recipient email and message before sending.');
      return;
    }

    setPendingConfirm({
      title: `Send email to ${to}?`,
      description: `Subject: "${subj}" — JARVIS will send this email from your Gmail account.`,
      confirmLabel: 'Send Email',
      onConfirm: async () => {
        setBusyService('gmail_send');
        try {
          const resText = await sendGmailDraftOrEmail({ to, subject: subj, body });
          setTestResults((prev) => ({ ...prev, gmail: resText }));
          setEmailTo('');
          setEmailSubject('');
          setEmailBody('');
          setShowGmailComposer(false);
          recordLog('Gmail', 'Sent email', `To ${to}: "${subj}"`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Failed to send email.';
          if (msg === 'TOKEN_EXPIRED') {
            setNeedsReconnect((prev) => ({ ...prev, gmail: true }));
            setAuthBannerError('Gmail session expired. Tap Reconnect on Gmail first.');
          } else {
            setAuthBannerError(msg);
          }
          recordLog('Gmail', 'Send email failed', msg, 'error');
        } finally {
          setBusyService(null);
        }
      },
    });
  };

  const handleRevokeAll = () => {
    setPendingConfirm({
      title: 'Revoke all Google access?',
      description:
        'JARVIS will disconnect YouTube, Gmail, Calendar, Drive, and Contacts and sign you out of Google.',
      confirmLabel: 'Revoke All Access',
      destructive: true,
      onConfirm: async () => {
        await revokeAllGoogleAccess();
        setGrantedScopes([]);
        setTestResults({ youtube: '', gmail: '', calendar: '', drive: '', contacts: '' });
        setNeedsReconnect({
          youtube: false,
          gmail: false,
          calendar: false,
          drive: false,
          contacts: false,
        });
        recordLog('Google Account', 'Revoked all access', 'All scopes cleared and signed out');
      },
    });
  };

  const handleRequestDevicePermission = async (id: DevicePermId) => {
    setDeviceFeedback(null);
    try {
      if (id === 'microphone') {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        recordLog('Device', 'Microphone allowed', 'Voice calls and dictation ready');
      } else if (id === 'camera') {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        stream.getTracks().forEach((t) => t.stop());
        recordLog('Device', 'Camera allowed', 'Visual assistance ready');
      } else if (id === 'location') {
        await new Promise<void>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(
            () => resolve(),
            (err) => reject(new Error(err.message)),
            { timeout: 8000 }
          );
        });
        recordLog('Device', 'Location allowed', 'Location permission granted');
      } else if (id === 'notifications') {
        if (typeof Notification === 'undefined') {
          throw new Error('Browser notifications are not supported here.');
        }
        const res = await Notification.requestPermission();
        recordLog('Device', 'Notifications permission', `Result: ${res}`);
      } else if (id === 'contacts') {
        const navContacts = navigator as unknown as {
          contacts?: { select: (props: string[], opts: { multiple: boolean }) => Promise<unknown[]> };
        };
        if (!navContacts.contacts?.select) {
          throw new Error('Device Contact Picker is only supported on mobile Chrome.');
        }
        await navContacts.contacts.select(['name', 'tel'], { multiple: false });
        recordLog('Device', 'Contact Picker opened', 'User accessed device contacts');
      }
      await refreshDevicePermissions();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Permission was blocked or unavailable.';
      setDeviceFeedback(msg);
      recordLog('Device', `${id} permission`, msg, 'error');
      await refreshDevicePermissions();
    }
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const originUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const redirectUrl = `${originUrl}/`;

  const googleCards: Array<{
    id: GoogleServiceId;
    name: string;
    description: string;
    icon: React.ReactNode;
    readScopes: string[];
    extraToggle?: {
      label: string;
      hint: string;
      scopes: string[];
    };
  }> = [
    {
      id: 'youtube',
      name: 'YouTube',
      description: 'View your YouTube channel, search videos, and manage playlists if enabled.',
      icon: <PlaySquare className="h-5 w-5 text-rose-300" />,
      readScopes: [GOOGLE_SCOPES.youtubeRead],
      extraToggle: {
        label: 'Allow playlist management',
        hint: 'Adds youtube edit access only when turned on',
        scopes: [GOOGLE_SCOPES.youtubeManage],
      },
    },
    {
      id: 'gmail',
      name: 'Gmail',
      description: 'Read and summarize your emails; will always ask before sending.',
      icon: <Mail className="h-5 w-5 text-[#4FC3FF]" />,
      readScopes: [GOOGLE_SCOPES.gmailRead],
      extraToggle: {
        label: 'Allow drafting & sending',
        hint: 'Adds gmail.compose and gmail.send only when turned on',
        scopes: [GOOGLE_SCOPES.gmailCompose, GOOGLE_SCOPES.gmailSend],
      },
    },
    {
      id: 'calendar',
      name: 'Google Calendar',
      description: 'View upcoming events and create new calendar events with your approval.',
      icon: <Calendar className="h-5 w-5 text-emerald-300" />,
      readScopes: [GOOGLE_SCOPES.calendarEvents],
    },
    {
      id: 'drive',
      name: 'Google Drive',
      description: 'View and save Drive files opened or created with JARVIS.',
      icon: <FolderOpen className="h-5 w-5 text-amber-300" />,
      readScopes: [GOOGLE_SCOPES.driveFile],
    },
    {
      id: 'contacts',
      name: 'Google Contacts',
      description: 'Read contact names and email addresses when you ask.',
      icon: <Contact className="h-5 w-5 text-indigo-300" />,
      readScopes: [GOOGLE_SCOPES.contactsRead],
    },
  ];

  const deviceCards: Array<{
    id: DevicePermId;
    name: string;
    description: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'microphone',
      name: 'Microphone',
      description: 'Needed for live voice calls and voice-to-text dictation.',
      icon: <Mic className="h-5 w-5 text-[#4FC3FF]" />,
    },
    {
      id: 'camera',
      name: 'Camera',
      description: 'Lets you snap photos to share with JARVIS in Messages.',
      icon: <Camera className="h-5 w-5 text-[#4FC3FF]" />,
    },
    {
      id: 'location',
      name: 'Location',
      description: 'Helps JARVIS look up local places, weather, or directions.',
      icon: <MapPin className="h-5 w-5 text-[#4FC3FF]" />,
    },
    {
      id: 'notifications',
      name: 'Notifications',
      description: 'Lets JARVIS alert you when a reminder or message finishes.',
      icon: <Bell className="h-5 w-5 text-[#4FC3FF]" />,
    },
    {
      id: 'contacts',
      name: 'Device Contacts',
      description: 'Lets you pick a phone contact on mobile Chrome when needed.',
      icon: <Contact className="h-5 w-5 text-[#4FC3FF]" />,
    },
  ];

  return (
    <div className="fixed inset-0 z-40 jarvis-bg flex flex-col text-[#EAF4FF]">
      {/* Header */}
      <header className="shrink-0 border-b border-[#4FC3FF]/20 bg-[#050B1A]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to JARVIS"
              className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#4FC3FF]/25 bg-[#0B1736]/80 text-[#EAF4FF] hover:border-[#4FC3FF] cursor-pointer"
            >
              <ArrowLeft className="h-5 w-5 text-[#4FC3FF]" />
            </button>
            <div>
              <h1 className="font-display text-lg font-bold tracking-[0.14em] text-[#EAF4FF]">
                CONNECTIONS
              </h1>
              <p className="text-[11px] text-[#EAF4FF]/65">
                Connect accounts & device permissions with one tap
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#4FC3FF]/25 bg-[#0B1736]/75 px-3 py-1 text-[11px] text-[#4FC3FF]">
            <Lock className="h-3.5 w-3.5" />
            Token-safe
          </span>
        </div>
      </header>

      {/* Scrollable Body */}
      <motion.div
        initial={reduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16, ease: QUICK_EASE }}
        className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-5"
      >
        <div className="mx-auto max-w-2xl space-y-5 pb-10">
          {authBannerError && (
            <div className="rounded-2xl border border-rose-400/45 bg-rose-950/60 px-4 py-3 text-xs text-rose-100 flex items-start justify-between gap-2">
              <span>{authBannerError}</span>
              <button
                type="button"
                onClick={() => setAuthBannerError(null)}
                aria-label="Dismiss error"
                className="shrink-0 text-rose-200 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* 1. Google Account Sign-In */}
          <section className="glass-panel rounded-3xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-bold tracking-wider text-[#4FC3FF]">
                  GOOGLE ACCOUNT
                </h2>
                <p className="text-xs text-[#EAF4FF]/70 mt-0.5">
                  Sign in once, then turn on only the Google apps you want JARVIS to access.
                </p>
              </div>

              {googleUser ? (
                <div className="flex items-center gap-3 rounded-2xl border border-emerald-400/35 bg-emerald-950/25 px-3.5 py-2">
                  <UserCheck className="h-4 w-4 text-emerald-300 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">
                      {googleUser.displayName || 'Google User'}
                    </p>
                    <p className="text-[11px] text-[#EAF4FF]/65 truncate">{googleUser.email}</p>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isSigningIn}
                  onClick={() => void handleGoogleSignIn()}
                  className="inline-flex items-center gap-3 rounded-full border border-[#747775] bg-white px-4 py-2.5 text-sm font-medium text-[#1F1F1F] shadow-sm hover:bg-slate-100 active:scale-[0.98] transition-all disabled:opacity-55 min-h-[44px] cursor-pointer"
                >
                  <svg className="h-5 w-5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                  <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
                </button>
              )}
            </div>
          </section>

          {/* 2. Setup Guide Checklist (Auto-open if Client ID missing) */}
          <section className="glass-panel rounded-3xl p-4 sm:p-5">
            <button
              type="button"
              onClick={() => setShowSetupGuide((v) => !v)}
              className="flex w-full items-center justify-between text-left cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-5 w-5 text-[#4FC3FF]" />
                <div>
                  <h2 className="text-sm font-semibold text-[#EAF4FF]">
                    Google Cloud OAuth Setup Guide
                  </h2>
                  <p className="text-[11px] text-[#EAF4FF]/65">
                    {clientId
                      ? 'Client ID configured. Tap to view origin & redirect URIs.'
                      : 'Google Client ID missing — open checklist to configure.'}
                  </p>
                </div>
              </div>
              {showSetupGuide ? (
                <ChevronUp className="h-5 w-5 text-[#4FC3FF]" />
              ) : (
                <ChevronDown className="h-5 w-5 text-[#4FC3FF]" />
              )}
            </button>

            {showSetupGuide && (
              <div className="mt-4 space-y-3 border-t border-[#4FC3FF]/15 pt-3 text-xs text-[#EAF4FF]/80">
                <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                  <li>Create or open a project in Google Cloud Console.</li>
                  <li>Enable YouTube Data API v3, Gmail API, Calendar API, Drive API, and People API.</li>
                  <li>Create an OAuth 2.0 Client ID (Web application) — no client secret is used on the frontend.</li>
                  <li>Add the Authorized JavaScript Origin and Redirect URI below:</li>
                </ol>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#4FC3FF]/20 bg-[#050B1A]/80 px-3 py-2">
                    <span className="truncate font-mono text-[11px] text-[#4FC3FF]">
                      Origin: {originUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyText('origin', originUrl)}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#2F80FF]/25 px-2.5 py-1 text-[11px] text-white cursor-pointer shrink-0"
                    >
                      {copiedKey === 'origin' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedKey === 'origin' ? 'Copied' : 'Copy'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#4FC3FF]/20 bg-[#050B1A]/80 px-3 py-2">
                    <span className="truncate font-mono text-[11px] text-[#4FC3FF]">
                      Redirect: {redirectUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyText('redirect', redirectUrl)}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#2F80FF]/25 px-2.5 py-1 text-[11px] text-white cursor-pointer shrink-0"
                    >
                      {copiedKey === 'redirect' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedKey === 'redirect' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-[#EAF4FF]/70 mb-1">
                    Set GOOGLE_CLIENT_ID in environment secrets, or override here for testing:
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={customClientInput}
                      onChange={(e) => setCustomClientInput(e.target.value)}
                      placeholder={clientId || 'Paste OAuth Web Client ID (...apps.googleusercontent.com)'}
                      className="flex-1 rounded-2xl border border-[#4FC3FF]/25 bg-[#050B1A]/80 px-3 py-2 text-xs text-[#EAF4FF] placeholder:text-[#EAF4FF]/40 focus:border-[#4FC3FF] focus:outline-none min-h-[42px]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setCustomGoogleClientId(customClientInput);
                        setClientId(customClientInput.trim() || clientId);
                        recordLog('Google Setup', 'Updated Client ID', 'Applied custom OAuth Client ID');
                      }}
                      className="rounded-2xl bg-[#2F80FF] px-4 py-2 text-xs font-semibold text-white min-h-[42px] cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* 3. Google Workspace & YouTube Cards */}
          <section className="space-y-3">
            <h2 className="font-display text-xs font-bold tracking-[0.16em] text-[#4FC3FF] px-1">
              GOOGLE SERVICES (INCREMENTAL PERMISSIONS)
            </h2>

            {googleCards.map((card) => {
              const status = getServiceStatus(card.id);
              const badge = statusDotAndLabel(status);
              const isConnectedOrNeeds = status !== 'not_connected';
              const allCardScopes = card.extraToggle
                ? [...card.readScopes, ...card.extraToggle.scopes]
                : card.readScopes;
              const extraGranted = card.extraToggle
                ? card.extraToggle.scopes.every((s) => hasScope(s))
                : false;

              return (
                <div key={card.id} className="glass-panel rounded-3xl p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#4FC3FF]/25 bg-[#050B1A]/80">
                        {card.icon}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-bold text-white">{card.name}</h3>
                          <span className="inline-flex items-center gap-1.5 text-[11px]">
                            <span className={`h-2 w-2 rounded-full ${badge.dotClass}`} />
                            <span className={badge.textClass}>{badge.label}</span>
                          </span>
                        </div>
                        <p className="text-xs text-[#EAF4FF]/75 mt-0.5 leading-relaxed">
                          {card.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!isConnectedOrNeeds || status === 'needs_attention' ? (
                        <button
                          type="button"
                          disabled={busyService === card.id}
                          onClick={() =>
                            void handleConnectScopes(card.id, card.readScopes, card.name)
                          }
                          className="rounded-2xl bg-[#2F80FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4FC3FF] hover:text-[#050B1A] transition-colors min-h-[42px] disabled:opacity-50 cursor-pointer"
                        >
                          {busyService === card.id
                            ? 'Connecting...'
                            : status === 'needs_attention'
                            ? 'Reconnect'
                            : 'Connect'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            handleDisconnectService(card.id, allCardScopes, card.name)
                          }
                          className="rounded-2xl border border-rose-400/35 bg-rose-950/30 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-950/60 min-h-[42px] cursor-pointer"
                        >
                          Disconnect
                        </button>
                      )}

                      {isConnectedOrNeeds && (
                        <button
                          type="button"
                          disabled={busyService === `test_${card.id}`}
                          onClick={() => void handleTestService(card.id, card.name)}
                          className="inline-flex items-center gap-1.5 rounded-2xl border border-[#4FC3FF]/30 bg-[#0B1736]/80 px-3.5 py-2 text-xs font-medium text-[#EAF4FF] hover:border-[#4FC3FF] min-h-[42px] disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 text-[#4FC3FF] ${
                              busyService === `test_${card.id}` ? 'animate-spin' : ''
                            }`}
                          />
                          Test connection
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Incremental Extra Scope Toggle (YouTube playlists / Gmail sending) */}
                  {card.extraToggle && (
                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#4FC3FF]/15 bg-[#050B1A]/65 px-3.5 py-2.5">
                      <div>
                        <p className="text-xs font-medium text-[#EAF4FF]">
                          {card.extraToggle.label}
                        </p>
                        <p className="text-[11px] text-[#EAF4FF]/60">{card.extraToggle.hint}</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={extraGranted}
                        disabled={busyService === card.id}
                        onClick={() => {
                          if (extraGranted) {
                            handleDisconnectService(
                              card.id,
                              card.extraToggle!.scopes,
                              `${card.name} (${card.extraToggle!.label})`
                            );
                          } else {
                            void handleConnectScopes(
                              card.id,
                              [...card.readScopes, ...card.extraToggle!.scopes],
                              `${card.name} (${card.extraToggle!.label})`
                            );
                          }
                        }}
                        className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors min-h-[36px] cursor-pointer ${
                          extraGranted
                            ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                            : 'bg-[#0D1B3A] text-[#EAF4FF]/75 border border-[#4FC3FF]/25 hover:border-[#4FC3FF]'
                        }`}
                      >
                        {extraGranted ? 'Enabled' : 'Turn on'}
                      </button>
                    </div>
                  )}

                  {/* Safe Gmail Compose/Send Action with Mandatory Confirmation */}
                  {card.id === 'gmail' && extraGranted && status === 'connected' && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => setShowGmailComposer((v) => !v)}
                        className="text-xs font-medium text-[#4FC3FF] hover:underline cursor-pointer"
                      >
                        {showGmailComposer ? 'Hide quick email composer' : 'Send an email (asks before sending)'}
                      </button>

                      {showGmailComposer && (
                        <div className="rounded-2xl border border-[#4FC3FF]/25 bg-[#050B1A]/75 p-3 space-y-2">
                          <input
                            type="email"
                            value={emailTo}
                            onChange={(e) => setEmailTo(e.target.value)}
                            placeholder="Recipient email"
                            className="w-full rounded-xl border border-[#4FC3FF]/20 bg-[#0B1736]/80 px-3 py-2 text-xs text-white focus:border-[#4FC3FF] focus:outline-none min-h-[40px]"
                          />
                          <input
                            type="text"
                            value={emailSubject}
                            onChange={(e) => setEmailSubject(e.target.value)}
                            placeholder="Subject"
                            className="w-full rounded-xl border border-[#4FC3FF]/20 bg-[#0B1736]/80 px-3 py-2 text-xs text-white focus:border-[#4FC3FF] focus:outline-none min-h-[40px]"
                          />
                          <textarea
                            rows={2}
                            value={emailBody}
                            onChange={(e) => setEmailBody(e.target.value)}
                            placeholder="Write message..."
                            className="w-full rounded-xl border border-[#4FC3FF]/20 bg-[#0B1736]/80 px-3 py-2 text-xs text-white focus:border-[#4FC3FF] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={busyService === 'gmail_send'}
                            onClick={handleRequestSendEmail}
                            className="rounded-xl bg-[#2F80FF] px-4 py-2 text-xs font-semibold text-white min-h-[40px] cursor-pointer"
                          >
                            Review & Send Email
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Harmless Test Result Box */}
                  {testResults[card.id] && (
                    <div className="rounded-2xl border border-[#4FC3FF]/20 bg-[#050B1A]/75 px-3.5 py-2.5 text-xs text-[#EAF4FF]/90">
                      {testResults[card.id]}
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          {/* 4. Permissions in Use Panel */}
          <section className="glass-panel rounded-3xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-[#4FC3FF]" />
                <h2 className="font-display text-sm font-bold tracking-wider text-[#EAF4FF]">
                  PERMISSIONS IN USE ({grantedScopes.length})
                </h2>
              </div>
              {grantedScopes.length > 0 && (
                <button
                  type="button"
                  onClick={handleRevokeAll}
                  className="rounded-2xl border border-rose-400/40 bg-rose-950/35 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-950/60 min-h-[40px] cursor-pointer"
                >
                  Revoke all access
                </button>
              )}
            </div>

            {grantedScopes.length === 0 ? (
              <p className="text-xs text-[#EAF4FF]/60">
                No Google permissions are active right now. Turn on any card above to grant only that permission.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {grantedScopes.map((scope) => {
                  const info = SCOPE_DESCRIPTIONS[scope];
                  return (
                    <li
                      key={scope}
                      className="rounded-2xl border border-[#4FC3FF]/15 bg-[#050B1A]/65 px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-[#4FC3FF] mr-1.5">
                        {info?.service || 'Google'}:
                      </span>
                      <span className="text-[#EAF4FF]/85">
                        {info?.plainEnglish || scope}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* 5. Other Apps (Opens the App via Deep Links) */}
          <section className="space-y-3">
            <div className="px-1">
              <h2 className="font-display text-xs font-bold tracking-[0.16em] text-[#4FC3FF]">
                OTHER APPS (OPENS THE APP)
              </h2>
              <p className="text-xs text-[#EAF4FF]/65 mt-0.5">
                These apps do not allow third-party login here. JARVIS prepares the action and you tap to finish it inside the app.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {OTHER_APPS.map((app) => (
                <div
                  key={app.id}
                  className="glass-panel rounded-3xl p-4 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border bg-[#050B1A]/80 ${app.accentClass}`}
                    >
                      {app.icon}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-white">{app.name}</h3>
                        <span className="text-[10px] rounded-full border border-[#4FC3FF]/25 px-2 py-0.5 text-[#4FC3FF]">
                          Opens the app
                        </span>
                      </div>
                      <p className="text-xs text-[#EAF4FF]/70 mt-0.5 leading-snug">
                        {app.description}
                      </p>
                    </div>
                  </div>

                  <a
                    href={app.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => recordLog(app.name, 'Opened app link', 'Prepared external app launch')}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl border border-[#4FC3FF]/30 bg-[#0B1736]/80 px-4 py-2 text-xs font-semibold text-[#EAF4FF] hover:border-[#4FC3FF] hover:text-white min-h-[42px]"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-[#4FC3FF]" />
                    Open {app.name}
                  </a>
                </div>
              ))}
            </div>
          </section>

          {/* 6. Device Permissions */}
          <section className="space-y-3">
            <h2 className="font-display text-xs font-bold tracking-[0.16em] text-[#4FC3FF] px-1">
              DEVICE PERMISSIONS
            </h2>

            {deviceFeedback && (
              <div className="rounded-2xl border border-amber-400/40 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-100">
                {deviceFeedback}
              </div>
            )}

            <div className="space-y-2.5">
              {deviceCards.map((perm) => {
                const state = devicePerms[perm.id];
                const isAllowed = state === 'granted';
                const isBlocked = state === 'denied';
                const isUnsupported = state === 'unsupported';

                return (
                  <div
                    key={perm.id}
                    className="glass-panel rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[#4FC3FF]/25 bg-[#050B1A]/80">
                        {perm.icon}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-bold text-white">{perm.name}</h3>
                          <span
                            className={`text-[11px] font-medium ${
                              isAllowed
                                ? 'text-emerald-300'
                                : isBlocked
                                ? 'text-rose-300'
                                : 'text-[#EAF4FF]/60'
                            }`}
                          >
                            {isAllowed
                              ? 'Allowed'
                              : isBlocked
                              ? 'Blocked'
                              : isUnsupported
                              ? 'Mobile Chrome only'
                              : 'Not asked'}
                          </span>
                        </div>
                        <p className="text-xs text-[#EAF4FF]/70 mt-0.5">{perm.description}</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isUnsupported}
                      onClick={() => void handleRequestDevicePermission(perm.id)}
                      className={`rounded-2xl px-4 py-2 text-xs font-semibold min-h-[42px] disabled:opacity-40 cursor-pointer ${
                        isAllowed
                          ? 'border border-emerald-400/35 bg-emerald-950/30 text-emerald-200'
                          : 'bg-[#2F80FF] text-white hover:bg-[#4FC3FF] hover:text-[#050B1A]'
                      }`}
                    >
                      {isAllowed ? (
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Allowed
                        </span>
                      ) : isBlocked ? (
                        'Retry'
                      ) : (
                        'Allow'
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 7. Encrypted Activity Log */}
          <section className="glass-panel rounded-3xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <History className="h-5 w-5 text-[#4FC3FF]" />
                <div>
                  <h2 className="font-display text-sm font-bold tracking-wider text-[#EAF4FF]">
                    ACTIVITY LOG
                  </h2>
                  <p className="text-[11px] text-[#EAF4FF]/60">
                    Encrypted on your device; tokens are never logged or shown.
                  </p>
                </div>
              </div>

              {activityLog.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setPendingConfirm({
                      title: 'Clear activity log?',
                      description: 'Remove all saved connection and action timestamps on this device?',
                      confirmLabel: 'Clear Log',
                      destructive: true,
                      onConfirm: () => {
                        setActivityLog([]);
                        void saveEncryptedActivityLog([]);
                      },
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-2xl border border-rose-400/35 px-3 py-1.5 text-xs text-rose-200 hover:bg-rose-950/40 min-h-[38px] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </button>
              )}
            </div>

            {activityLog.length === 0 ? (
              <p className="text-xs text-[#EAF4FF]/55">
                No connection activity recorded yet.
              </p>
            ) : (
              <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                {activityLog.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-2xl border border-[#4FC3FF]/15 bg-[#050B1A]/70 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#4FC3FF]">
                        {entry.service} — {entry.action}
                      </span>
                      <span className="text-[10px] text-[#EAF4FF]/50 shrink-0">
                        {entry.timestamp}
                      </span>
                    </div>
                    <p className="text-[#EAF4FF]/80 mt-0.5 break-words">{entry.detail}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </motion.div>

      {/* Safety Confirmation Modal */}
      {pendingConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#020611]/85 backdrop-blur-sm p-4">
          <div className="glass-panel w-full max-w-sm rounded-3xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-300 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-white">{pendingConfirm.title}</h3>
                <p className="text-xs text-[#EAF4FF]/75 mt-1 leading-relaxed">
                  {pendingConfirm.description}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="rounded-2xl border border-[#4FC3FF]/25 px-4 py-2 text-xs text-[#EAF4FF] min-h-[42px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = pendingConfirm.onConfirm;
                  setPendingConfirm(null);
                  void action();
                }}
                className={`rounded-2xl px-4 py-2 text-xs font-semibold text-white min-h-[42px] cursor-pointer ${
                  pendingConfirm.destructive ? 'bg-rose-600 hover:bg-rose-500' : 'bg-[#2F80FF]'
                }`}
              >
                {pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
