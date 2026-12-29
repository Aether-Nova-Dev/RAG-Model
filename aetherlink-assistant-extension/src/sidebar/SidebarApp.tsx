import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import TopBar, { type TabId } from "../components/TopBar";
import ChatInput from "../components/ChatInput";
import LiveVoiceBar from "../components/LiveVoiceBar";
import { useLiveVoice } from "../hooks/useLiveVoice";
import { UnsupportedFileError } from "../lib/file-check";
import { fileState } from "../lib/file-info";
import { useTheme } from "../hooks/useTheme";
import { TriangleAlert } from "lucide-react";
import AskPanel from "../components/AskPanel";
import type { ChatSessionItem } from "../components/ChatHistory";
import type { ChatItem } from "../components/ChatMessage";
import { CollectionsPanel } from "../components/CollectionsPanel";
import CoursesPanel from "../components/CoursesPanel";
import {
  askRag,
  clearOpenRagTabs,
  createRagCollection,
  deleteBackendConversation,
  fetchCollections,
  fetchConversationDetail,
  fetchConversations,
  fetchCourseResources,
  fetchDocuments,
  fetchEnrolledCourses,
  findAppTabs,
  getMoodleSessionFromActiveTab,
  getRagConfig,
  syncFromOpenRagTab,
  uploadLocalFile,
  uploadMoodleResource,
  type MoodleCourse,
  type MoodleResource,
  type RagCollection,
  type RagDocument,
  type RagUser,
  type RealRagCollection,
} from "../lib/rag-api";

