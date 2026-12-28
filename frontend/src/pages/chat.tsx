import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  ChevronDown,
  MessageSquarePlus,
  Check,
  Copy,
  FileCheck,
  FileText,
  Folder,
  Globe,
  Lock,
  PanelLeft,
  Plus,
  RotateCcw,
  Snowflake,
} from 'lucide-react';
import { AICitation } from '../components/AICitation';
import AetherMark from '../components/AetherMark';
import AnswerSources from '../components/AnswerSources';
import AnswerSteps from '../components/AnswerSteps';
import ChatMenu from '../components/ChatMenu';
import ChatWelcome from '../components/ChatWelcome';
import SoundToggle from '../components/SoundToggle';
import ThemeToggle from '../components/ThemeToggle';
import { useChatOrganizer } from '../hooks/useChatOrganizer';
import EvidenceInspector from '../components/EvidenceInspector';
import { Markdown } from '../components/Markdown';
import {
  Message,
  MessageActions,
  MessageAvatar,
  MessageContent,
} from '../components/Message';
import Modal from '../components/Modal';
import PromptComposer, { type PromptComposerItem } from '../components/PromptComposer';
import SourcePreviewPanel from '../components/SourcePreviewPanel';
import UploadPanel from '../components/UploadPanel';
import ListenButton from '../components/ListenButton';
import { useToast } from '../components/Toast';
import { useReadAloud } from '../hooks/useReadAloud';
import { useSpokenHighlight } from '../hooks/useSpokenHighlight';
import LiveVoiceOverlay from '../components/voice/LiveVoiceOverlay';
import type { LiveAskFn, LiveAskResult } from '../hooks/useLiveVoice';
import type { WorkspaceContextValue } from '../layouts/AppLayout';
import { ask, ChatError, getConversation } from '../services/chatService';
import { listCollections } from '../services/collectionService';
import { getDocument, isViewableDocument, listDocuments } from '../services/documentService';
import { session } from '../services/session';
import { playSound } from '../services/sounds';
import type { ChatAnswer, ChatSource, Collection, ConversationMessage, Document } from '../types';

const QUESTION_MAX = 4000;
const SCOPE_WARNING = 'Select Private Docs, Public Knowledge, or @mention a document to ask.';

/** Extra hooks used when a question comes from the live voice screen. */
interface LiveHooks {
  onToken?: (chunk: string) => void;
  signal?: AbortSignal;
  onSettled?: (result: LiveAskResult) => void;
}

interface Turn {
  id: string;
  question: string;
  text: string;
  answer: ChatAnswer | null;
  error: string | null;
  pending: boolean;
  status?: string;
  createdAt: string;
  elapsedSeconds?: number;
}

function getSourceBadge(answer: ChatAnswer | null): { label: string; variant: 'documents' | 'general' } | null {
  if (answer?.answer_source === 'documents') {
    return { label: 'From your documents', variant: 'documents' };
  }
  if (answer?.answer_source === 'general') {
    return { label: 'General answer · not from your documents', variant: 'general' };
  }
  return null;
}

function mapMessagesToTurns(messages: ConversationMessage[]): Turn[] {
  const turns: Turn[] = [];
  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    if (msg.role !== 'user') continue;
    const next = messages[i + 1];
    const reply = next && next.role === 'assistant' ? next : null;
    if (reply) i += 1;
    turns.push({
      id: msg.id,
      question: msg.content,
      text: reply?.content ?? '',
      answer: reply
        ? {
            conversation_id: msg.conversation_id,
            message_id: reply.id,
            answer: reply.content,
            sources: reply.sources ?? [],
            insufficient: reply.insufficient,
            uncertain: reply.uncertain,
            uncertain_reason: reply.uncertain_reason,
            injection_detected: reply.injection_detected,
            comparison: reply.comparison,
            answer_source: reply.answer_source,
            timings_ms: reply.timings_ms,
          }
        : null,
      error: null,
      pending: false,
      createdAt: msg.created_at,
    });
  }
  return turns;
}

