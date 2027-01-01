/**
 * PrivateMessagesPage
 *
 * 2-pane inbox for Farmer ↔ Extension Agent conversations.
 * All state, API, and WebSocket logic is untouched.
 * This file contains ONLY UI changes.
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCheck,
  ChevronRight,
  FileText,
  Inbox,
  MapPin,
  MessageCircle,
  Paperclip,
  RefreshCw,
  Send,
  ShieldCheck,
  Stethoscope,
  User,
  X,
} from 'lucide-react';
import { AppShell } from '../components/layout/AppShell';
import { ErrorState, LoadingSkeleton } from '../components/common/FeedbackStates';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import {
  PrivateAttachment,
  PrivateConversationSummary,
  PrivateMessage,
  PrivateParticipant,
  privateMessagingService,
} from '../services/privateMessagingService';

// ─────────────────────────────────────────────────────────────
// EAT helpers
// ─────────────────────────────────────────────────────────────

const EAT_TZ = 'Africa/Addis_Ababa';
const EAT_LOCALE = 'en-ET';

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat(EAT_LOCALE, {
    timeZone: EAT_TZ,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

function formatDateDivider(iso: string): string {
  return new Intl.DateTimeFormat(EAT_LOCALE, {
    timeZone: EAT_TZ,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date(iso));
}

function eatDateKey(iso: string): string {
  return new Intl.DateTimeFormat(EAT_LOCALE, {
    timeZone: EAT_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso));
}

// ─────────────────────────────────────────────────────────────
// Anonymisation helpers
// ─────────────────────────────────────────────────────────────

function farmerCode(id: number | string): string {
  const n = Number(id);
  return `FMR-${String(isNaN(n) ? 0 : n).padStart(4, '0')}`;
}

function gottLabel(name: string): string {
  // Mask raw phone numbers (any 9-15 digit sequence)
  return name.replace(/\b\d{9,15}\b/g, '***');
}

// ─────────────────────────────────────────────────────────────
// Status tick component
// ─────────────────────────────────────────────────────────────

function StatusTick({ status }: { status: PrivateMessage['status'] }) {
  if (status === 'read')
    return <CheckCheck className="h-3 w-3 text-sky-300" aria-label="Read" />;
  if (status === 'delivered')
    return <CheckCheck className="h-3 w-3 opacity-60" aria-label="Delivered" />;
  return <CheckCheck className="h-3 w-3 opacity-30" aria-label="Sent" />;
}

// ─────────────────────────────────────────────────────────────
// Attachment renderer
// ─────────────────────────────────────────────────────────────

function MessageAttachmentView({ attachment }: { attachment: PrivateAttachment }) {
  const [url, setUrl] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    privateMessagingService
      .getAttachment(attachment.url)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => { if (active) setErr('Attachment could not be opened.'); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.url]);

  if (err)
    return (
      <p className="mt-2 flex items-center gap-1 text-xs text-red-300">
        <AlertTriangle className="h-3 w-3 shrink-0" /> {err}
      </p>
    );
  if (!url)
    return <p className="mt-2 text-xs opacity-60">Loading…</p>;
  if (attachment.kind === 'image')
    return (
      <a href={url} target="_blank" rel="noreferrer" className="mt-2 block">
        <img
          src={url}
          alt={attachment.name}
          className="max-h-56 max-w-full rounded-xl border border-white/20 object-contain"
        />
      </a>
    );
  if (attachment.kind === 'audio')
    return <audio className="mt-2 max-w-full" controls src={url} />;
  if (attachment.kind === 'video')
    return (
      <video className="mt-2 max-h-56 max-w-full rounded-xl" controls src={url} />
    );
  return (
    <a
      href={url}
      download={attachment.name}
      className="mt-2 inline-flex items-center gap-2 rounded-lg border border-white/20 px-3 py-2 text-xs underline"
    >
      <FileText className="h-3.5 w-3.5 shrink-0" />
      {attachment.name} · {(attachment.size / 1024 / 1024).toFixed(1)} MB
    </a>
  );
}

// ─────────────────────────────────────────────────────────────
// Pinned diagnosis context card
// ─────────────────────────────────────────────────────────────

function DiagnosisContextCard({
  caseRef,
  language,
}: {
  caseRef: string;
  language: string;
}) {
  return (
    <div className="mx-3 mt-3 flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-900/60 dark:bg-emerald-950/20">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-700">
        <Stethoscope className="h-4 w-4 text-white" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
          {language === 'am' ? 'የተያያዘ ጉዳይ' : 'Linked Case'}
        </p>
        <p className="truncate text-xs font-bold text-emerald-900 dark:text-emerald-100">
          {caseRef}
        </p>
      </div>
      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Filter pills  (Extension Agent only)
// ─────────────────────────────────────────────────────────────

type FilterPill = 'all' | 'unread' | 'case';

function FilterPills({
  active,
  onChange,
  language,
  counts,
}: {
  active: FilterPill;
  onChange: (f: FilterPill) => void;
  language: string;
  counts: { all: number; unread: number; case: number };
}) {
  const pills: { key: FilterPill; en: string; am: string }[] = [
    { key: 'all', en: 'All', am: 'ሁሉም' },
    { key: 'unread', en: 'Unread', am: 'ያልተነበቡ' },
    { key: 'case', en: 'Case-Linked', am: 'ጉዳይ-ተያያዥ' },
  ];
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto px-4 py-2 scrollbar-none">
      {pills.map((p) => (
        <button
          key={p.key}
          type="button"
          onClick={() => onChange(p.key)}
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
            active === p.key
              ? 'bg-emerald-800 text-white'
              : 'bg-stone-100 text-stone-600 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-stone-700'
          }`}
        >
          {language === 'am' ? p.am : p.en}
          {counts[p.key] > 0 && (
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                active === p.key
                  ? 'bg-white/20 text-white'
                  : 'bg-stone-200 text-stone-700 dark:bg-stone-700 dark:text-stone-200'
              }`}
            >
              {counts[p.key]}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Quick-reply chips
// ─────────────────────────────────────────────────────────────

const AGENT_CHIPS = [
  { en: 'I will visit tomorrow', am: 'ነገ እጎበኛለሁ' },
  { en: 'Please send a photo', am: 'ፎቶ ይላኩ' },
  { en: 'Treatment applied?', am: 'ህክምና ተተግብሯል?' },
  { en: 'Field confirmed', am: 'ሜዳ ተረጋግጧል' },
];

const FARMER_CHIPS = [
  { en: 'Thank you', am: 'አመሰግናለሁ' },
  { en: 'I will try', am: 'እሞክራለሁ' },
  { en: 'It is getting worse', am: 'እየባሰ ነው' },
  { en: 'Photo sent', am: 'ፎቶ ተልኳል' },
];

function QuickReplies({
  role,
  language,
  onSelect,
}: {
  role: 'farmer' | 'extension_agent';
  language: string;
  onSelect: (text: string) => void;
}) {
  const chips = role === 'extension_agent' ? AGENT_CHIPS : FARMER_CHIPS;
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto px-3 py-1.5 scrollbar-none">
      {chips.map((c) => (
        <button
          key={c.en}
          type="button"
          onClick={() => onSelect(language === 'am' ? c.am : c.en)}
          className="shrink-0 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-[11px] font-medium text-emerald-800 transition-colors hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/60"
        >
          {language === 'am' ? c.am : c.en}
        </button>
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Avatar initial
// ─────────────────────────────────────────────────────────────

function Avatar({
  name,
  role,
}: {
  name: string;
  role: 'farmer' | 'extension_agent';
}) {
  const initials = name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();
  return (
    <div
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
        role === 'extension_agent'
          ? 'bg-emerald-700 text-white'
          : 'bg-stone-200 text-stone-700 dark:bg-stone-700 dark:text-stone-200'
      }`}
    >
      {initials || <User className="h-4 w-4" />}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Conversation row
// ─────────────────────────────────────────────────────────────

function ConversationRow({
  item,
  selected,
  userRole,
  language,
  onClick,
}: {
  item: PrivateConversationSummary;
  selected: boolean;
  userRole: string;
  language: string;
  onClick: () => void;
}) {
  const isAgent = userRole === 'extension_agent';
  // Agent sees anonymized farmer code; farmer sees agent name
  const displayName = isAgent
    ? farmerCode(item.participant.id)
    : gottLabel(item.participant.name);

  const subLabel = isAgent
    ? language === 'am'
      ? 'አርሶ አደር'
      : 'Farmer'
    : language === 'am'
    ? 'የኤክስቴንሽን ባለሙያ'
    : 'Extension Agent';

  const preview =
    item.last_message?.content
      ? item.last_message.content.slice(0, 72)
      : item.last_message?.attachment?.name ?? null;

  const timeStr = item.updated_at
    ? formatTime(item.updated_at)
    : '';

  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full border-b border-stone-100 px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-stone-50 dark:border-stone-800/60 dark:hover:bg-stone-800/40 ${
        selected
          ? 'border-l-2 border-l-emerald-700 bg-emerald-50/60 dark:border-l-emerald-600 dark:bg-emerald-950/20'
          : ''
      }`}
    >
      <div className="flex items-start gap-3">
        <Avatar name={displayName} role={item.participant.role} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">
              {displayName}
            </span>
            <span className="shrink-0 text-[10px] text-stone-400 tabular-nums">
              {timeStr}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-stone-500 dark:text-stone-400">
              {subLabel}
            </p>
            {item.unread_count > 0 && (
              <span className="shrink-0 rounded-full bg-emerald-700 px-2 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                {item.unread_count}
              </span>
            )}
          </div>
          {preview && (
            <p className="mt-0.5 truncate text-[11px] text-stone-400 dark:text-stone-500">
              {preview}
            </p>
          )}
        </div>
      </div>
    </button>
  );
}

// ─────────────────────────────────────────────────────────────
// Date divider
// ─────────────────────────────────────────────────────────────

function DateDivider({ iso }: { iso: string }) {
  return (
    <div className="my-4 flex items-center gap-3">
      <div className="h-px flex-1 bg-stone-200 dark:bg-stone-700" />
      <span className="shrink-0 rounded-full bg-stone-100 px-3 py-0.5 text-[10px] font-semibold text-stone-500 dark:bg-stone-800 dark:text-stone-400">
        {formatDateDivider(iso)}
      </span>
      <div className="h-px flex-1 bg-stone-200 dark:bg-stone-700" />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Message bubble
// ─────────────────────────────────────────────────────────────

function MessageBubble({
  item,
  userRole,
}: {
  item: PrivateMessage;
  userRole: string;
}) {
  const mine = item.is_mine;
  const isAgent = userRole === 'extension_agent';

  return (
    <div className={`flex items-end gap-2 ${mine ? 'flex-row-reverse' : 'flex-row'}`}>
      {/* Bubble */}
      <article
        className={`max-w-[80%] rounded-2xl px-4 py-3 sm:max-w-[68%] ${
          mine
            ? 'rounded-br-sm bg-emerald-700 text-white'
            : 'rounded-bl-sm border border-stone-200 bg-white text-stone-900 shadow-sm dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100'
        }`}
      >
        {item.content && (
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
            {/* Mask phone numbers in all received messages for agents */}
            {isAgent && !mine
              ? item.content.replace(/\b\d{9,15}\b/g, '***')
              : item.content}
          </p>
        )}
        {item.attachment && (
          <MessageAttachmentView attachment={item.attachment} />
        )}
        <footer
          className={`mt-1.5 flex items-center justify-end gap-1.5 text-[10px] ${
            mine ? 'text-emerald-100/70' : 'text-stone-400'
          }`}
        >
          <time dateTime={item.created_at}>{formatTime(item.created_at)}</time>
          {mine && <StatusTick status={item.status} />}
        </footer>
      </article>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Auto-expanding textarea