export default function SidebarApp() {
  const { theme, toggle: toggleTheme } = useTheme();
  const [tab, setTab] = useState<TabId>("courses");

  const [isSignedIn, setIsSignedIn] = useState(false);
  const [user, setUser] = useState<RagUser | null>(null);
  const [frontendUrl, setFrontendUrl] = useState("http://localhost:3000");
  const [collections, setCollections] = useState<RagCollection[]>([]);
  const [selectedCollectionId, setSelectedCollectionId] = useState("");
  const [allDocs, setAllDocs] = useState<RagDocument[]>([]);
  const [allDocsLoaded, setAllDocsLoaded] = useState(false);
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([]);
  const [ragStatus, setRagStatus] = useState("Checking RAG session...");

  const [moodleBase, setMoodleBase] = useState("");
  const [courses, setCourses] = useState<MoodleCourse[]>([]);
  const [coursesStatus, setCoursesStatus] = useState("Open any Moodle LMS tab and click Load.");
  const [loadingCourses, setLoadingCourses] = useState(false);
  const [expandedCourses, setExpandedCourses] = useState<Record<number, boolean>>({});
  const [courseResources, setCourseResources] = useState<Record<number, MoodleResource[]>>({});
  const [resourceStatus, setResourceStatus] = useState<Record<string, { label: string; error?: string }>>({});
  const [syncingCourse, setSyncingCourse] = useState<Record<number, string>>({});

  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [asking, setAsking] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [sessions, setSessions] = useState<ChatSessionItem[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);

  const realCollections = useMemo(
    () => collections.filter((c): c is RealRagCollection => Boolean(c.id)),
    [collections],
  );

  const askCollections = useMemo(
    () =>
      realCollections.filter((c) => {
        if (allDocsLoaded) {
          return allDocs.some(
            (d) =>
              d.collection_id === c.id &&
              fileState(d) === "ready" &&
              (d.visibility ?? "private") === "private",
          );
        }
        return (c.document_count ?? 0) > 0;
      }),
    [realCollections, allDocs, allDocsLoaded],
  );

  const isCollectionLocked = Boolean(activeConversationId || messages.length > 0);

  const effectiveAskCollectionId = useMemo(() => {
    if (!selectedCollectionId) return "";
    if (isCollectionLocked) return selectedCollectionId;
    return askCollections.some((c) => c.id === selectedCollectionId) ? selectedCollectionId : "";
  }, [selectedCollectionId, isCollectionLocked, askCollections]);

  const askPickerCollections = useMemo(() => {
    if (
      isCollectionLocked &&
      effectiveAskCollectionId &&
      !askCollections.some((c) => c.id === effectiveAskCollectionId)
    ) {
      const fromReal = realCollections.find((c) => c.id === effectiveAskCollectionId);
      if (fromReal) return [fromReal, ...askCollections];
      const fromSession = sessions.find((s) => s.collectionId === effectiveAskCollectionId);
      return [
        {
          id: effectiveAskCollectionId,
          name: fromSession?.collectionName || "Collection",
        },
        ...askCollections,
      ];
    }
    return askCollections;
  }, [isCollectionLocked, effectiveAskCollectionId, askCollections, realCollections, sessions]);

  const collectionDocs = useMemo(
    () =>
      effectiveAskCollectionId
        ? allDocs.filter(
            (d) =>
              d.collection_id === effectiveAskCollectionId &&
              fileState(d) === "ready" &&
              (d.visibility ?? "private") === "private",
          )
        : [],
    [allDocs, effectiveAskCollectionId],
  );

  const activeConversationIdRef = useRef<string | null>(activeConversationId);
  activeConversationIdRef.current = activeConversationId;
  const effectiveAskCollectionIdRef = useRef<string>(effectiveAskCollectionId);
  effectiveAskCollectionIdRef.current = effectiveAskCollectionId;
  const selectedDocumentIdsRef = useRef<string[]>(selectedDocumentIds);
  selectedDocumentIdsRef.current = selectedDocumentIds;

  const refreshDocuments = useCallback(async () => {
    if (!isSignedIn) {
      setAllDocs([]);
      setAllDocsLoaded(false);
      return;
    }
    try {
      const docs = await fetchDocuments();
      setAllDocs(docs);
      setAllDocsLoaded(true);
    } catch {
      setAllDocs([]);
      setAllDocsLoaded(true);
    }
  }, [isSignedIn]);

  useEffect(() => {
    void refreshDocuments();
  }, [refreshDocuments, tab]);

  useEffect(() => {
    setSelectedDocumentIds([]);
  }, [isSignedIn, effectiveAskCollectionId]);

  useEffect(() => {
    setSelectedDocumentIds((prev) => {
      if (prev.length === 0) return prev;
      const validIds = new Set(collectionDocs.map((d) => d.id));
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [collectionDocs]);

  const refreshConversations = useCallback(async () => {
    if (!isSignedIn) return;
    const remote = await fetchConversations();
    setSessions(
      remote.map((r) => ({
        id: r.id,
        title: r.title || "Untitled chat",
        updatedAt: r.updated_at ? Date.parse(r.updated_at) : Date.now(),
        collectionId: r.collection_id ?? null,
        collectionName: r.collection_name ?? null,
      })),
    );
  }, [isSignedIn]);

  useEffect(() => {
    void refreshConversations();
  }, [refreshConversations, historyOpen]);

  function startNewChat() {
    activeConversationIdRef.current = null;
    setActiveConversationId(null);
    setSelectedDocumentIds([]);
    setMessages([]);
    setHistoryOpen(false);
  }

  async function selectSession(id: string) {
    activeConversationIdRef.current = id;
    setActiveConversationId(id);
    setSelectedDocumentIds([]);
    setHistoryOpen(false);
    const detail = await fetchConversationDetail(id);
    if (!detail) {
      setMessages([]);
      return;
    }
    setSelectedCollectionId(detail.collection_id ?? "");
    setMessages(
      detail.messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
      })),
    );
  }

  function deleteSession(id: string) {
    deleteBackendConversation(id).catch(() => {});
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (activeConversationId === id) {
      activeConversationIdRef.current = null;
      setActiveConversationId(null);
      setSelectedDocumentIds([]);
      setMessages([]);
    }
  }

  async function initRag() {
    const cfg = await getRagConfig();
    setFrontendUrl(cfg.frontendUrl);
    let token = cfg.token;
    if (!token) {
      token = (await syncFromOpenRagTab()) || "";
    }
    if (!token) {
      setIsSignedIn(false);
      setUser(null);
      setRagStatus("Not signed in to RAG.");
      return;
    }
    setIsSignedIn(true);
    setUser(cfg.user);
    setSelectedCollectionId(cfg.collectionId);
    try {
      const cols = await fetchCollections();
      setCollections(cols);
      const realCount = cols.filter((c) => Boolean(c.id)).length;
      setRagStatus(`Connected (${realCount} collection${realCount === 1 ? "" : "s"})`);
    } catch (err) {
      setRagStatus(err instanceof Error ? err.message : "Failed to connect to RAG");
    }
  }

  useEffect(() => {
    initRag();
    const onStorageChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && (changes.ragToken || changes.ragUser)) {
        initRag();
      }
    };
    chrome.storage.onChanged.addListener(onStorageChange);
    return () => chrome.storage.onChanged.removeListener(onStorageChange);
  }, []);

  async function handleSignIn() {
    // Already signed in on the web app? Then connect without asking again.
    const { token } = await getRagConfig();
    const synced = await syncFromOpenRagTab();
    if (synced && synced !== token) return initRag();

    const [appTab] = await findAppTabs();
    if (appTab?.id && appTab.url) {
      await chrome.tabs.update(appTab.id, { active: true, url: `${new URL(appTab.url).origin}/login` });
      return;
    }
    await chrome.tabs.create({ url: `${frontendUrl}/login` });
  }

  async function handleSignOut() {
    await chrome.storage.local.remove(["ragToken", "ragRefreshToken", "ragCollectionId", "ragUser"]);
    await clearOpenRagTabs();
    setIsSignedIn(false);
    setUser(null);
    setCollections([]);
    setSelectedCollectionId("");
    setAllDocs([]);
    setAllDocsLoaded(false);
    setSelectedDocumentIds([]);
    setSessions([]);
    activeConversationIdRef.current = null;
    setActiveConversationId(null);
    setMessages([]);
    setRagStatus("Signed out of RAG.");
  }

  function selectCollection(id: string) {
    setSelectedCollectionId(id);
    chrome.storage.local.set({ ragCollectionId: id });
  }

  async function handleCreateCollection(name: string) {
    try {
      const col = await createRagCollection(name);
      const cols = await fetchCollections();
      setCollections(cols);
      const newId = col.id ?? "";
      setSelectedCollectionId(newId);
      await chrome.storage.local.set({ ragCollectionId: newId });
      setRagStatus(`Created "${col.name}"`);
    } catch (err) {
      setRagStatus(err instanceof Error ? err.message : "Create failed");
    }
  }

  async function handleLoadCourses() {
    setLoadingCourses(true);
    setCoursesStatus("Reading Moodle session...");
    try {
      const session = await getMoodleSessionFromActiveTab();
      setMoodleBase(session.moodleBase);
      const list = await fetchEnrolledCourses(session.moodleBase, session.sesskey);
      setCourses(list);
      setCoursesStatus(`Found ${list.length} course(s).`);
    } catch (err) {
      setCoursesStatus(err instanceof Error ? err.message : "Failed to load courses");
    } finally {
      setLoadingCourses(false);
    }
  }

  async function toggleCourse(courseId: number) {
    const next = !expandedCourses[courseId];
    setExpandedCourses((prev) => ({ ...prev, [courseId]: next }));
    if (next && !courseResources[courseId] && moodleBase) {
      try {
        const items = await fetchCourseResources(moodleBase, courseId);
        setCourseResources((prev) => ({ ...prev, [courseId]: items }));
      } catch (err) {
        setCoursesStatus(err instanceof Error ? err.message : "Failed to load resources");
        setExpandedCourses((prev) => ({ ...prev, [courseId]: false }));
      }
    }
  }

  async function handleSendResource(item: MoodleResource, collectionIdOverride?: string): Promise<"sent" | "skipped" | "failed"> {
    const targetCollectionId = collectionIdOverride ?? selectedCollectionId;
    setResourceStatus((prev) => ({ ...prev, [item.url]: { label: "Sending..." } }));
    try {
      const result = await uploadMoodleResource(item, targetCollectionId);
      setResourceStatus((prev) => ({ ...prev, [item.url]: { label: result } }));
      return "sent";
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Upload failed";
      const skipped = err instanceof UnsupportedFileError;
      setResourceStatus((prev) => ({
        ...prev,
        [item.url]: { label: skipped ? "Not supported" : "Retry", error: msg },
      }));
      return skipped ? "skipped" : "failed";
    }
  }

  async function handleSyncCourse(course: MoodleCourse) {
    if (!isSignedIn || !moodleBase) return;
    setSyncingCourse((prev) => ({ ...prev, [course.id]: "Fetching..." }));
    try {
      const items = courseResources[course.id] || (await fetchCourseResources(moodleBase, course.id));
      setCourseResources((prev) => ({ ...prev, [course.id]: items }));
      if (!items.length) {
        setSyncingCourse((prev) => ({ ...prev, [course.id]: "No files" }));
        return;
      }
      const targetName = (course.shortname || course.fullname).trim();
      let col: RagCollection | undefined = realCollections.find((c) => c.name === targetName);
      if (!col) col = await createRagCollection(targetName);
      const cols = await fetchCollections();
      setCollections(cols);
      const colId = col.id ?? "";
      setSelectedCollectionId(colId);
      await chrome.storage.local.set({ ragCollectionId: colId });

      let failCount = 0;
      let skipCount = 0;
      for (let i = 0; i < items.length; i++) {
        const currentLabel = resourceStatus[items[i].url]?.label;
        if (currentLabel === "Sent ✓" || currentLabel === "Duplicate") continue;
        if (currentLabel === "Not supported") {
          skipCount++;
          continue;
        }

        setSyncingCourse((prev) => ({ ...prev, [course.id]: `Syncing ${i + 1}/${items.length}` }));
        const result = await handleSendResource(items[i], colId || undefined);
        if (result === "failed") failCount++;
        if (result === "skipped") skipCount++;

        if (i < items.length - 1) {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }

      if (failCount > 0) {
        setSyncingCourse((prev) => ({ ...prev, [course.id]: `${failCount} failed` }));
        setCoursesStatus(`Sync finished with ${failCount} error(s). Check the red messages below.`);
      } else {
        setSyncingCourse((prev) => ({ ...prev, [course.id]: skipCount > 0 ? `${skipCount} skipped` : "Synced ✓" }));
      }
      void refreshDocuments();
    } catch (err) {
      setSyncingCourse((prev) => ({ ...prev, [course.id]: "Retry" }));
      setCoursesStatus(err instanceof Error ? err.message : "Sync failed");
    }
  }

  const liveVoice = useLiveVoice({
    ask: async (question, { onToken, signal }) => {
      setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", content: question }]);
      try {
        const result = await askRag(question, {
          conversationId: activeConversationIdRef.current || undefined,
          collectionId: effectiveAskCollectionIdRef.current || undefined,
          documentIds: selectedDocumentIdsRef.current.length > 0 ? selectedDocumentIdsRef.current : undefined,
          signal,
        });
        if (result.conversationId) {
          activeConversationIdRef.current = result.conversationId;
          setActiveConversationId(result.conversationId);
        }
        setMessages((prev) => [...prev, { id: `a-${Date.now()}`, role: "assistant", content: result.answer }]);
        onToken(result.answer);
        void refreshConversations();
        return { answer: result.answer, error: null };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to get answer.";
        return { answer: null, error: msg };
      }
    },
  });

  async function handleAsk(text: string) {
    const userMsg: ChatItem = { id: crypto.randomUUID(), role: "user", content: text };
    setMessages((prev) => [...prev, userMsg]);
    setAsking(true);
    try {
      const result = await askRag(text, {
        conversationId: activeConversationIdRef.current || undefined,
        collectionId: effectiveAskCollectionIdRef.current || undefined,
        documentIds: selectedDocumentIdsRef.current.length > 0 ? selectedDocumentIdsRef.current : undefined,
      });
      if (result.conversationId) {
        activeConversationIdRef.current = result.conversationId;
        setActiveConversationId(result.conversationId);
      }
      setMessages((prev) => [...prev, { id: crypto.randomUUID(), role: "assistant", content: result.answer }]);
      void refreshConversations();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Ask failed";
      setMessages((prev) => [...prev, { id: crypto.randomUUID(), role: "assistant", kind: "error", content: msg }]);
    } finally {
      setAsking(false);
    }
  }

  async function handleChatUpload(file: File) {
    const id = crypto.randomUUID();
    // One line for the file: first "Uploading", then the result in the same place.
    const show = (kind: ChatItem["kind"], content: string) =>
      setMessages((prev) => [...prev.filter((m) => m.id !== id), { id, role: "assistant", kind, content }]);

    show("busy", `Uploading ${file.name}…`);
    try {
      const res = await uploadLocalFile(file, "private", effectiveAskCollectionId || undefined);
      show(
        "file",
        res === "Duplicate"
          ? `You already have ${file.name}.`
          : `${file.name} was uploaded. You can ask about it when it is ready.`,
      );
      const cols = await fetchCollections();
      setCollections(cols);
      void refreshDocuments();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Upload failed";
      show("error", `${file.name} could not be uploaded. ${msg}`);
    }
  }

  // Good news needs no message; only a problem with the connection is shown.
  const needsAttention = isSignedIn && !/^(Connected|Created|Checking)/.test(ragStatus);
  const loginEnded = /expired/i.test(ragStatus);

  return (
    <div className="al-shell">
      <TopBar
        tab={tab}
        onTab={setTab}
        theme={theme}
        onToggleTheme={toggleTheme}
        isSignedIn={isSignedIn}
        user={user}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />

      {needsAttention && (
        <div className="px-3 pt-3">
          <p className="al-note al-note--error" role="alert">
            <TriangleAlert aria-hidden="true" />
            <span className="flex-1">
              {loginEnded ? "Your login has ended. Sign in again to see your files." : ragStatus}
            </span>
            {loginEnded && (
              <button type="button" className="al-btn al-btn--small al-btn--primary" onClick={handleSignIn}>
                Sign in
              </button>
            )}
          </p>
        </div>
      )}

      {/* Main Content */}
      {tab === "courses" ? (
        <CoursesPanel
          isSignedIn={isSignedIn}
          onSignIn={handleSignIn}
          collections={realCollections}
          selectedCollectionId={selectedCollectionId}
          onSelectCollection={selectCollection}
          onCreateCollection={handleCreateCollection}
          courses={courses}
          status={coursesStatus}
          loading={loadingCourses}
          onLoad={handleLoadCourses}
          expanded={expandedCourses}
          onToggle={toggleCourse}
          resources={courseResources}
          resourceStatus={resourceStatus}
          syncing={syncingCourse}
          onSync={handleSyncCourse}
          onSend={handleSendResource}
        />
      ) : tab === "collections" ? (
        <CollectionsPanel
          isSignedIn={isSignedIn}
          onSignIn={handleSignIn}
          collections={realCollections}
          selectedCollectionId={selectedCollectionId}
          onSelectCollection={selectCollection}
          onCreateCollection={handleCreateCollection}
          onRefreshCollections={async () => {
            setCollections(await fetchCollections());
            void refreshDocuments();
          }}
        />
      ) : (
        <AskPanel
          isSignedIn={isSignedIn}
          onSignIn={handleSignIn}
          firstName={user?.full_name?.trim().split(" ")[0] ?? ""}
          collections={askPickerCollections}
          selectedCollectionId={effectiveAskCollectionId}
          onSelectCollection={selectCollection}
          documents={collectionDocs}
          selectedDocumentIds={selectedDocumentIds}
          onChangeSelectedDocuments={setSelectedDocumentIds}
          isCollectionLocked={isCollectionLocked}
          messages={messages}
          asking={asking}
          onAsk={handleAsk}
          sessions={sessions}
          activeSessionId={activeConversationId}
          historyOpen={historyOpen}
          onHistory={setHistoryOpen}
          onSelectSession={selectSession}
          onNewChat={startNewChat}
          onDeleteSession={deleteSession}
          composer={
            <>
              {liveVoice.state !== "idle" && <LiveVoiceBar live={liveVoice} onSignIn={handleSignIn} />}
              <ChatInput
                onSend={handleAsk}
                onUploadFile={handleChatUpload}
                onStartLiveVoice={liveVoice.start}
                disabled={asking || liveVoice.state !== "idle"}
              />
            </>
          }
        />
      )}
    </div>
  );
}
