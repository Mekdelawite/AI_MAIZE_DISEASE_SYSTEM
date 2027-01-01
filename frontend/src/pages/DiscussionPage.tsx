/**
 * DiscussionPage — Community Board
 *
 * All state, API calls, like/comment/delete mutations, image/attachment logic,
 * filter handlers, and authentication checks are untouched from the original.
 * This file contains ONLY UI/layout changes.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bell,
  BookOpen,
  Camera,
  ChevronLeft,
  ChevronRight,
  Eye,
  Heart,
  HelpCircle,
  Image as ImageIcon,
  Leaf,
  Loader2,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Search,
  Send,
  Share2,
  Sprout,
  Trash2,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from '../components/common/FeedbackStates';
import { AppShell } from '../components/layout/AppShell';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { discussionService } from '../services/discussionService';
import { DiscussionPost } from '../types/api';
import { formatDateTime } from '../utils/media';

// ─────────────────────────────────────────────────────────────
// Constants (identical to original)
// ─────────────────────────────────────────────────────────────

const POST_TYPES = ['question', 'advisory', 'announcement', 'alert'] as const;
const POST_TYPE_LABELS: Record<(typeof POST_TYPES)[number], string> = {
  question:     'communityQuestions',
  advisory:     'communityAdvisories',
  announcement: 'communityAnnouncements',
  alert:        'communityAlerts',
};

// ─────────────────────────────────────────────────────────────
// Pure helpers (identical to original)
// ─────────────────────────────────────────────────────────────

function relativeTime(value?: string): string {
  if (!value) return '';
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return formatDateTime(value);
  const seconds = Math.round((timestamp - Date.now()) / 1000);
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['year', 31536000], ['month', 2592000], ['week', 604800],
    ['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1],
  ];
  const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size || unit === 'second') {
      return formatter.format(Math.round(seconds / size), unit);
    }
  }
  return formatDateTime(value);
}

function initials(name?: string): string {
  return (name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

// ─────────────────────────────────────────────────────────────
// AuthorizedPostImage (identical to original)
// ─────────────────────────────────────────────────────────────

const AuthorizedPostImage: React.FC<{
  imageUrl: string;
  alt: string;
  className?: string;
}> = ({ imageUrl, alt, className }) => {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    void discussionService.getPostImage(imageUrl).then((blob) => {
      objectUrl = URL.createObjectURL(blob);
      if (active) setSrc(objectUrl);
      else URL.revokeObjectURL(objectUrl);
    }).catch(() => { if (active) setSrc(null); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [imageUrl]);
  return src
    ? <img src={src} alt={alt} className={className} />
    : <div className={className} aria-label={alt} />;
};

// ─────────────────────────────────────────────────────────────
// PostAttachment (identical to original)
// ─────────────────────────────────────────────────────────────

const PostAttachment: React.FC<{
  attachment: NonNullable<DiscussionPost['attachment']>;
}> = ({ attachment }) => {
  const [download, setDownload] = useState<{ url: string; filename: string } | null>(null);
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    void discussionService.getPostAttachment(attachment.url).then((result) => {
      objectUrl = URL.createObjectURL(result.blob);
      if (active) setDownload({ url: objectUrl, filename: attachment.name || result.filename });
      else URL.revokeObjectURL(objectUrl);
    }).catch(() => { if (active) setDownload(null); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [attachment.url, attachment.name]);
  return (
    <div className="mx-4 mb-3 rounded-xl border border-stone-200 bg-stone-50 p-3 text-sm dark:border-stone-700 dark:bg-stone-900 sm:mx-5">
      {download
        ? <a href={download.url} download={download.filename} className="font-medium text-emerald-800 underline dark:text-emerald-300">{download.filename} · {(attachment.size / 1024).toFixed(0)} KB</a>
        : <span>{attachment.name}</span>}
    </div>
  );
};

// ─────────────────────────────────────────────────────────────
// Avatar component
// ─────────────────────────────────────────────────────────────

function Avatar({
  name,
  verified,
  size = 'md',
}: {
  name?: string;
  verified?: boolean;
  size?: 'sm' | 'md' | 'lg';
}) {
  const dims = size === 'lg' ? 'h-12 w-12 text-sm' : size === 'sm' ? 'h-7 w-7 text-[10px]' : 'h-10 w-10 text-xs';
  const bg = verified
    ? 'bg-emerald-700 text-white'
    : 'bg-stone-200 text-stone-700 dark:bg-stone-700 dark:text-stone-200';
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full font-bold ${dims} ${bg}`}>
      {initials(name)}
    </span>
  );
}

// ─────────────────────────────────────────────────────────────
// Priority + category badges
// ─────────────────────────────────────────────────────────────

const TYPE_META: Record<string, { icon: React.ReactNode; color: string; label: string }> = {
  question:     { icon: <HelpCircle className="h-3 w-3" />, color: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300', label: 'Question' },
  advisory:     { icon: <Leaf className="h-3 w-3" />, color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300', label: 'Advisory' },
  announcement: { icon: <Bell className="h-3 w-3" />, color: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300', label: 'Announcement' },
  alert:        { icon: <Zap className="h-3 w-3" />, color: 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300', label: 'Alert' },
};

function TypeBadge({ type }: { type?: string }) {
  const meta = TYPE_META[type ?? ''] ?? TYPE_META['question'];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.color}`}>
      {meta.icon}
      {meta.label}
    </span>
  );
}

function PriorityBadge({ priority }: { priority?: string }) {
  if (!priority || priority === 'normal') return null;
  const cfg = priority === 'urgent'
    ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300'
    : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300';
  const label = priority === 'urgent' ? '🚨 Urgent' : '⚠️ Important';
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${cfg}`}>
      {label}
    </span>
  );
}

// ─────────────────────────────────────────────────────────────
// Post card skeleton
// ─────────────────────────────────────────────────────────────

function PostSkeleton() {
  return (
    <div className="animate-pulse overflow-hidden rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-[#121A16]">
      <div className="flex items-start gap-3 p-5">
        <div className="h-10 w-10 rounded-full bg-stone-200 dark:bg-stone-700" />
        <div className="flex-1 space-y-2">
          <div className="h-3.5 w-32 rounded bg-stone-200 dark:bg-stone-700" />
          <div className="h-2.5 w-24 rounded bg-stone-100 dark:bg-stone-800" />
        </div>
      </div>
      <div className="space-y-2 px-5 pb-5">
        <div className="h-4 w-3/4 rounded bg-stone-200 dark:bg-stone-700" />
        <div className="h-3 w-full rounded bg-stone-100 dark:bg-stone-800" />
        <div className="h-3 w-5/6 rounded bg-stone-100 dark:bg-stone-800" />
      </div>
      <div className="grid grid-cols-3 border-t border-stone-100 dark:border-stone-800">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-10 bg-stone-50 dark:bg-stone-900/40" />
        ))}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Main Page
// ─────────────────────────────────────────────────────────────

export const DiscussionPage: React.FC = () => {
  const { t, notify, isOnline, language } = useApp();
  const { user, effectiveRole } = useAuth();
  const imageInputRef    = useRef<HTMLInputElement>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);

  // ── All original state (untouched) ────────────────────────
  const [posts,       setPosts]       = useState<DiscussionPost[]>([]);
  const [loading,     setLoading]     = useState(true);
  const [error,       setError]       = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [search,      setSearch]      = useState('');
  const [postType,    setPostType]    = useState('');
  const [priority,    setPriority]    = useState('');
  const [myPosts,     setMyPosts]     = useState(false);
  const [page,        setPage]        = useState(1);
  const [totalPages,  setTotalPages]  = useState(1);

  const [composerOpen,       setComposerOpen]       = useState(false);
  const [editingPost,        setEditingPost]        = useState<DiscussionPost | null>(null);
  const [title,              setTitle]              = useState('');
  const [content,            setContent]            = useState('');
  const [newType,            setNewType]            = useState<'question' | 'advisory' | 'announcement' | 'alert'>('question');
  const [newPriority,        setNewPriority]        = useState<'normal' | 'important' | 'urgent'>('normal');
  const [imageFile,          setImageFile]          = useState<File | null>(null);
  const [attachmentFile,     setAttachmentFile]     = useState<File | null>(null);
  const [imagePreview,       setImagePreview]       = useState<string | null>(null);
  const [removeCurrentImage, setRemoveCurrentImage] = useState(false);
  const [publishing,         setPublishing]         = useState(false);

  const [selectedPost,    setSelectedPost]    = useState<DiscussionPost | null>(null);
  const [detailLoading,   setDetailLoading]   = useState(false);
  const [comment,         setComment]         = useState('');
  const [sendingComment,  setSendingComment]  = useState(false);
  const [deleteTarget,    setDeleteTarget]    = useState<DiscussionPost | null>(null);
  const [deleting,        setDeleting]        = useState(false);
  const [likePending,     setLikePending]     = useState<Set<string>>(new Set());
  const sharedPostOpened = useRef(false);

  const canCreatePostTypes = effectiveRole === 'extension_agent' || effectiveRole === 'admin';

  // ── All original callbacks (untouched) ────────────────────

  const loadPosts = useCallback(async () => {
    setLoading(true);
    setError(null);
    if (!isOnline) { setLoading(false); setError('Internet connection required.'); return; }
    try {
      const result = await discussionService.getPosts({
        search: search || undefined,
        post_type: postType || undefined,
        priority: priority || undefined,
        page,
        per_page: 10,
        mine: myPosts || undefined,
      });
      setPosts(result.posts);
      setTotalPages(Math.max(1, result.pages));
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to load community posts.');
    } finally {
      setLoading(false);
    }
  }, [isOnline, search, postType, priority, page, myPosts]);

  useEffect(() => { void loadPosts(); }, [loadPosts]);
  useEffect(() => () => {
    if (imagePreview?.startsWith('blob:')) URL.revokeObjectURL(imagePreview);
  }, [imagePreview]);

  const activeAgents = useMemo(() => {
    const seen = new Set<string>();
    return posts.filter((post) => {
      const key = String(post.author_id ?? post.author_name ?? post.id);
      if (!post.author_verified || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [posts]);

  const activeDiscussions = useMemo(
    () => [...posts].sort((a, b) =>
      (b.likes_count ?? 0) + (b.replies_count ?? 0) - (a.likes_count ?? 0) - (a.replies_count ?? 0)
    ).slice(0, 5),
    [posts],
  );

  const clearComposer = () => {
    setTitle(''); setContent(''); setImageFile(null); setAttachmentFile(null);
    setImagePreview(null); setRemoveCurrentImage(false); setEditingPost(null); setComposerOpen(false);
  };

  const openCreateComposer = () => {
    clearComposer();
    setNewType(effectiveRole === 'farmer' ? 'question' : 'advisory');
    setComposerOpen(true);
  };

  const openEditComposer = (post: DiscussionPost) => {
    setEditingPost(post);
    setTitle(post.title);
    setContent(post.content);
    setNewType((POST_TYPES.includes(post.post_type as typeof POST_TYPES[number]) ? post.post_type : 'question') as typeof newType);
    setNewPriority(post.priority === 'urgent' || post.priority === 'important' ? post.priority : 'normal');
    setImageFile(null);
    setImagePreview(post.image_url || null);
    setRemoveCurrentImage(false);
    setComposerOpen(true);
  };

  const handleImageChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { notify(t('communityChooseImage'), 'warning'); return; }
    if (file.size > 5 * 1024 * 1024) { notify(t('communityImageSize'), 'warning'); return; }
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
    setRemoveCurrentImage(false);
  };

  const handlePublish = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanContent = content.trim();
    const cleanTitle   = title.trim() || cleanContent.slice(0, 100);
    if (!cleanContent || !cleanTitle) return;
    setPublishing(true);
    try {
      let imagePath = editingPost?.image_path || undefined;
      if (removeCurrentImage) imagePath = undefined;
      if (imageFile) { const uploaded = await discussionService.uploadImage(imageFile); imagePath = uploaded.image_path; }
      let attachmentPath: string | undefined;
      let attachmentName: string | undefined;
      if (attachmentFile) { const uploaded = await discussionService.uploadAttachment(attachmentFile); attachmentPath = uploaded.attachment_path; attachmentName = uploaded.name; }
      if (editingPost) {
        await discussionService.updatePost(editingPost.id, { title: cleanTitle, content: cleanContent, image_path: removeCurrentImage ? null : imagePath });
        notify(t('communityPostUpdated'), 'success');
      } else {
        await discussionService.createPost({ title: cleanTitle, content: cleanContent, post_type: canCreatePostTypes ? newType : 'question', priority: newPriority, image_path: imagePath, attachment_path: attachmentPath, attachment_name: attachmentName });
        notify(t('communityPostCreated'), 'success');
      }
      clearComposer();
      setPage(1);
      if (editingPost) { await loadPosts(); } else { setMyPosts(false); }
    } catch (requestError: unknown) {
      notify(requestError instanceof Error ? requestError.message : 'Unable to publish this post.', 'error');
    } finally {
      setPublishing(false);
    }
  };

  const openPost = async (post: DiscussionPost) => {
    setSelectedPost(post);
    setDetailLoading(true);
    try { setSelectedPost(await discussionService.getPostDetail(post.id)); }
    catch (requestError: unknown) { notify(requestError instanceof Error ? requestError.message : 'Unable to load comments.', 'error'); }
    finally { setDetailLoading(false); }
  };

  useEffect(() => {
    if (sharedPostOpened.current || loading || posts.length === 0) return;
    const postId = new URLSearchParams(window.location.search).get('post');
    if (!postId) return;
    const post = posts.find((item) => String(item.id) === postId);
    if (post) { sharedPostOpened.current = true; void openPost(post); }
  }, [loading, posts]);

  const handleLike = async (post: DiscussionPost) => {
    const key = String(post.id);
    if (likePending.has(key)) return;
    const wasLiked = Boolean(post.liked_by_current_user);
    setLikePending((previous) => new Set(previous).add(key));
    setPosts((previous) => previous.map((item) => item.id === post.id
      ? { ...item, liked_by_current_user: !wasLiked, likes_count: Math.max(0, (item.likes_count ?? 0) + (wasLiked ? -1 : 1)) }
      : item));
    if (selectedPost?.id === post.id) {
      setSelectedPost((previous) => previous ? { ...previous, liked_by_current_user: !wasLiked, likes_count: Math.max(0, (previous.likes_count ?? 0) + (wasLiked ? -1 : 1)) } : previous);
    }
    try {
      const result = await discussionService.setLike(post.id, !wasLiked);
      setPosts((previous) => previous.map((item) => item.id === post.id ? { ...item, liked_by_current_user: result.liked, likes_count: result.likes_count } : item));
      setSelectedPost((previous) => previous?.id === post.id ? { ...previous, liked_by_current_user: result.liked, likes_count: result.likes_count } : previous);
    } catch (requestError: unknown) {
      setPosts((previous) => previous.map((item) => item.id === post.id ? { ...item, liked_by_current_user: wasLiked, likes_count: Math.max(0, (item.likes_count ?? 0) + (wasLiked ? 1 : -1)) } : item));
      setSelectedPost((previous) => previous?.id === post.id ? { ...previous, liked_by_current_user: wasLiked, likes_count: Math.max(0, (previous.likes_count ?? 0) + (wasLiked ? 1 : -1)) } : previous);
      notify(requestError instanceof Error ? requestError.message : 'Unable to update your like.', 'error');
    } finally {
      setLikePending((previous) => { const next = new Set(previous); next.delete(key); return next; });
    }
  };

  const handleSendComment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedPost || !comment.trim()) return;
    setSendingComment(true);
    try {
      await discussionService.createReply(selectedPost.id, comment.trim());
      setComment('');
      notify(t('communityCommentCreated'), 'success');
      try { const detail = await discussionService.getPostDetail(selectedPost.id); setSelectedPost(detail); }
      catch (refreshError: unknown) { notify(refreshError instanceof Error ? refreshError.message : 'Unable to refresh comments.', 'error'); }
      await loadPosts();
    } catch (requestError: unknown) {
      notify(requestError instanceof Error ? requestError.message : 'Unable to add your comment.', 'error');
    } finally {
      setSendingComment(false);
    }
  };

  const handleDeletePost = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await discussionService.deletePost(deleteTarget.id);
      setPosts((previous) => previous.filter((post) => post.id !== deleteTarget.id));
      if (selectedPost?.id === deleteTarget.id) setSelectedPost(null);
      setDeleteTarget(null);
      await loadPosts();
      notify(t('communityPostDeleted'), 'success');
    } catch (requestError: unknown) {
      notify(requestError instanceof Error ? requestError.message : 'Unable to delete this post.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleShare = async (post: DiscussionPost) => {
    const url = `${window.location.origin}/farmer/discussion?post=${encodeURIComponent(String(post.id))}`;
    try {
      if (navigator.share) { await navigator.share({ title: post.title, text: post.content, url }); }
      else { await navigator.clipboard.writeText(url); notify(t('communityCopyLink'), 'success'); }
    } catch (shareError: any) {
      if (shareError?.name !== 'AbortError') notify('Unable to share this post.', 'error');
    }
  };

  const beginSearch = (event: React.FormEvent) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const isOwner = (post: DiscussionPost) => String(post.author_id) === String(user?.id);

  // ─────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────

  return (
    <AppShell
      title={t('navDiscussion')}
      subtitle="Farmer questions, field observations, and extension guidance shared across Chiro Kebele"
    >
      {/* ── Breadcrumb ──────────────────────────────────── */}
      <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
        <span>Community</span>
        <ChevronRight className="h-3 w-3 shrink-0" />
        <span className="font-semibold text-stone-900 dark:text-stone-100">Discussion Board</span>
      </nav>

      {/* ── Page title + segmented control + CTA ─────── */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100">
            {language === 'am' ? 'የማህበረሰብ ሰሌዳ' : 'Community Board'}
          </h1>
          <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
            {language === 'am'
              ? 'ጥያቄዎች፣ የሜዳ ምልከታዎች እና የኤክስቴንሽን መመሪያዎች'
              : 'Farmer questions, field observations, and extension guidance'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Segmented control */}
          <div className="flex items-center rounded-xl border border-stone-200 bg-white p-0.5 dark:border-stone-700 dark:bg-stone-900">
            <button
              type="button"
              onClick={() => { setMyPosts(false); setPage(1); }}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                !myPosts
                  ? 'bg-emerald-800 text-white shadow-sm'
                  : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              {t('communityHome')}
            </button>
            <button
              type="button"
              onClick={() => { setMyPosts(true); setPage(1); }}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                myPosts
                  ? 'bg-emerald-800 text-white shadow-sm'
                  : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800'
              }`}
            >
              <Sprout className="h-3.5 w-3.5" />
              {t('communityMyPosts')}
            </button>
          </div>

          {/* Share a Post */}
          <button
            type="button"
            onClick={openCreateComposer}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-600 active:scale-95"
          >
            <Camera className="h-3.5 w-3.5" />
            {language === 'am' ? '+ ልጥፍ ፍጠር' : '+ Share a Post'}
          </button>
        </div>
      </div>

      {/* ── 2-column grid ──────────────────────────────── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">

        {/* ════════════════════════════════════════════════
            LEFT — Main Feed  (lg:col-span-8)
        ════════════════════════════════════════════════ */}
        <main className="min-w-0 space-y-4 lg:col-span-8">

          {/* ── Composer card ─────────────────────────── */}
          <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:border-stone-800 dark:bg-[#121A16]">
            <button
              type="button"
              onClick={openCreateComposer}
              className="flex w-full items-center gap-3 px-5 py-4 text-left hover:bg-stone-50 dark:hover:bg-stone-900/60"
            >
              <Avatar name={user?.full_name || user?.name} verified={effectiveRole === 'extension_agent'} size="md" />
              <span className="min-w-0 flex-1 rounded-xl border border-stone-200 bg-stone-50 px-4 py-2.5 text-sm text-stone-400 dark:border-stone-700 dark:bg-stone-900">
                {language === 'am'
                  ? 'ምን እየሆነ ነው? ጥያቄ ይጠይቁ ወይም ምልከታ ይጋሩ…'
                  : 'What is happening in your field? Ask a question, share an observation, or post an update…'}
              </span>
            </button>

            {/* Category chip row */}
            <div className="flex items-center gap-1.5 overflow-x-auto border-t border-stone-100 px-5 py-2.5 dark:border-stone-800">
              <button
                type="button"
                onClick={() => { openCreateComposer(); }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50 dark:text-sky-300 dark:hover:bg-sky-950/30"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                {language === 'am' ? 'ጥያቄ ጠይቅ' : 'Ask Question'}
              </button>
              <button
                type="button"
                onClick={() => { openCreateComposer(); }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/30"
              >
                <Leaf className="h-3.5 w-3.5" />
                {language === 'am' ? 'የሜዳ ምልከታ' : 'Field Observation'}
              </button>
              {canCreatePostTypes && (
                <button
                  type="button"
                  onClick={() => { openCreateComposer(); }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950/30"
                >
                  <Bell className="h-3.5 w-3.5" />
                  {language === 'am' ? 'ማስታወቂያ' : 'Announcement'}
                </button>
              )}
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                {language === 'am' ? 'ፎቶ' : 'Attach Photo'}
              </button>
              {/* hidden file inputs kept accessible */}
              <input ref={imageInputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={handleImageChange} className="hidden" />
              <input ref={attachmentInputRef} type="file" accept="application/pdf,text/plain,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => { const next = event.target.files?.[0]; event.target.value = ''; if (next && next.size <= 20 * 1024 * 1024) setAttachmentFile(next); else if (next) notify(t('communityAttachmentSize'), 'warning'); }} className="hidden" />
            </div>
          </div>

          {/* ── Filter & search bar ───────────────────── */}
          <div className="rounded-2xl border border-stone-200 bg-white px-4 py-3 dark:border-stone-800 dark:bg-[#121A16]">
            <form onSubmit={beginSearch} className="flex flex-wrap gap-2">
              {/* Search */}
              <div className="relative min-w-[180px] flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={t('communitySearchPlaceholder')}
                  className="w-full rounded-full border border-stone-200 bg-stone-50 py-2 pl-9 pr-3 text-sm dark:border-stone-700 dark:bg-stone-900"
                />
              </div>
              <button type="submit" className="rounded-full bg-emerald-800 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
                {t('search')}
              </button>
              {/* Priority dropdown */}
              <select
                aria-label={t('communityAllPriorities')}
                value={priority}
                onChange={(e) => { setPriority(e.target.value); setPage(1); }}
                className="rounded-full border border-stone-200 bg-white px-3 py-2 text-xs dark:border-stone-700 dark:bg-stone-900"
              >
                <option value="">Priority: All</option>
                <option value="normal">{t('communityNormal')}</option>
                <option value="important">{t('communityImportant')}</option>
                <option value="urgent">{t('communityUrgent')}</option>
              </select>
            </form>

            {/* Topic pills */}
            <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
              {[
                { value: '',             label: language === 'am' ? 'ሁሉም' : 'All topics' },
                { value: 'question',     label: t('communityQuestions') },
                { value: 'advisory',     label: t('communityAdvisories') },
                { value: 'announcement', label: t('communityAnnouncements') },
                { value: 'alert',        label: t('communityAlerts') },
              ].map((pill) => (
                <button
                  key={pill.value}
                  type="button"
                  onClick={() => { setPostType(pill.value); setPage(1); }}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-[11px] font-semibold transition-colors ${
                    postType === pill.value
                      ? 'bg-emerald-800 text-white'
                      : 'border border-stone-200 bg-white text-stone-600 hover:border-emerald-300 hover:bg-emerald-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          {/* ── Feed ──────────────────────────────────── */}
          {loading ? (
            <div className="space-y-4">
              <PostSkeleton />
              <PostSkeleton />
              <PostSkeleton />
            </div>
          ) : error ? (
            <ErrorState title={t('communityLoadError')} message={error} onRetry={loadPosts} />
          ) : posts.length === 0 ? (
            <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-stone-300 bg-white px-6 py-16 text-center dark:border-stone-700 dark:bg-[#121A16]">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 dark:bg-emerald-950/30">
                <Sprout className="h-7 w-7 text-emerald-700 dark:text-emerald-400" />
              </div>
              <div>
                <p className="text-sm font-bold text-stone-900 dark:text-stone-100">
                  {language === 'am' ? 'ምንም ልጥፍ የለም' : 'No posts yet'}
                </p>
                <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                  {language === 'am'
                    ? 'ማህበረሰቡን ለመጀመር ልጥፍ ያጋሩ።'
                    : 'Start the conversation by sharing a field observation or question.'}
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateComposer}
                className="rounded-xl bg-emerald-700 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-600"
              >
                {t('communityCreatePost')}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {posts.map((post) => {
                const typeMeta = TYPE_META[post.post_type ?? ''] ?? TYPE_META['question'];
                return (
                  <article
                    key={String(post.id)}
                    className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm transition-shadow hover:shadow-md dark:border-stone-800 dark:bg-[#121A16]"
                  >
                    {/* Card header */}
                    <div className="flex items-start gap-3 px-5 pt-4 pb-3">
                      <Avatar
                        name={post.author_name}
                        verified={post.author_verified}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-bold text-stone-900 dark:text-stone-100 truncate">
                            {post.author_name || t('communityMember')}
                          </span>
                          {post.author_verified ? (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                              <BadgeCheck className="h-3 w-3" />
                              {language === 'am' ? 'ኤክስቴንሽን ባለሙያ ✓' : 'Extension Agent ✓'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-600 dark:bg-stone-800 dark:text-stone-300">
                              {language === 'am' ? 'አርሶ አደር' : post.woreda ? `Farmer • ${post.woreda}` : 'Farmer'}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-stone-400 dark:text-stone-500">
                          <span>{relativeTime(post.created_at)}</span>
                          {(post.region || post.woreda) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <MapPin className="h-2.5 w-2.5 shrink-0" />
                              <span>{[post.woreda, post.region].filter(Boolean).join(', ')}</span>
                            </>
                          )}
                        </div>
                      </div>
                      {/* Right badges */}
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <TypeBadge type={post.post_type} />
                        <PriorityBadge priority={post.priority} />
                      </div>
                      {/* Owner menu */}
                      {isOwner(post) && (
                        <div className="group relative ml-1 shrink-0">
                          <button
                            type="button"
                            aria-label={t('communityPostOptions')}
                            className="rounded-full p-1.5 text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                          <div className="invisible absolute right-0 top-8 z-10 w-36 rounded-xl border border-stone-200 bg-white p-1 opacity-0 shadow-lg group-focus-within:visible group-hover:visible group-focus-within:opacity-100 group-hover:opacity-100 dark:border-stone-700 dark:bg-stone-900">
                            <button type="button" onClick={() => openEditComposer(post)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-stone-100 dark:hover:bg-stone-800">
                              <Pencil className="h-3.5 w-3.5" />{t('communityEdit')}
                            </button>
                            <button type="button" onClick={() => setDeleteTarget(post)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/30">
                              <Trash2 className="h-3.5 w-3.5" />{t('communityDelete')}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Card body */}
                    <button
                      type="button"
                      onClick={() => void openPost(post)}
                      className="block w-full px-5 pb-3 text-left"
                    >
                      <h2 className="text-[15px] font-bold leading-snug text-stone-900 dark:text-stone-100">
                        {post.title}
                      </h2>
                      <p className="mt-1.5 line-clamp-4 text-[15px] leading-relaxed text-stone-700 dark:text-stone-300">
                        {post.content}
                      </p>
                    </button>

                    {/* Image */}
                    {post.image_url && (
                      <button
                        type="button"
                        onClick={() => void openPost(post)}
                        className="mx-4 mb-3 block overflow-hidden rounded-xl border border-stone-200 bg-stone-100 dark:border-stone-700 dark:bg-stone-900"
                      >
                        <AuthorizedPostImage
                          imageUrl={post.image_url}
                          alt={t('communityImageAlt')}
                          className="max-h-72 w-full object-cover"
                        />
                      </button>
                    )}

                    {/* Attachment */}
                    {post.attachment && <PostAttachment attachment={post.attachment} />}

                    {/* Engagement counts */}
                    <div className="flex items-center justify-between px-5 py-1.5 text-[11px] text-stone-400 dark:text-stone-500">
                      <span>{post.likes_count ?? 0} {language === 'am' ? 'ይወደዳሉ' : 'Likes'} · {post.replies_count ?? 0} {language === 'am' ? 'አስተያየቶች' : 'Comments'}</span>
                      {post.liked_by_current_user && (
                        <span className="text-rose-500">♥</span>
                      )}
                    </div>

                    {/* Divider */}
                    <div className="mx-4 border-t border-stone-100 dark:border-stone-800" />

                    {/* Action row */}
                    <div className="grid grid-cols-3 px-2 py-1">
                      <button
                        type="button"
                        disabled={likePending.has(String(post.id))}
                        onClick={() => void handleLike(post)}
                        className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold transition-colors hover:bg-stone-100 disabled:opacity-50 dark:hover:bg-stone-800 ${
                          post.liked_by_current_user
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-stone-600 dark:text-stone-300'
                        }`}
                      >
                        <Heart className={`h-4 w-4 ${post.liked_by_current_user ? 'fill-current' : ''}`} />
                        <span className="hidden sm:inline">{post.liked_by_current_user ? t('communityUnlike') : t('communityLike')}</span>
                        <span className="sm:hidden">{post.likes_count ?? 0}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void openPost(post)}
                        className="flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold text-stone-600 transition-colors hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span className="hidden sm:inline">{t('communityComment')}</span>
                        <span className="sm:hidden">{post.replies_count ?? 0}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleShare(post)}
                        className="flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold text-stone-600 transition-colors hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
                      >
                        <Share2 className="h-4 w-4" />
                        <span className="hidden sm:inline">{t('communityShare')}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          {!loading && !error && totalPages > 1 && (
            <div className="flex items-center justify-between rounded-2xl border border-stone-200 bg-white px-4 py-3 dark:border-stone-800 dark:bg-[#121A16]">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((v) => Math.max(1, v - 1))}
                className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-medium disabled:opacity-40 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <ChevronLeft className="h-4 w-4" />
                {t('back')}
              </button>
              <span className="text-xs text-stone-500">
                {t('communityPage')} {page} {t('communityOf')} {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((v) => v + 1)}
                className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-medium disabled:opacity-40 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                {t('communityNext')}
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </main>

        {/* ════════════════════════════════════════════════
            RIGHT — Sidebar  (lg:col-span-4)
        ════════════════════════════════════════════════ */}
        <aside className="space-y-4 lg:col-span-4">
          <div className="lg:sticky lg:top-5 space-y-4">

            {/* Active Discussions */}
            <section className="rounded-2xl border border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-[#121A16]">
              <h2 className="flex items-center gap-2 text-sm font-bold text-stone-900 dark:text-stone-100">
                <Zap className="h-4 w-4 text-amber-500" />
                {t('communityActiveDiscussions')}
              </h2>
              {loading ? (
                <div className="mt-3 space-y-2 animate-pulse">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-10 rounded-lg bg-stone-100 dark:bg-stone-800" />
                  ))}
                </div>
              ) : activeDiscussions.length === 0 ? (
                <p className="mt-3 text-xs text-stone-500">{t('communityNoPosts')}</p>
              ) : (
                <ul className="mt-3 space-y-1">
                  {activeDiscussions.map((post) => {
                    const meta = TYPE_META[post.post_type ?? ''] ?? TYPE_META['question'];
                    return (
                      <li key={String(post.id)}>
                        <button
                          type="button"
                          onClick={() => void openPost(post)}
                          className="group flex w-full items-start gap-3 rounded-xl p-2.5 text-left hover:bg-stone-50 dark:hover:bg-stone-800/60"
                        >
                          <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] ${meta.color}`}>
                            {meta.icon}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="line-clamp-2 text-xs font-semibold text-stone-800 group-hover:text-emerald-800 dark:text-stone-200 dark:group-hover:text-emerald-300">
                              {post.title}
                            </p>
                            <p className="mt-0.5 flex items-center gap-2 text-[10px] text-stone-400">
                              <span className="inline-flex items-center gap-0.5">
                                <Heart className="h-2.5 w-2.5" />{post.likes_count ?? 0}
                              </span>
                              <span className="inline-flex items-center gap-0.5">
                                <MessageCircle className="h-2.5 w-2.5" />{post.replies_count ?? 0}
                              </span>
                            </p>
                          </div>
                          <Eye className="h-3.5 w-3.5 shrink-0 text-stone-300 group-hover:text-emerald-600" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Verified Extension Agents */}
            {activeAgents.length > 0 && (
              <section className="rounded-2xl border border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-[#121A16]">
                <h2 className="flex items-center gap-2 text-sm font-bold text-stone-900 dark:text-stone-100">
                  <BadgeCheck className="h-4 w-4 text-emerald-700" />
                  {t('communityVerifiedAgents')}
                </h2>
                <ul className="mt-3 space-y-3">
                  {activeAgents.slice(0, 5).map((post) => (
                    <li key={`${post.author_id}-${post.id}`} className="flex items-center gap-2.5">
                      <Avatar name={post.author_name} verified size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-stone-800 dark:text-stone-200">
                          {post.author_name}
                        </p>
                        <p className="flex items-center gap-0.5 text-[10px] text-stone-400">
                          <MapPin className="h-2.5 w-2.5" />
                          {post.region || 'Extension Agent'}
                        </p>
                      </div>
                      <BadgeCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Community Guidelines */}
            <section className="rounded-2xl border border-emerald-100 bg-emerald-50 p-5 dark:border-emerald-900/60 dark:bg-emerald-950/20">
              <h2 className="flex items-center gap-2 text-sm font-bold text-emerald-900 dark:text-emerald-100">
                <BookOpen className="h-4 w-4" />
                {language === 'am' ? 'የማህበረሰብ መመሪያዎች' : 'Community Guidelines & Tips'}
              </h2>
              <ul className="mt-3 space-y-2.5">
                {[
                  { icon: <Camera className="h-3.5 w-3.5 shrink-0" />, en: 'Add clear leaf photos in natural daylight', am: 'ፎቶ በቀን ብርሃን ያንሱ' },
                  { icon: <MapPin className="h-3.5 w-3.5 shrink-0" />, en: 'Mention your Gott / sub-village name',    am: 'የጎጥ/ቀበሌ ስም ይጥቀሱ' },
                  { icon: <Zap className="h-3.5 w-3.5 shrink-0" />,    en: 'Tag urgent outbreak observations',        am: 'አስቸኳይ ምልከታዎችን ይለጥፉ' },
                  { icon: <Users className="h-3.5 w-3.5 shrink-0" />,  en: 'Respect your fellow farmers and agents',  am: 'አርሶ አደሮችን እና ባለሙያዎችን ያክብሩ' },
                ].map((tip) => (
                  <li key={tip.en} className="flex items-start gap-2.5 text-xs text-emerald-800 dark:text-emerald-200">
                    <span className="mt-0.5 text-emerald-600">{tip.icon}</span>
                    {language === 'am' ? tip.am : tip.en}
                  </li>
                ))}
              </ul>
            </section>

          </div>
        </aside>
      </div>

      {/* ══════════════════════════════════════════════════════
          Post detail slide-over panel
      ══════════════════════════════════════════════════════ */}
      {selectedPost && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-sm"
          onClick={() => setSelectedPost(null)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={selectedPost.title}
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-xl flex-col overflow-hidden bg-white shadow-2xl dark:bg-[#121A16]"
          >
            {/* Header */}
            <header className="flex shrink-0 items-start justify-between gap-4 border-b border-stone-200 px-5 py-4 dark:border-stone-800">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <TypeBadge type={selectedPost.post_type} />
                  <PriorityBadge priority={selectedPost.priority} />
                  <span className="text-[11px] text-stone-400">{relativeTime(selectedPost.created_at)}</span>
                </div>
                <h2 className="mt-1.5 text-base font-bold text-stone-900 dark:text-stone-100">
                  {selectedPost.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPost(null)}
                aria-label={t('cancel')}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            {detailLoading ? (
              <div className="p-5"><LoadingSkeleton rows={4} /></div>
            ) : (
              <>
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <div className="p-5">
                    {/* Author row */}
                    <div className="mb-4 flex items-center gap-3">
                      <Avatar name={selectedPost.author_name} verified={selectedPost.author_verified} size="md" />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-stone-900 dark:text-stone-100">
                          {selectedPost.author_name}
                        </p>
                        <p className="flex items-center gap-1 text-[11px] text-stone-400">
                          {selectedPost.author_verified
                            ? <><BadgeCheck className="h-3 w-3 text-emerald-600" /> Extension Agent</>
                            : selectedPost.author_role ?? t('communityMember')}
                          {selectedPost.region && (
                            <><span aria-hidden="true">·</span>{selectedPost.region}</>
                          )}
                        </p>
                      </div>
                    </div>

                    {/* Content */}
                    <p className="whitespace-pre-line text-[15px] leading-relaxed text-stone-700 dark:text-stone-300">
                      {selectedPost.content}
                    </p>

                    {/* Image */}
                    {selectedPost.image_url && (
                      <div className="mt-4 overflow-hidden rounded-xl border border-stone-200 dark:border-stone-700">
                        <AuthorizedPostImage
                          imageUrl={selectedPost.image_url}
                          alt={t('communityImageAlt')}
                          className="max-h-96 w-full bg-stone-100 object-contain dark:bg-stone-900"
                        />
                      </div>
                    )}
                    {selectedPost.attachment && <PostAttachment attachment={selectedPost.attachment} />}

                    {/* Comments */}
                    <div className="mt-6 border-t border-stone-200 pt-5 dark:border-stone-800">
                      <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                        {language === 'am' ? 'አስተያየቶች' : 'Comments'} ({selectedPost.replies?.length ?? selectedPost.replies_count ?? 0})
                      </h3>
                      {selectedPost.replies?.length ? (
                        <ul className="mt-4 space-y-3">
                          {selectedPost.replies.map((reply) => (
                            <li key={String(reply.id)} className="flex gap-2.5">
                              <Avatar name={reply.author_name} size="sm" />
                              <div className="min-w-0 flex-1 rounded-2xl bg-stone-50 px-4 py-3 dark:bg-stone-900">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-bold text-stone-800 dark:text-stone-200">
                                    {reply.author_name || t('communityMember')}
                                  </span>
                                  {reply.author_role === 'extension_agent' && (
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                                      <BadgeCheck className="h-2.5 w-2.5" /> Agent
                                    </span>
                                  )}
                                  <span className="text-[10px] text-stone-400">{relativeTime(reply.created_at)}</span>
                                </div>
                                <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-stone-700 dark:text-stone-300">
                                  {reply.content}
                                </p>
                              </div>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-3 text-xs text-stone-400 dark:text-stone-500">
                          {t('communityNoComments')}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Comment composer */}
                <form
                  onSubmit={handleSendComment}
                  className="flex shrink-0 items-end gap-2 border-t border-stone-200 p-4 dark:border-stone-800"
                >
                  <Avatar name={user?.full_name || user?.name} size="sm" />
                  <input
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder={t('communityWriteComment')}
                    maxLength={10000}
                    className="min-w-0 flex-1 rounded-xl border border-stone-200 bg-stone-50 px-4 py-2.5 text-sm dark:border-stone-700 dark:bg-stone-900"
                  />
                  <button
                    type="submit"
                    disabled={sendingComment || !comment.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {sendingComment
                      ? <Loader2 className="h-4 w-4 animate-spin" />
                      : <Send className="h-4 w-4" />}
                    <span className="hidden sm:inline">{t('communitySend')}</span>
                  </button>
                </form>
              </>
            )}
          </section>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════
          Composer modal
      ══════════════════════════════════════════════════════ */}
      {composerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="community-composer-title"
        >
          <section className="my-auto w-full max-w-xl rounded-2xl bg-white p-5 shadow-2xl dark:bg-[#121A16] sm:p-6">
            <header className="mb-4 flex items-center justify-between border-b border-stone-200 pb-3 dark:border-stone-800">
              <h2 id="community-composer-title" className="text-base font-bold text-stone-900 dark:text-stone-100">
                {editingPost ? t('communityEdit') : (language === 'am' ? 'ልጥፍ ፍጠር' : 'Share a Post')}
              </h2>
              <button
                type="button"
                onClick={clearComposer}
                aria-label={t('cancel')}
                className="flex h-8 w-8 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <form onSubmit={handlePublish} className="space-y-4">
              {/* Author row */}
              <div className="flex items-center gap-3">
                <Avatar name={user?.full_name || user?.name} verified={effectiveRole === 'extension_agent'} size="md" />
                <div>
                  <p className="text-sm font-bold text-stone-900 dark:text-stone-100">
                    {user?.full_name || user?.name}
                  </p>
                  <p className="text-[11px] text-stone-400">
                    {effectiveRole === 'extension_agent'
                      ? (language === 'am' ? 'ኤክስቴንሽን ባለሙያ' : 'Extension Agent')
                      : (language === 'am' ? 'አርሶ አደር' : 'Farmer')}
                  </p>
                </div>
              </div>

              {/* Title */}
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={200}
                placeholder={t('communityTitlePlaceholder')}
                className="w-full rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm dark:border-stone-700 dark:bg-stone-900"
              />

              {/* Type + priority selects (agent/admin only) */}
              {!editingPost && canCreatePostTypes && (
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as typeof newType)}
                    className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
                  >
                    {effectiveRole === 'admin' && <option value="question">{t('communityQuestions')}</option>}
                    <option value="advisory">{t('communityAdvisories')}</option>
                    <option value="announcement">{t('communityAnnouncements')}</option>
                    <option value="alert">{t('communityAlerts')}</option>
                  </select>
                  <select
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value as typeof newPriority)}
                    className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
                  >
                    <option value="normal">{t('communityNormal')}</option>
                    <option value="important">{t('communityImportant')}</option>
                    <option value="urgent">{t('communityUrgent')}</option>
                  </select>
                </div>
              )}

              {/* Content */}
              <textarea
                required
                value={content}
                onChange={(e) => setContent(e.target.value)}
                maxLength={10000}
                rows={6}
                placeholder={
                  language === 'am'
                    ? 'ምን እየሆነ ነው? ጥያቄ ይጠይቁ ወይም ምልከታ ያጋሩ…'
                    : 'What is happening in your field? Ask a question, share an observation, or post an update…'
                }
                className="w-full resize-y rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-3 text-[15px] leading-relaxed dark:border-stone-700 dark:bg-stone-900"
              />

              {/* Image preview */}
              {imagePreview && (
                <div className="relative overflow-hidden rounded-xl border border-stone-200 dark:border-stone-800">
                  <img
                    src={imagePreview}
                    alt={t('communityImageLabel')}
                    className="max-h-60 w-full bg-stone-100 object-contain dark:bg-stone-900"
                  />
                  <button
                    type="button"
                    onClick={() => { setImageFile(null); setImagePreview(null); setRemoveCurrentImage(Boolean(editingPost?.image_path)); }}
                    className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white"
                    aria-label={t('communityRemoveImage')}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              {removeCurrentImage && !imagePreview && (
                <p className="text-xs text-stone-500">{t('communityRemoveImage')}</p>
              )}

              {/* Attachment pill */}
              {attachmentFile && (
                <div className="flex items-center gap-2 rounded-lg bg-stone-50 p-2.5 text-xs dark:bg-stone-900">
                  <span className="min-w-0 flex-1 truncate">{attachmentFile.name}</span>
                  <button type="button" onClick={() => setAttachmentFile(null)} className="shrink-0 underline">{t('cancel')}</button>
                </div>
              )}

              {/* Media attach row */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 px-4 py-3 dark:border-stone-800">
                <span className="text-xs font-semibold text-stone-500 dark:text-stone-400">{t('communityAddToPost')}</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                  >
                    <ImageIcon className="h-4 w-4" />{t('communityImage')}
                  </button>
                  <button
                    type="button"
                    onClick={() => attachmentInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                  >
                    {t('communityDocument')}
                  </button>
                </div>
              </div>

              {/* Footer */}
              <footer className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={clearComposer}
                  className="rounded-xl bg-stone-100 px-5 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={publishing || !content.trim()}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-800 px-6 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {publishing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {publishing ? t('communityPublishing') : t('communityPublish')}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}

      {/* Delete confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('communityDelete')}
        description={t('communityDeleteConfirm')}
        confirmLabel={t('communityDelete')}
        cancelLabel={t('cancel')}
        variant="danger"
        loading={deleting}
        onConfirm={handleDeletePost}
        onCancel={() => setDeleteTarget(null)}
      />
    </AppShell>
  );
};