// ─────────────────────────────────────────────────────────────

function AutoTextarea({
  value,
  onChange,
  placeholder,
  maxLength,
  onSubmit,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  maxLength: number;
  onSubmit: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      value={value}
      rows={1}
      maxLength={maxLength}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          onSubmit();
        }
      }}
      className="max-h-[140px] min-h-[40px] w-full resize-none rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm leading-snug focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
    />
  );
}

// ─────────────────────────────────────────────────────────────
// Skeleton rows for conversation list
// ─────────────────────────────────────────────────────────────

function ConvSkeleton() {
  return (
    <div className="space-y-0 divide-y divide-stone-100 dark:divide-stone-800">
      {[1, 2, 3].map((i) => (
        <div key={i} className="flex items-start gap-3 px-4 py-3 animate-pulse">
          <div className="h-8 w-8 shrink-0 rounded-full bg-stone-200 dark:bg-stone-700" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-24 rounded bg-stone-200 dark:bg-stone-700" />
            <div className="h-2.5 w-40 rounded bg-stone-100 dark:bg-stone-800" />
          </div>
        </div>
      ))}
    </div>
  );
}

type RetryDraft = { key: string; content: string; file?: File };

// ─────────────────────────────────────────────────────────────
// Main page
// ─────────────────────────────────────────────────────────────

