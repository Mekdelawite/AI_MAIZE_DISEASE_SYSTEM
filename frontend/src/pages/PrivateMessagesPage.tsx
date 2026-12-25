import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, Paperclip, RefreshCw, Send } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell';
import { ErrorState, LoadingSkeleton } from '../components/common/FeedbackStates';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { PrivateAttachment, PrivateConversationSummary, PrivateMessage, PrivateParticipant, privateMessagingService } from '../services/privateMessagingService';

function MessageAttachmentView({ attachment }: { attachment: PrivateAttachment }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    privateMessagingService.getAttachment(attachment.url).then((blob) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => { if (active) setError('Attachment could not be opened.'); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [attachment.url]);
  if (error) return <p className="mt-2 text-xs text-red-700">{error}</p>;
  if (!url) return <p className="mt-2 text-xs opacity-70">Loading attachment…</p>;
  if (attachment.kind === 'image') return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={attachment.name} className="mt-2 max-h-72 max-w-full rounded-lg object-contain" /></a>;
  if (attachment.kind === 'audio') return <audio className="mt-2 max-w-full" controls src={url} />;
  if (attachment.kind === 'video') return <video className="mt-2 max-h-80 max-w-full rounded-lg" controls src={url} />;
  return <a href={url} download={attachment.name} className="mt-2 inline-flex items-center gap-2 rounded-lg bg-white/20 px-3 py-2 text-xs underline">{attachment.name} · {(attachment.size / 1024 / 1024).toFixed(1)} MB</a>;
}

type RetryDraft = { key: string; content: string; file?: File };

export const PrivateMessagesPage: React.FC = () => {
  const { t, isOnline, language } = useApp();
  const { user } = useAuth();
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

  const refreshConversations = useCallback(async () => {
    const [rows, people] = await Promise.all([
      privateMessagingService.getConversations(),
      privateMessagingService.getContacts(),
    ]);
    setConversations(rows);
    setContacts(people);
  }, []);

  useEffect(() => {
    if (!isOnline) { setLoading(false); setError('You are offline. Reconnect to load private conversations.'); return; }
    let active = true;
    setLoading(true);
    refreshConversations().then(() => { if (active) setError(''); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Could not load conversations.'); })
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
      setMessages((current) => current.map((item) => item.is_mine ? item : { ...item, status: 'read' }));
      setError('');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not load this conversation.');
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

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages]);

  const selected = useMemo(() => conversations.find((item) => item.id === selectedId), [conversations, selectedId]);

  const startConversation = async (contact: PrivateParticipant) => {
    try {
      const id = await privateMessagingService.createConversation(contact.id);
      await refreshConversations();
      setSelectedId(id);
      setContactsOpen(false);
      setError('');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not open this assigned contact.');
    }
  };

  const chooseFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.files?.[0];
    event.target.value = '';
    if (!next) return;
    if (next.size > 25 * 1024 * 1024) { setError('Files must be smaller than 25 MB.'); return; }
    setFile(next);
    setError('');
  };

  const send = async (event?: React.FormEvent, retry = false) => {
    event?.preventDefault();
    if (!selectedId || sendState === 'sending') return;
    const payload = retryDraft && retry ? retryDraft : {
      key: crypto.randomUUID(),
      content: draft.trim(),
      file,
    };
    if (!payload.content && !payload.file) return;
    setRetryDraft(payload);
    setSendState('sending');
    setError('');
    try {
      const saved = await privateMessagingService.sendMessage(selectedId, payload.key, payload.content, payload.file);
      setMessages((current) => current.some((item) => item.id === saved.id) ? current : [...current, saved]);
      setDraft('');
      setFile(undefined);
      setRetryDraft(null);
      setSendState('sent');
      await refreshConversations();
      window.setTimeout(() => setSendState((state) => state === 'sent' ? 'idle' : state), 1800);
    } catch (cause: unknown) {
      setSendState('failed');
      setError(cause instanceof Error ? cause.message : 'Message was not confirmed. Retry safely when online.');
    }
  };

  return <AppShell title={t('privateMessagesTitle')} subtitle={t('privateMessagesSubtitle')}>
    <div className="mx-auto grid min-h-[min(72vh,760px)] max-w-7xl overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:border-stone-800 dark:bg-[#121A16] lg:grid-cols-[300px_minmax(0,1fr)]">
      <aside className={`${selectedId ? 'hidden lg:flex' : 'flex'} flex-col border-b border-stone-200 dark:border-stone-800 lg:border-b-0 lg:border-r`}>
        <div className="flex items-center justify-between border-b border-stone-200 p-4 dark:border-stone-800"><div><h2 className="font-bold">{t('privateConversations')}</h2><p className="mt-1 text-xs text-stone-500">{t('privateSameKebele')}</p></div><button type="button" onClick={() => setContactsOpen((open) => !open)} className="rounded-lg bg-emerald-800 px-3 py-2 text-xs font-semibold text-white">{t('privateNewChat')}</button></div>
        {contactsOpen && <div className="max-h-48 overflow-y-auto border-b border-stone-200 p-2 dark:border-stone-800">{contacts.length ? contacts.map((contact) => <button key={contact.id} type="button" onClick={() => void startConversation(contact)} className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-800">{contact.name}<span className="ml-2 text-xs text-stone-500">{contact.role === 'farmer' ? t('farmer') : t('navExtDashboard')}</span></button>) : <p className="p-3 text-xs text-stone-500">{t('privateNoContacts')}</p>}</div>}
        {loading ? <div className="p-4"><LoadingSkeleton rows={3} /></div> : error && !conversations.length ? <div className="p-3"><ErrorState title={t('privateLoadError')} message={error} onRetry={() => void refreshConversations()} /></div> : conversations.length === 0 ? <p className="p-5 text-sm text-stone-500">{t('privateEmpty')}</p> : <ul className="flex-1 overflow-y-auto">{conversations.map((item) => <li key={item.id}><button type="button" onClick={() => setSelectedId(item.id)} className={`w-full border-b border-stone-100 p-4 text-left hover:bg-stone-50 dark:border-stone-800 dark:hover:bg-stone-900 ${selectedId === item.id ? 'bg-emerald-50 dark:bg-emerald-950/30' : ''}`}><span className="flex items-center justify-between gap-2"><strong className="truncate text-sm">{item.participant.name}</strong>{item.unread_count > 0 && <span className="rounded-full bg-emerald-800 px-2 py-0.5 text-[10px] text-white">{item.unread_count}</span>}</span><span className="mt-1 block truncate text-xs text-stone-500">{item.last_message?.content || item.last_message?.attachment?.name || t('privateNoMessages')}</span></button></li>)}</ul>}
      </aside>

      <section className={`${selectedId ? 'fixed inset-0 z-[60] flex bg-white dark:bg-[#121A16] md:relative md:inset-auto md:z-auto' : 'hidden lg:flex'} min-h-[60vh] flex-col`}>
        {!selectedId ? <div className="m-auto p-6 text-center text-stone-500"><MessageCircle className="mx-auto mb-3 h-10 w-10" /><p>{t('privateSelectConversation')}</p></div> : <>
          <header className="flex items-center gap-3 border-b border-stone-200 p-4 dark:border-stone-800"><button type="button" onClick={() => setSelectedId(null)} className="min-h-11 rounded-lg px-2 text-sm md:hidden">← {language === 'am' ? 'ተመለስ' : 'Back'}</button><div><h2 className="font-bold">{selected?.participant.name || t('privateConversation')}</h2><p className="text-xs text-stone-500">{t('privateSameKebele')}</p></div><button type="button" onClick={() => void loadMessages(true)} className="ml-auto rounded-lg p-2 text-stone-500" aria-label={t('retry')}><RefreshCw className="h-4 w-4" /></button></header>
          <div className="flex-1 space-y-3 overflow-y-auto bg-stone-50/70 p-4 dark:bg-stone-950/30 sm:p-6" aria-live="polite">
            {error && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">{error}</p>}
            {messagesLoading ? <LoadingSkeleton rows={4} /> : messages.length === 0 ? <p className="py-10 text-center text-sm text-stone-500">{t('privateNoMessages')}</p> : messages.map((item) => <article key={item.id} className={`max-w-[88%] rounded-2xl p-3 sm:max-w-[75%] ${item.is_mine ? 'ml-auto bg-emerald-800 text-white' : 'mr-auto bg-white text-stone-900 shadow-sm dark:bg-stone-800 dark:text-stone-100'}`}><p className="whitespace-pre-wrap break-words text-sm">{item.content}</p>{item.attachment && <MessageAttachmentView attachment={item.attachment} />}<footer className="mt-2 flex justify-end gap-2 text-[10px] opacity-70"><time>{new Date(item.created_at).toLocaleString()}</time>{item.is_mine && <span>{item.status === 'read' ? t('privateRead') : item.status === 'delivered' ? t('privateDelivered') : t('privateSent')}</span>}</footer></article>)}<div ref={endRef} /></div>
          <form onSubmit={(event) => void send(event)} className="space-y-2 border-t border-stone-200 p-3 dark:border-stone-800 sm:p-4"><div className="flex items-end gap-2"><textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={10000} rows={2} placeholder={t('privateWriteMessage')} className="min-w-0 flex-1 resize-y rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm dark:border-stone-700 dark:bg-stone-900" /><input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf,text/plain,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,audio/mpeg,audio/wav,audio/mp4,audio/ogg,audio/webm,video/mp4,video/quicktime,video/webm" onChange={chooseFile} className="hidden" /><button type="button" onClick={() => fileRef.current?.click()} aria-label={t('privateAttach')} className="rounded-xl border border-stone-200 p-3 text-stone-600 dark:border-stone-700 dark:text-stone-300"><Paperclip className="h-4 w-4" /></button><button type="submit" disabled={!isOnline || sendState === 'sending' || (!draft.trim() && !file)} aria-label={t('privateSend')} className="rounded-xl bg-emerald-800 p-3 text-white disabled:opacity-50"><Send className="h-4 w-4" /></button></div>{file && <div className="flex items-center justify-between gap-2 text-xs text-stone-500"><span className="truncate">{file.name}</span><button type="button" onClick={() => setFile(undefined)}>{t('cancel')}</button></div>}<div aria-live="polite" className="flex items-center justify-between text-xs">{sendState === 'sending' ? <span className="text-stone-500">{t('privateSending')}</span> : sendState === 'sent' ? <span className="text-emerald-700">{t('privateSent')}</span> : sendState === 'failed' ? <span className="text-red-700">{t('privateFailed')}</span> : <span />}{sendState === 'failed' && <button type="button" onClick={() => void send(undefined, true)} className="font-semibold text-emerald-800 underline">{t('retry')}</button>}</div></form>
        </>}
      </section>
    </div>
  </AppShell>;
};