export default function ChatPage() {
  const user = session?.user ?? null;
  const outlet = useOutletContext<WorkspaceContextValue | null>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();

  const conversationParam = searchParams.get('c');
  const newParam = searchParams.get('new');

  const [conversationId, setConversationId] = useState<string | null>(conversationParam);
  const [title, setTitle] = useState('New chat');
  const { titles } = useChatOrganizer(user?.id);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);

  const [docs, setDocs] = useState<Document[]>([]);
  const [docsLoaded, setDocsLoaded] = useState(false);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>('');
  const [lockedCollectionName, setLockedCollectionName] = useState<string | null>(null);
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([]);
  const [privateMenuOpen, setPrivateMenuOpen] = useState(false);
  const [filesMenuOpen, setFilesMenuOpen] = useState(false);
  const privateMenuRef = useRef<HTMLDivElement>(null);
  const filesMenuRef = useRef<HTMLDivElement>(null);
  const initialAskDoc = (location.state as { askDoc?: string } | null)?.askDoc;
  const [input, setInput] = useState(() => (initialAskDoc ? `@${initialAskDoc} ` : ''));
  const [includePrivate, setIncludePrivate] = useState(true);
  const [includePublic, setIncludePublic] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [inspectorSource, setInspectorSource] = useState<ChatSource | null>(null);
  const [fallbackInspectorDoc, setFallbackInspectorDoc] = useState<Document | null>(null);
  // Side panel that opens the cited file and highlights the passage.
  const [preview, setPreview] = useState<{
    sources: ChatSource[];
    marker: number | null;
    claimText?: string | null;
  } | null>(null);
  const [previewWidth, setPreviewWidth] = useState(0);
  const openPreview = useCallback(
    (sources: ChatSource[], marker: number | null = null, claimText: string | null = null) => {
      if (sources.length) setPreview({ sources, marker: marker ?? sources[0].marker, claimText });
    },
    [],
  );
  const closePreview = useCallback(() => setPreview(null), []);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [scopeWarning, setScopeWarning] = useState<string | null>(null);
  const [liveOpen, setLiveOpen] = useState(false);

  const toast = useToast();
  const reader = useReadAloud(() => toast.error('Could not read the answer', 'The voice is not available right now. Please try again later.'));
  useSpokenHighlight(reader.readingId && `[data-answer="${reader.readingId}"] .answer__body`, reader.sentence);

  // Reading stops when another chat is opened or live voice starts, so two voices never mix.
  const stopReading = reader.stop;
  useEffect(() => stopReading(), [conversationParam, newParam, liveOpen, stopReading]);

  const abortRef = useRef<AbortController | null>(null);
  const isStreamingRef = useRef(false);
  const streamEndRef = useRef<HTMLDivElement>(null);
  const conversationIdRef = useRef<string | null>(conversationId);
  const turnsLengthRef = useRef<number>(turns.length);
  conversationIdRef.current = conversationId;
  turnsLengthRef.current = turns.length;

  useEffect(() => {
    const askDoc = (location.state as { askDoc?: string } | null)?.askDoc;
    if (askDoc) {
      setInput(`@${askDoc} `);
    }
  }, [location.state]);

  useEffect(() => {
    listDocuments()
      .then(setDocs)
      .catch(() => setDocs([]))
      .finally(() => setDocsLoaded(true));
    listCollections()
      .then(setCollections)
      .catch(() => setCollections([]));
  }, []);

  useEffect(() => {
    if (!privateMenuOpen && !filesMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (privateMenuOpen && privateMenuRef.current && !privateMenuRef.current.contains(target)) {
        setPrivateMenuOpen(false);
      }
      if (filesMenuOpen && filesMenuRef.current && !filesMenuRef.current.contains(target)) {
        setFilesMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPrivateMenuOpen(false);
        setFilesMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [privateMenuOpen, filesMenuOpen]);

  const matchedInspectorDoc = useMemo(
    () => (inspectorSource ? docs.find((d) => d.id === inspectorSource.document_id) ?? null : null),
    [docs, inspectorSource],
  );

  useEffect(() => {
    if (!inspectorSource || matchedInspectorDoc) {
      setFallbackInspectorDoc(null);
      return;
    }
    let cancelled = false;
    getDocument(inspectorSource.document_id)
      .then((fetched) => {
        if (!cancelled) setFallbackInspectorDoc(fetched);
      })
      .catch(() => {
        if (!cancelled) setFallbackInspectorDoc(null);
      });
    return () => {
      cancelled = true;
    };
  }, [inspectorSource, matchedInspectorDoc]);

  const inspectorDoc = matchedInspectorDoc ?? fallbackInspectorDoc;
  const canOpenInspectorDoc = Boolean(
    inspectorDoc &&
      (inspectorDoc.is_owner || inspectorDoc.visibility === 'public') &&
      isViewableDocument(inspectorDoc),
  );

  useEffect(() => {
    if (newParam && !conversationParam) {
      abortRef.current?.abort();
      setLoadingThread(false);
      setConversationId(null);
      setTitle('New chat');
      setTurns([]);
      setPreview(null);
      setSelectedCollectionId('');
      setLockedCollectionName(null);
      setSelectedDocumentIds([]);
      setIncludePrivate(true);
      setIncludePublic(true);
      setPrivateMenuOpen(false);
      setFilesMenuOpen(false);
      return;
    }
    if (!conversationParam) {
      setLoadingThread(false);
      setConversationId(null);
      setTitle('New chat');
      setTurns([]);
      setPreview(null);
      setSelectedCollectionId('');
      setLockedCollectionName(null);
      setSelectedDocumentIds([]);
      setIncludePrivate(true);
      setIncludePublic(true);
      setPrivateMenuOpen(false);
      setFilesMenuOpen(false);
      return;
    }
    if (conversationParam === conversationIdRef.current && turnsLengthRef.current > 0) {
      setLoadingThread(false);
      return;
    }
    // Another chat was opened: its sources are different, so close the old file.
    setPreview(null);
    setPrivateMenuOpen(false);
    setFilesMenuOpen(false);
    let cancelled = false;
    setLoadingThread(true);
    getConversation(conversationParam)
      .then((detail) => {
        if (cancelled) return;
        setConversationId(detail.id);
        setTitle(detail.title);
        setTurns(mapMessagesToTurns(detail.messages));
        const restoredCollectionId = detail.collection_id ?? '';
        setSelectedCollectionId(restoredCollectionId);
        setLockedCollectionName(detail.collection_name ?? null);
        setSelectedDocumentIds([]);
        if (restoredCollectionId) {
          setIncludePrivate(true);
          setIncludePublic(false);
        }
      })
      .catch(() => {
        if (!cancelled) setTurns([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingThread(false);
      });
    return () => {
      cancelled = true;
    };
  }, [conversationParam, newParam]);

  const lastTurnText = turns[turns.length - 1]?.text;
  useEffect(() => {
    streamEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [turns.length, lastTurnText]);

  const isCollectionLocked = Boolean(conversationId || turns.length > 0);
  const isLockedToCollection = isCollectionLocked && Boolean(selectedCollectionId);

  const indexedDocs = useMemo(() => docs.filter((d) => d.status === 'indexed'), [docs]);

  const indexedPrivateCountByCollection = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of indexedDocs) {
      if (d.visibility === 'private' && d.collection_id) {
        counts.set(d.collection_id, (counts.get(d.collection_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [indexedDocs]);

  const nonEmptyCollections = useMemo(
    () =>
      collections
        .filter((c) => c.id != null && c.id !== '')
        .map((c) => ({
          ...c,
          indexedCount: docsLoaded
            ? (indexedPrivateCountByCollection.get(c.id) ?? 0)
            : c.document_count,
        }))
        .filter((c) => c.indexedCount > 0),
    [collections, docsLoaded, indexedPrivateCountByCollection],
  );

  const selectedCollection = useMemo(
    () => collections.find((c) => c.id === selectedCollectionId) ?? null,
    [collections, selectedCollectionId],
  );
  const selectedCollectionName = selectedCollection?.name ?? lockedCollectionName ?? 'Collection';

  const scopedCollectionDocs = useMemo(() => {
    if (!selectedCollectionId) return [];
    return indexedDocs.filter((d) => {
      if (d.collection_id !== selectedCollectionId) return false;
      return (
        (d.visibility === 'private' && includePrivate) ||
        (d.visibility === 'public' && includePublic)
      );
    });
  }, [indexedDocs, includePrivate, includePublic, selectedCollectionId]);

  useEffect(() => {
    if (selectedDocumentIds.length === 0) return;
    const validIds = new Set(scopedCollectionDocs.map((d) => d.id));
    setSelectedDocumentIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [scopedCollectionDocs, selectedDocumentIds.length]);

  const filesChipLabel = useMemo(() => {
    if (selectedDocumentIds.length === 0) {
      return `All files (${scopedCollectionDocs.length})`;
    }
    if (selectedDocumentIds.length === 1) {
      return (
        scopedCollectionDocs.find((d) => d.id === selectedDocumentIds[0])?.filename ??
        indexedDocs.find((d) => d.id === selectedDocumentIds[0])?.filename ??
        '1 file'
      );
    }
    return `${selectedDocumentIds.length} files`;
  }, [indexedDocs, scopedCollectionDocs, selectedDocumentIds]);

  const composerScopeLabel = useMemo(() => {
    if (selectedCollectionId) {
      const filesPart =
        selectedDocumentIds.length > 0
          ? `${selectedDocumentIds.length} ${selectedDocumentIds.length === 1 ? 'file' : 'files'}`
          : 'All files';
      const colPart = `${selectedCollectionName} · ${filesPart}`;
      return includePublic ? `${colPart} + Public` : colPart;
    }
    if (includePrivate && includePublic) return 'Private + Public';
    if (includePrivate) return 'Private only';
    if (includePublic) return 'Public only';
    return 'Select a scope';
  }, [includePrivate, includePublic, selectedCollectionId, selectedCollectionName, selectedDocumentIds.length]);
  const mentionItems = useMemo<PromptComposerItem[]>(
    () =>
      indexedDocs.map((d) => ({
        value: d.id,
        label: d.filename,
        description: d.visibility === 'public' ? 'Public' : 'Private',
        icon: <FileText size={12} />,
      })),
    [indexedDocs],
  );
  const commandItems = useMemo<PromptComposerItem[]>(
    () => [
      { value: 'summarize', label: 'summarize', description: 'Summarize key points from a document' },
      { value: 'compare', label: 'compare', description: 'Compare two indexed documents' },
    ],
    [],
  );
  const latestSourcesTurn = useMemo(() => {
    for (let i = turns.length - 1; i >= 0; i -= 1) {
      if (turns[i].answer?.sources?.length) {
        return {
          id: turns[i].id,
          question: turns[i].question,
          sources: turns[i].answer!.sources,
        };
      }
    }
    return null;
  }, [turns]);
  const latestSources = latestSourcesTurn?.sources ?? [];

  const sendQuestion = useCallback(
    async (rawQuestion: string, live?: LiveHooks): Promise<boolean> => {
      const question = rawQuestion.trim();
      if (!question) return false;
      const lowerQuestion = question.toLowerCase();
      const hasDocMention = indexedDocs.some((d) =>
        lowerQuestion.includes(`@${d.filename.toLowerCase()}`),
      );
      if (!includePrivate && !includePublic && !hasDocMention) {
        setScopeWarning(SCOPE_WARNING);
        playSound('error');
        return false;
      }
      if (isStreamingRef.current) return false;
      setScopeWarning(null);
      setPrivateMenuOpen(false);
      setFilesMenuOpen(false);

      isStreamingRef.current = true;
      stopReading();
      if (!live) playSound('send');
      const turnId = crypto.randomUUID();
      const startedAt = Date.now();
      setInput('');
      setTurns((prev) => [
        ...prev,
        {
          id: turnId,
          question,
          text: '',
          answer: null,
          error: null,
          pending: true,
          createdAt: new Date().toISOString(),
        },
      ]);

      const controller = new AbortController();
      abortRef.current = controller;
      if (live?.signal) {
        if (live.signal.aborted) controller.abort();
        else live.signal.addEventListener('abort', () => controller.abort(), { once: true });
      }

      try {
        const answer = await ask(
          {
            question,
            conversation_id: conversationId ?? undefined,
            include_private: includePrivate,
            include_public: includePublic,
            ...(selectedCollectionId ? { collection_ids: [selectedCollectionId] } : {}),
            ...(selectedDocumentIds.length > 0 ? { document_ids: selectedDocumentIds } : {}),
          },
          {
            signal: controller.signal,
            onStatus: (stage) => {
              setTurns((prev) =>
                prev.map((t) => (t.id === turnId ? { ...t, status: stage } : t)),
              );
            },
            onToken: (chunk) => {
              setTurns((prev) =>
                prev.map((t) => (t.id === turnId ? { ...t, text: t.text + chunk } : t)),
              );
              live?.onToken?.(chunk);
            },
          },
        );
        const elapsedSeconds = Math.max(0.1, (Date.now() - startedAt) / 1000);
        if (!live) playSound('reply');
        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId
              ? { ...t, text: answer.answer, answer, pending: false, elapsedSeconds }
              : t,
          ),
        );
        if (!conversationId && answer.conversation_id) {
          setConversationId(answer.conversation_id);
          setTitle(question.slice(0, 60));
          navigate(`/chat?c=${answer.conversation_id}`, { replace: true });
        }
        if (answer.collection_name) {
          setLockedCollectionName(answer.collection_name);
        }
        void outlet?.refreshSidebar();
        live?.onSettled?.({ answer: answer.answer, error: null });
      } catch (err) {
        const message =
          err instanceof ChatError
            ? err.message
            : err instanceof DOMException && err.name === 'AbortError'
              ? 'Generation stopped.'
              : 'Could not get an answer right now.';
        if (!live && !controller.signal.aborted) playSound('error');
        setTurns((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, error: message, pending: false } : t)),
        );
        live?.onSettled?.({
          answer: null,
          error: message,
          status: err instanceof ChatError ? err.status : undefined,
        });
      } finally {
        isStreamingRef.current = false;
        abortRef.current = null;
      }
      return true;
    },
    [
      conversationId,
      includePrivate,
      includePublic,
      indexedDocs,
      navigate,
      outlet,
      selectedCollectionId,
      selectedDocumentIds,
      stopReading,
    ],
  );

  // Live voice asks through the same pipeline, so its turns land in this conversation.
  const sendQuestionRef = useRef(sendQuestion);
  sendQuestionRef.current = sendQuestion;
  const askLive = useCallback<LiveAskFn>(async (question, { onToken, signal }) => {
    let result: LiveAskResult = { answer: null, error: 'Could not get an answer right now.' };
    const accepted = await sendQuestionRef.current(question, {
      onToken,
      signal,
      onSettled: (r) => {
        result = r;
      },
    });
    if (!accepted) {
      return {
        answer: null,
        error: isStreamingRef.current ? 'Another answer is still being written.' : SCOPE_WARNING,
        status: 409,
      };
    }
    return result;
  }, []);

  function handleCopy(id: string, text: string) {
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1500);
  }

  const isStreaming = turns.some((t) => t.pending);
  const openChat = conversationId ? outlet?.conversations?.find((c) => c.id === conversationId) : undefined;

  return (
    <div className="ws-chat" style={previewWidth ? { paddingRight: previewWidth } : undefined}>
      {/* Top Bar */}
      <header className="ws-topbar">
        <div className="ws-topbar__left">
          <button
            type="button"
            className={outlet?.sidebarCollapsed ? 'ws-icon-btn' : 'ws-icon-btn ws-mobile-only'}
            data-sidebar-toggle
            aria-label="Show sidebar"
            title="Show sidebar"
            onClick={() => outlet?.toggleSidebar()}
          >
            <PanelLeft size={16} />
          </button>
          <span className="ws-topbar__title">{(conversationId && titles[conversationId]) || title}</span>
          {openChat && (
            <ChatMenu
              key={openChat.id}
              inTitle
              chat={openChat}
              userId={user?.id}
              onDelete={(id) => outlet?.requestDeleteConversation?.(id)}
            />
          )}
        </div>
        <div className="ws-topbar__actions">
          {outlet?.toggleSnow && (
            <button
              type="button"
              className={outlet.snowOn ? 'ws-icon-btn ws-snow-toggle is-on' : 'ws-icon-btn ws-snow-toggle'}
              aria-pressed={Boolean(outlet.snowOn)}
              aria-label={outlet.snowOn ? 'Turn snow off' : 'Turn snow on'}
              title={
                outlet.snowOn
                  ? 'Turn snow off. Tip: hold the mouse on an empty spot, then drag and let go to throw a snowball'
                  : 'Turn snow on'
              }
              onClick={outlet.toggleSnow}
            >
              <Snowflake size={16} />
            </button>
          )}
          {latestSources.length > 0 && (
            <button
              type="button"
              className="ws-pill-btn ws-topbar__sources"
              aria-pressed={Boolean(preview)}
              onClick={() => (preview ? closePreview() : openPreview(latestSources))}
            >
              <BookOpen size={14} />
              <span>Sources ({latestSources.length})</span>
            </button>
          )}
          <SoundToggle />
          <ThemeToggle />
          {conversationId && (
            <button
              type="button"
              className="ws-icon-btn ws-topbar__new"
              aria-label="New chat"
              title="New chat"
              onClick={() => navigate(`/chat?new=${Date.now()}`)}
            >
              <MessageSquarePlus size={17} />
            </button>
          )}
        </div>
      </header>

      {/* Main Message Stream */}
      <div className="ws-chat__stream">
        <div className="ws-chat__col">
          {loadingThread ? (
            <div className="ws-empty">
              <div className="ws-empty__sub">Loading conversation...</div>
            </div>
          ) : turns.length === 0 ? (
            <ChatWelcome
              key={newParam ?? 'new'}
              user={user}
              documents={indexedDocs.map((d) => d.filename)}
              onAsk={(question) => void sendQuestion(question)}
            />
          ) : (
            turns.map((turn, idx) => {
              const ans = turn.answer;
              const isLast = idx === turns.length - 1;
              const badge = turn.pending ? null : getSourceBadge(ans);
              const totalMs = ans?.timings_ms?.total;
              const seconds = turn.pending
                ? null
                : turn.elapsedSeconds || (typeof totalMs === 'number' ? totalMs / 1000 : null);

              return (
                <Fragment key={turn.id}>
                  {/* User Pill */}
                  <Message from="user">
                    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, justifyContent: 'flex-end', width: '100%' }}>
                      <MessageContent className="ws-user-pill">{turn.question}</MessageContent>
                      <MessageAvatar
                        src={user?.avatar_url}
                        name={user?.full_name ?? user?.email}
                        size={26}
                      />
                    </div>
                    <span className="ws-turn-time">
                      {new Date(turn.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </Message>

                  {/* Answer */}
                  <Message from="assistant">
                    <div className="answer" data-answer={turn.id}>
                      <span className={`answer__mark${turn.pending ? ' is-working' : ''}`}>
                        <AetherMark size={28} />
                      </span>
                      <div className="answer__main">
                        <div className="answer__head">
                          <strong>Aether Link</strong>
                          {badge && (
                            <span className={`ws-source-badge ws-source-badge--${badge.variant}`}>
                              <span className="ws-source-badge__icon" aria-hidden="true">
                                {badge.variant === 'documents' ? <FileCheck size={13} /> : <Globe size={13} />}
                              </span>
                              {badge.label}
                            </span>
                          )}
                          {seconds !== null && <span className="answer__time">{seconds.toFixed(1)}s</span>}
                        </div>

                        <MessageContent className="answer__body">
                          {turn.error ? (
                            <span className="answer__error">{turn.error}</span>
                          ) : turn.text ? (
                            <Markdown
                              content={turn.text}
                              renderCitation={(marker, claimText) => {
                                const source = (ans?.sources ?? []).find((s) => s.marker === marker);
                                if (!source || !ans) return null;
                                const isActive = Boolean(
                                  preview && preview.sources === ans.sources && preview.marker === source.marker,
                                );
                                return (
                                  <AICitation
                                    source={source}
                                    active={isActive}
                                    onSelect={(selected) =>
                                      openPreview(ans.sources, selected.marker, claimText ?? null)
                                    }
                                  />
                                );
                              }}
                            />
                          ) : (
                            <AnswerSteps stage={turn.status} />
                          )}
                        </MessageContent>

                        {ans?.comparison && (
                          <p className="answer__note">
                            <strong>Comparison:</strong> {`${ans.comparison.documents?.length ?? 0} documents compared`}
                          </p>
                        )}

                        {!turn.pending && ans && (
                          <AnswerSources
                            sources={ans.sources}
                            defaultOpen={isLast}
                            activeMarker={preview && preview.sources === ans.sources ? preview.marker : null}
                            onOpen={(source) => openPreview(ans.sources, source.marker, null)}
                          />
                        )}

                        {!turn.pending && (turn.text || turn.error) && (
                          <MessageActions>
                            {turn.text && !turn.error && !liveOpen && (
                              <ListenButton
                                state={reader.readingId !== turn.id ? 'idle' : reader.preparing ? 'preparing' : 'reading'}
                                onPress={() => reader.toggle(turn.id, turn.text)}
                              />
                            )}
                            {turn.text && (
                              <button
                                type="button"
                                className="ws-icon-btn"
                                title="Copy answer"
                                onClick={() => handleCopy(turn.id, turn.text)}
                              >
                                {copiedId === turn.id ? <Check size={14} /> : <Copy size={14} />}
                              </button>
                            )}
                            <button
                              type="button"
                              className="ws-icon-btn"
                              title="Retry question"
                              onClick={() => void sendQuestion(turn.question)}
                            >
                              <RotateCcw size={14} />
                            </button>
                          </MessageActions>
                        )}
                      </div>
                    </div>
                  </Message>
                </Fragment>
              );
            })
          )}
          <div ref={streamEndRef} />
        </div>
      </div>

      {/* Bottom Composer */}
      <div className="ws-composer-wrap" data-snow={outlet?.snowOn ? 'on' : undefined}>
        <LiveVoiceOverlay open={liveOpen} onClose={() => setLiveOpen(false)} ask={askLive} />
        <PromptComposer
          value={input}
          onValueChange={(val) => {
            setInput(val);
            if (scopeWarning) setScopeWarning(null);
          }}
          onSubmit={({ text }) => sendQuestion(text)}
          onStop={() => abortRef.current?.abort()}
          status={scopeWarning ? 'error' : isStreaming ? 'streaming' : 'ready'}
          errorMessage={scopeWarning ?? undefined}
          mentions={mentionItems}
          commands={commandItems}
          accept={false}
          maxLength={QUESTION_MAX}
          counter="characters"
          voiceEnabled
          liveEnabled
          liveActive={liveOpen}
          onLiveStart={() => setLiveOpen(true)}
          onDictationStart={stopReading}
          openedKey={`${conversationParam ?? ''}|${newParam ?? ''}`}
          placeholder="Ask anything about your documents"
          header={
            <div className="ws-composer__chips">
              {/* Private Docs / Collection dropdown chip */}
              <div className="ws-scope-dropdown" ref={privateMenuRef}>
                <button
                  type="button"
                  className={`ws-scope-chip${includePrivate || selectedCollectionId ? ' ws-scope-chip--on' : ''}${isLockedToCollection ? ' ws-scope-chip--locked' : ''}`}
                  disabled={isLockedToCollection}
                  aria-haspopup={isLockedToCollection ? undefined : 'menu'}
                  aria-expanded={isLockedToCollection ? undefined : privateMenuOpen}
                  title={
                    isLockedToCollection
                      ? `Locked to ${selectedCollectionName}. Start a new chat to switch collections.`
                      : undefined
                  }
                  onClick={() => {
                    if (isLockedToCollection) return;
                    setPrivateMenuOpen((v) => !v);
                    setFilesMenuOpen(false);
                  }}
                >
                  {isLockedToCollection ? (
                    <Lock size={12} aria-hidden="true" />
                  ) : selectedCollectionId ? (
                    <Folder size={12} aria-hidden="true" />
                  ) : (
                    <Lock size={12} aria-hidden="true" />
                  )}
                  <span className="ws-scope-chip__label">
                    {selectedCollectionId ? selectedCollectionName : 'Private Docs'}
                  </span>
                  {!isLockedToCollection && (
                    <ChevronDown size={11} className="ws-scope-select__caret" aria-hidden="true" />
                  )}
                </button>
                {privateMenuOpen && !isLockedToCollection && (
                  <div className="ws-scope-popover" role="menu" aria-label="Private Docs scope">
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={includePrivate && !selectedCollectionId}
                      className={`ws-scope-popover__item${includePrivate && !selectedCollectionId ? ' is-active' : ''}`}
                      onClick={() => {
                        setIncludePrivate(true);
                        setSelectedCollectionId('');
                        setLockedCollectionName(null);
                        setSelectedDocumentIds([]);
                        setPrivateMenuOpen(false);
                      }}
                    >
                      <span className="ws-scope-popover__item-left">
                        <Lock size={12} aria-hidden="true" />
                        <span className="ws-scope-popover__item-name">All Private Docs</span>
                      </span>
                      {includePrivate && !selectedCollectionId && <Check size={12} aria-hidden="true" />}
                    </button>

                    {!isCollectionLocked ? (
                      nonEmptyCollections.length > 0 && (
                        <>
                          <div className="ws-scope-popover__divider" />
                          {nonEmptyCollections.map((col) => {
                            const active = selectedCollectionId === col.id;
                            return (
                              <button
                                key={col.id}
                                type="button"
                                role="menuitemradio"
                                aria-checked={active}
                                className={`ws-scope-popover__item${active ? ' is-active' : ''}`}
                                onClick={() => {
                                  setIncludePrivate(true);
                                  setIncludePublic(false);
                                  setSelectedCollectionId(col.id);
                                  setLockedCollectionName(col.name);
                                  setSelectedDocumentIds([]);
                                  setPrivateMenuOpen(false);
                                }}
                              >
                                <span className="ws-scope-popover__item-left">
                                  <Folder size={12} aria-hidden="true" />
                                  <span className="ws-scope-popover__item-name">{col.name}</span>
                                </span>
                                <span className="ws-scope-popover__item-right">
                                  <span className="ws-scope-popover__count">{col.indexedCount}</span>
                                  {active && <Check size={12} aria-hidden="true" />}
                                </span>
                              </button>
                            );
                          })}
                        </>
                      )
                    ) : (
                      <>
                        <div className="ws-scope-popover__divider" />
                        <div className="ws-scope-popover__note">
                          Start a new chat to scope to a collection
                        </div>
                      </>
                    )}

                    <div className="ws-scope-popover__divider" />
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={!includePrivate && !selectedCollectionId}
                      className={`ws-scope-popover__item${!includePrivate && !selectedCollectionId ? ' is-active' : ''}`}
                      onClick={() => {
                        setIncludePrivate(false);
                        setSelectedCollectionId('');
                        setLockedCollectionName(null);
                        setSelectedDocumentIds([]);
                        setPrivateMenuOpen(false);
                      }}
                    >
                      <span className="ws-scope-popover__item-left">
                        <span className="ws-scope-popover__item-name">Off</span>
                      </span>
                      {!includePrivate && !selectedCollectionId && <Check size={12} aria-hidden="true" />}
                    </button>
                  </div>
                )}
              </div>

              {/* Public Knowledge toggle chip */}
              <button
                type="button"
                className={`ws-scope-chip${includePublic ? ' ws-scope-chip--on' : ''}`}
                onClick={() => setIncludePublic((v) => !v)}
                aria-pressed={includePublic}
              >
                <Globe size={12} />
                <span>Public Knowledge</span>
              </button>

              {/* Files multi-select chip (only when a collection is active) */}
              {selectedCollectionId && (
                <div className="ws-scope-dropdown" ref={filesMenuRef}>
                  <button
                    type="button"
                    className={`ws-scope-chip${selectedDocumentIds.length > 0 ? ' ws-scope-chip--on' : ''}`}
                    aria-haspopup="dialog"
                    aria-expanded={filesMenuOpen}
                    title="Select files in collection"
                    onClick={() => {
                      setFilesMenuOpen((v) => !v);
                      setPrivateMenuOpen(false);
                    }}
                  >
                    <FileText size={12} aria-hidden="true" />
                    <span className="ws-scope-chip__label">{filesChipLabel}</span>
                    <ChevronDown size={11} className="ws-scope-select__caret" aria-hidden="true" />
                  </button>
                  {filesMenuOpen && (
                    <div
                      className="ws-scope-popover"
                      role="dialog"
                      aria-label={`Files in ${selectedCollectionName}`}
                    >
                      <label className="ws-scope-popover__check-row">
                        <input
                          type="checkbox"
                          checked={selectedDocumentIds.length === 0}
                          onChange={() => setSelectedDocumentIds([])}
                        />
                        <span className="ws-scope-popover__item-name">
                          All files in {selectedCollectionName}
                        </span>
                      </label>
                      {scopedCollectionDocs.length > 0 && (
                        <>
                          <div className="ws-scope-popover__divider" />
                          {scopedCollectionDocs.map((doc) => {
                            const checked = selectedDocumentIds.includes(doc.id);
                            return (
                              <label key={doc.id} className="ws-scope-popover__check-row">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    setSelectedDocumentIds((prev) =>
                                      prev.includes(doc.id)
                                        ? prev.filter((id) => id !== doc.id)
                                        : [...prev, doc.id],
                                    );
                                  }}
                                />
                                <span className="ws-scope-popover__item-name">{doc.filename}</span>
                              </label>
                            );
                          })}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          }
          actions={
            <>
              <button
                type="button"
                className="ws-icon-btn"
                title="Upload document"
                aria-label="Upload document"
                onClick={() => setUploadOpen(true)}
              >
                <Plus size={16} />
              </button>
              <span className="ws-composer__scope">{composerScopeLabel}</span>
            </>
          }
        />
        <div className="ws-disclaimer" data-snow-clear>
          Aether Link answers from your indexed documents. Check citations before you ship.
        </div>
      </div>

      <SourcePreviewPanel
        open={Boolean(preview)}
        sources={preview?.sources ?? []}
        activeMarker={preview?.marker ?? null}
        claimText={preview?.claimText ?? null}
        onSelect={(marker) => setPreview((p) => (p ? { ...p, marker, claimText: null } : p))}
        onClose={closePreview}
        onLayoutWidth={setPreviewWidth}
        onOpenFullViewer={(src) => {
          const pageQuery = src.page != null && src.page >= 1 ? `?page=${src.page}` : '';
          navigate(`/documents/${encodeURIComponent(src.document_id)}/view${pageQuery}`, {
            state: { returnTo: `${location.pathname}${location.search}` },
          });
        }}
      />

      {inspectorSource && (
        <EvidenceInspector
          source={inspectorSource}
          onClose={() => setInspectorSource(null)}
          canOpenViewer={canOpenInspectorDoc}
          onOpenViewer={(src) => {
            // Open the file next to the chat with the cited part highlighted.
            const turnSources =
              turns.find((t) => t.answer?.sources?.some((s) => s === src))?.answer?.sources ?? [src];
            setInspectorSource(null);
            openPreview(turnSources, src.marker);
          }}
        />
      )}

      {/* Quick Upload Modal from Chat Composer */}
      <Modal open={uploadOpen} onClose={() => setUploadOpen(false)} title="Upload Document">
        <UploadPanel
          embedded
          onUploaded={(doc) => {
            setDocs((prev) => [doc, ...prev]);
            setUploadOpen(false);
            void outlet?.refreshSidebar();
          }}
        />
      </Modal>
    </div>
  );
}