export const PrivateMessagesPage: React.FC = () => {
  const { t, isOnline, language, setLanguage } = useApp();
  const { user } = useAuth();

  const userRole = (user as any)?.role ?? 'farmer';
  const isAgent = userRole === 'extension_agent';

  // ── All original state (untouched) ────────────────────────
  const [conversations, setConversations] = useState<PrivateConversationSummary[]>([]);
  const [contacts, setContacts] = useState<PrivateParticipant[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(() => {
    const id = Number(new URLSearchParams(window.location.search).get('conversation_id'));
    return Number.isInteger(id) && id > 0 ? id : null;
  });
  const [messages, setMessages] = useState<PrivateMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [file, setFile] = useState<File | undefined>();
  const [retryDraft, setRetryDraft] = useState<RetryDraft | null>(null);
  const [sendState, setSendState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const [contactsOpen, setContactsOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // UI-only state
  const [filter, setFilter] = useState<FilterPill>('all');

  // ── All original callbacks (untouched) ────────────────────
  const refreshConversations = useCallback(async () => {
    const [rows, people] = await Promise.all([
      privateMessagingService.getConversations(),
      privateMessagingService.getContacts(),
    ]);
    setConversations(rows);
    setContacts(people);
  }, []);

  useEffect(() => {
    if (!isOnline) {
      setLoading(false);
      setError('You are offline. Reconnect to load private conversations.');
      return;
    }
    let active = true;
    setLoading(true);
    refreshConversations()
      .then(() => { if (active) setError(''); })
      .catch((cause: unknown) => {
        if (active)
          setError(cause instanceof Error ? cause.message : 'Could not load conversations.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [isOnline, refreshConversations]);

  useEffect(() => {
    const id = Number(new URLSearchParams(window.location.search).get('conversation_id'));
    if (Number.isInteger(id) && id > 0) setSelectedId(id);
  }, []);

  const loadMessages = useCallback(async (showLoading: boolean) => {
    if (!selectedId || !isOnline) return;
    if (showLoading) setMessagesLoading(true);
    try {
      const rows = await privateMessagingService.getMessages(selectedId);
      setMessages(rows);
      await privateMessagingService.markConversationRead(selectedId);
      setMessages((current) =>
        current.map((item) => (item.is_mine ? item : { ...item, status: 'read' }))
      );
      setError('');
    } catch (cause: unknown) {
      setError(
        cause instanceof Error ? cause.message : 'Could not load this conversation.'
      );
    } finally {
      if (showLoading) setMessagesLoading(false);
    }
  }, [isOnline, selectedId]);

  useEffect(() => {
    if (!selectedId) { setMessages([]); return; }
    void loadMessages(true);
    const timer = window.setInterval(() => void loadMessages(false), 10_000);
    return () => window.clearInterval(timer);
  }, [loadMessages, selectedId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  const selected = useMemo(
    () => conversations.find((item) => item.id === selectedId),
    [conversations, selectedId]
  );

  const startConversation = async (contact: PrivateParticipant) => {
    try {
      const id = await privateMessagingService.createConversation(contact.id);
      await refreshConversations();
      setSelectedId(id);
      setContactsOpen(false);
      setError('');
    } catch (cause: unknown) {
      setError(
        cause instanceof Error ? cause.message : 'Could not open this assigned contact.'
      );
    }
  };

  const chooseFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.files?.[0];
    event.target.value = '';
    if (!next) return;
    if (next.size > 25 * 1024 * 1024) {
      setError('Files must be smaller than 25 MB.');
      return;
    }
    setFile(next);
    setError('');
  };

  const send = async (event?: React.FormEvent, retry = false) => {
    event?.preventDefault();
    if (!selectedId || sendState === 'sending') return;
    const payload =
      retryDraft && retry
        ? retryDraft
        : { key: crypto.randomUUID(), content: draft.trim(), file };
    if (!payload.content && !payload.file) return;
    setRetryDraft(payload);
    setSendState('sending');
    setError('');
    try {
      const saved = await privateMessagingService.sendMessage(
        selectedId,
        payload.key,
        payload.content,
        payload.file
      );
      setMessages((current) =>
        current.some((item) => item.id === saved.id) ? current : [...current, saved]
      );
      setDraft('');
      setFile(undefined);
      setRetryDraft(null);
      setSendState('sent');
      await refreshConversations();
      window.setTimeout(
        () => setSendState((state) => (state === 'sent' ? 'idle' : state)),
        1800
      );
    } catch (cause: unknown) {
      setSendState('failed');
      setError(
        cause instanceof Error
          ? cause.message
          : 'Message was not confirmed. Retry safely when online.'
      );
    }
  };

  // ── Derived / UI ──────────────────────────────────────────

  // Filter pill counts
  const filterCounts = useMemo(() => ({
    all: conversations.length,
    unread: conversations.filter((c) => c.unread_count > 0).length,
    case: conversations.filter((c) =>
      c.last_message?.content?.match(/^#\d{4}/),
    ).length,
  }), [conversations]);

  // Filtered conversation list
  const visibleConversations = useMemo(() => {
    if (filter === 'unread') return conversations.filter((c) => c.unread_count > 0);
    if (filter === 'case')
      return conversations.filter((c) =>
        c.last_message?.content?.match(/^#\d{4}/)
      );
    return conversations;
  }, [conversations, filter]);

  // Group messages by EAT date for dividers
  const groupedMessages = useMemo(() => {
    const groups: { dateKey: string; dateIso: string; msgs: PrivateMessage[] }[] = [];
    for (const msg of messages) {
      const key = eatDateKey(msg.created_at);
      const last = groups[groups.length - 1];
      if (last && last.dateKey === key) {
        last.msgs.push(msg);
      } else {
        groups.push({ dateKey: key, dateIso: msg.created_at, msgs: [msg] });
      }
    }
    return groups;
  }, [messages]);

  // Thread header display name
  const threadDisplayName = useMemo(() => {
    if (!selected) return '';
    return isAgent
      ? farmerCode(selected.participant.id)
      : gottLabel(selected.participant.name);
  }, [selected, isAgent]);

  // Try to detect a linked case reference in the first system message
  const linkedCase = useMemo(() => {
    for (const msg of messages) {
      const match = msg.content?.match(/(#\d{4})/);
      if (match) return match[1];
    }
    return null;
  }, [messages]);

  // ── Layout classes ────────────────────────────────────────

  // On mobile, show list OR thread based on selectedId
  const listVisible = !selectedId;   // mobile: show list; desktop: always show
  const threadVisible = !!selectedId; // mobile: show thread; desktop: always show

  return (
    <AppShell
      title={t('privateMessagesTitle')}
      subtitle={t('privateMessagesSubtitle')}
      actions={
        // Language toggle — one per page, in the header actions area
        <div className="flex items-center gap-1 rounded-lg border border-stone-200 dark:border-stone-700 p-0.5">
          <button
            type="button"
            onClick={() => setLanguage('en')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              language !== 'am'
                ? 'bg-emerald-900 text-white'
                : 'text-stone-600 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-stone-800'
            }`}
          >
            EN
          </button>
          <button
            type="button"
            onClick={() => setLanguage('am')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              language === 'am'
                ? 'bg-emerald-900 text-white'
                : 'text-stone-600 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-stone-800'
            }`}
          >
            አማርኛ
          </button>
        </div>
      }
    >
      {/* 2-pane inbox container */}
      <div className="flex h-[calc(100dvh-4rem)] overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:border-stone-800 dark:bg-[#121A16] md:grid md:grid-cols-[300px_minmax(0,1fr)]">

        {/* ── LEFT PANE: Conversation list ────────────────── */}
        <aside
          className={`${
            listVisible ? 'flex' : 'hidden'
          } min-w-0 flex-col border-stone-200 dark:border-stone-800 md:flex md:border-r`}
        >
          {/* Pane header */}
          <div className="flex shrink-0 items-center justify-between border-b border-stone-200 px-4 py-3 dark:border-stone-800">
            <div>
              <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                {t('privateConversations')}
              </h2>
              <p className="mt-0.5 flex items-center gap-1 text-[10px] text-stone-500 dark:text-stone-400">
                <MapPin className="h-2.5 w-2.5 shrink-0" />
                {t('privateSameKebele')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setContactsOpen((o) => !o)}
              className="rounded-lg bg-emerald-800 px-3 py-2 text-[11px] font-semibold text-white hover:bg-emerald-700"
            >
              {t('privateNewChat')}
            </button>
          </div>

          {/* Contact picker */}
          {contactsOpen && (
            <div className="shrink-0 border-b border-stone-200 dark:border-stone-800">
              <div className="flex items-center justify-between px-4 pt-2 pb-1">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-400">
                  {language === 'am' ? 'አድራሻዎች' : 'Contacts'}
                </p>
                <button
                  type="button"
                  onClick={() => setContactsOpen(false)}
                  className="rounded p-1 text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              <div className="max-h-44 overflow-y-auto pb-2">
                {contacts.length === 0 ? (
                  <p className="px-4 py-3 text-xs text-stone-500">
                    {t('privateNoContacts')}
                  </p>
                ) : (
                  contacts.map((contact) => {
                    const label = isAgent
                      ? farmerCode(contact.id)
                      : gottLabel(contact.name);
                    return (
                      <button
                        key={contact.id}
                        type="button"
                        onClick={() => void startConversation(contact)}
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-stone-50 dark:hover:bg-stone-800"
                      >
                        <Avatar name={label} role={contact.role} />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-stone-900 dark:text-stone-100">
                            {label}
                          </p>
                          <p className="text-[10px] text-stone-400">
                            {contact.role === 'farmer'
                              ? language === 'am' ? 'አርሶ አደር' : 'Farmer'
                              : language === 'am' ? 'የኤክስቴንሽን ባለሙያ' : 'Extension Agent'}
                          </p>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Filter pills — agent only */}
          {isAgent && (
            <FilterPills
              active={filter}
              onChange={setFilter}
              language={language}
              counts={filterCounts}
            />
          )}

          {/* List body */}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {loading ? (
              <ConvSkeleton />
            ) : error && visibleConversations.length === 0 ? (
              <div className="p-4">
                <ErrorState
                  title={t('privateLoadError')}
                  message={error}
                  onRetry={() => void refreshConversations()}
                />
              </div>
            ) : visibleConversations.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-5 py-14 text-center">
                <Inbox className="h-8 w-8 text-stone-300 dark:text-stone-600" />
                <p className="text-sm text-stone-500 dark:text-stone-400">
                  {t('privateEmpty')}
                </p>
              </div>
            ) : (
              visibleConversations.map((item) => (
                <ConversationRow
                  key={item.id}
                  item={item}
                  selected={selectedId === item.id}
                  userRole={userRole}
                  language={language}
                  onClick={() => setSelectedId(item.id)}
                />
              ))
            )}
          </div>
        </aside>

        {/* ── RIGHT PANE: Thread ──────────────────────────── */}
        <section
          className={`${
            threadVisible ? 'flex' : 'hidden'
          } min-w-0 flex-1 flex-col md:flex`}
        >
          {!selectedId ? (
            /* Empty state — desktop only */
            <div className="m-auto flex flex-col items-center gap-3 p-8 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-stone-100 dark:bg-stone-800">
                <MessageCircle className="h-7 w-7 text-stone-400" />
              </div>
              <p className="text-sm text-stone-500 dark:text-stone-400">
                {t('privateSelectConversation')}
              </p>
            </div>
          ) : (
            <>
              {/* Sticky thread header */}
              <header className="sticky top-0 z-10 shrink-0 border-b border-stone-200 bg-white px-4 py-3 dark:border-stone-800 dark:bg-[#121A16]">
                <div className="flex items-center gap-3">
                  {/* Back button — mobile only */}
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800 md:hidden"
                    aria-label={language === 'am' ? 'ተመለስ' : 'Back'}
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>

                  {selected && (
                    <Avatar
                      name={threadDisplayName}
                      role={selected.participant.role}
                    />
                  )}

                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-sm font-bold text-stone-900 dark:text-stone-100">
                      {threadDisplayName}
                    </h2>
                    <p className="flex items-center gap-1 text-[10px] text-stone-500 dark:text-stone-400">
                      {isAgent ? (
                        <>
                          <ShieldCheck className="h-2.5 w-2.5 shrink-0 text-emerald-600" />
                          {language === 'am' ? '익명 አርሶ አደር' : 'Anonymized Farmer'}
                        </>
                      ) : (
                        <>
                          <MapPin className="h-2.5 w-2.5 shrink-0" />
                          {t('privateSameKebele')}
                        </>
                      )}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void loadMessages(true)}
                    className="ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-stone-200 text-stone-500 hover:bg-stone-100 dark:border-stone-700 dark:hover:bg-stone-800"
                    aria-label={t('retry')}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${messagesLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </header>

              {/* Pinned case card */}
              {linkedCase && (
                <DiagnosisContextCard caseRef={linkedCase} language={language} />
              )}

              {/* Message area */}
              <div
                className="min-h-0 flex-1 overflow-y-auto bg-stone-50/60 px-4 py-4 dark:bg-stone-950/20 sm:px-5"
                aria-live="polite"
                aria-label={language === 'am' ? 'የመልዕክት ክር' : 'Message thread'}
              >
                {error && (
                  <div
                    role="alert"
                    className="mb-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/20 dark:text-amber-200"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {messagesLoading ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className={`flex items-end gap-2 ${i % 2 ? '' : 'flex-row-reverse'} animate-pulse`}
                      >
                        <div className="h-8 w-8 rounded-full bg-stone-200 dark:bg-stone-700" />
                        <div
                          className={`h-10 rounded-2xl bg-stone-200 dark:bg-stone-700 ${i % 2 ? 'w-48' : 'w-32'}`}
                        />
                      </div>
                    ))}
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex flex-col items-center gap-3 py-16 text-center">
                    <MessageCircle className="h-8 w-8 text-stone-300 dark:text-stone-600" />
                    <p className="text-sm text-stone-500 dark:text-stone-400">
                      {t('privateNoMessages')}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {groupedMessages.map((group) => (
                      <React.Fragment key={group.dateKey}>
                        <DateDivider iso={group.dateIso} />
                        {group.msgs.map((msg) => (
                          <MessageBubble
                            key={msg.id}
                            item={msg}
                            userRole={userRole}
                          />
                        ))}
                      </React.Fragment>
                    ))}
                    <div ref={endRef} />
                  </div>
                )}
              </div>

              {/* Composer */}
              <div className="shrink-0 border-t border-stone-200 bg-white dark:border-stone-800 dark:bg-[#121A16]">
                {/* Quick-reply chips */}
                <QuickReplies
                  role={isAgent ? 'extension_agent' : 'farmer'}
                  language={language}
                  onSelect={(text) => setDraft((prev) => (prev ? `${prev} ${text}` : text))}
                />

                {/* File preview strip */}
                {file && (
                  <div className="flex items-center gap-2 border-t border-stone-100 px-4 py-2 text-xs text-stone-600 dark:border-stone-800 dark:text-stone-400">
                    <Paperclip className="h-3 w-3 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{file.name}</span>
                    <span className="shrink-0 tabular-nums text-stone-400">
                      {(file.size / 1024).toFixed(0)} KB
                    </span>
                    <button
                      type="button"
                      onClick={() => setFile(undefined)}
                      className="shrink-0 rounded p-0.5 hover:bg-stone-100 dark:hover:bg-stone-800"
                      aria-label="Remove file"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                )}

                {/* Input row */}
                <form
                  onSubmit={(e) => void send(e)}
                  className="flex items-end gap-2 px-3 py-3 sm:px-4"
                >
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf,text/plain,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,audio/mpeg,audio/wav,audio/mp4,audio/ogg,audio/webm,video/mp4,video/quicktime,video/webm"
                    onChange={chooseFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    aria-label={t('privateAttach')}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-stone-200 text-stone-500 transition-colors hover:border-emerald-600 hover:text-emerald-700 dark:border-stone-700 dark:text-stone-400"
                  >
                    <Paperclip className="h-4 w-4" />
                  </button>

                  <div className="min-w-0 flex-1">
                    <AutoTextarea
                      value={draft}
                      onChange={setDraft}
                      placeholder={t('privateWriteMessage')}
                      maxLength={10_000}
                      onSubmit={() => void send()}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={!isOnline || sendState === 'sending' || (!draft.trim() && !file)}
                    aria-label={t('privateSend')}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white transition-colors hover:bg-emerald-600 disabled:opacity-40"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>

                {/* Send-state banner */}
                {sendState !== 'idle' && (
                  <div
                    aria-live="polite"
                    className="flex items-center justify-between border-t border-stone-100 px-4 py-2 text-xs dark:border-stone-800"
                  >
                    {sendState === 'sending' && (
                      <span className="text-stone-500">{t('privateSending')}</span>
                    )}
                    {sendState === 'sent' && (
                      <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                        <CheckCheck className="h-3 w-3" /> {t('privateSent')}
                      </span>
                    )}
                    {sendState === 'failed' && (
                      <>
                        <span className="text-red-600 dark:text-red-400">
                          {t('privateFailed')}
                        </span>
                        <button
                          type="button"
                          onClick={() => void send(undefined, true)}
                          className="font-semibold text-emerald-800 underline dark:text-emerald-400"
                        >
                          {t('retry')}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </AppShell>
  );
};
