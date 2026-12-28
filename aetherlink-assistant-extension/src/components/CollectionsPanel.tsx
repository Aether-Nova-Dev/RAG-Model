import { useEffect, useRef, useState } from "react";
import { ExternalLink, FileText, FolderOpen, Pencil, RefreshCw, Trash2, Upload } from "lucide-react";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import {
  deleteCollection,
  deleteDocument,
  fetchDocuments,
  openDocumentInTab,
  renameCollection,
  uploadLocalFile,
  type RagCollection,
  type RagDocument,
} from "../lib/rag-api";

interface CollectionsPanelProps {
  isSignedIn: boolean;
  collections: RagCollection[];
  selectedCollectionId: string;
  onSelectCollection: (id: string) => void;
  onRefreshCollections: () => Promise<void>;
}

export function CollectionsPanel({
  isSignedIn,
  collections,
  selectedCollectionId,
  onSelectCollection,
  onRefreshCollections,
}: CollectionsPanelProps) {
  const [docs, setDocs] = useState<RagDocument[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [uploadStatus, setUploadStatus] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function loadDocs() {
    if (!isSignedIn) return;
    setLoadingDocs(true);
    try {
      const list = await fetchDocuments(selectedCollectionId || undefined);
      setDocs(list);
    } catch (err) {
      setUploadStatus(err instanceof Error ? err.message : "Failed to load files");
    } finally {
      setLoadingDocs(false);
    }
  }

  useEffect(() => {
    loadDocs();
  }, [isSignedIn, selectedCollectionId]);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadStatus(`Uploading ${file.name}...`);
    try {
      const res = await uploadLocalFile(file, visibility, selectedCollectionId || undefined);
      setUploadStatus(`${file.name}: ${res}`);
      await Promise.all([loadDocs(), onRefreshCollections()]);
    } catch (err) {
      setUploadStatus(err instanceof Error ? err.message : "Upload failed");
    } finally {
      e.target.value = "";
    }
  }

  if (!isSignedIn) {
    return (
      <div className="p-4 text-center text-xs text-muted-foreground">
        Sign in to AetherLink above to browse collections and upload files.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          {collections.length} Collection{collections.length === 1 ? "" : "s"}
        </span>
        <div className="flex items-center gap-1.5">
          <select
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as "private" | "public")}
            className="h-7 rounded-md border border-border bg-background px-1.5 text-[11px]"
            title="Upload visibility"
          >
            <option value="private">Private</option>
            <option value="public">Public</option>
          </select>
          <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileChange} />
          <Button size="sm" className="h-7 px-2 text-xs" onClick={() => fileInputRef.current?.click()}>
            <Upload className="mr-1 h-3 w-3" />
            Upload
          </Button>
          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={loadDocs} title="Refresh files">
            <RefreshCw className={`h-3.5 w-3.5 ${loadingDocs ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {uploadStatus && <p className="text-xs text-muted-foreground">{uploadStatus}</p>}

      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          variant={selectedCollectionId === "" ? "default" : "outline"}
          className="h-6 px-2 text-[11px]"
          onClick={() => onSelectCollection("")}
        >
          All Files
        </Button>
        {collections.map((c) => (
          <Button
            key={c.id}
            size="sm"
            variant={selectedCollectionId === c.id ? "default" : "outline"}
            className="h-6 px-2 text-[11px]"
            onClick={() => onSelectCollection(c.id)}
          >
            <FolderOpen className="mr-1 h-3 w-3" />
            {c.name}
            {typeof c.document_count === "number" ? ` (${c.document_count})` : ""}
          </Button>
        ))}
      </div>

      {selectedCollectionId && (
        <div className="flex items-center justify-between rounded-md border border-border bg-muted/40 px-2.5 py-1.5 text-xs">
          <span className="truncate font-medium">
            {collections.find((c) => c.id === selectedCollectionId)?.name || "Collection"}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              title="Rename collection"
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={async () => {
                const current = collections.find((c) => c.id === selectedCollectionId)?.name || "";
                const next = window.prompt("Rename collection:", current)?.trim();
                if (!next || next === current) return;
                try {
                  await renameCollection(selectedCollectionId, next);
                  await onRefreshCollections();
                } catch (err) {
                  setUploadStatus(err instanceof Error ? err.message : "Failed to rename collection.");
                }
              }}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Delete collection"
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
              onClick={async () => {
                const current = collections.find((c) => c.id === selectedCollectionId)?.name || "this collection";
                if (!window.confirm(`Delete "${current}"?`)) return;
                try {
                  await deleteCollection(selectedCollectionId);
                  onSelectCollection("");
                  await onRefreshCollections();
                } catch (err) {
                  setUploadStatus(err instanceof Error ? err.message : "Failed to delete collection.");
                }
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      <Card className="p-2.5 space-y-1.5">
        {docs.length === 0 ? (
          <p className="text-xs text-muted-foreground py-2 text-center">No files in this view.</p>
        ) : (
          docs.map((doc) => (
            <div key={doc.id} className="flex items-center justify-between gap-2 text-xs py-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <button
                  type="button"
                  className="truncate text-left hover:underline"
                  title={`Open ${doc.filename}`}
                  onClick={async () => {
                    try {
                      await openDocumentInTab(doc.id);
                    } catch (err) {
                      setUploadStatus(err instanceof Error ? err.message : "Failed to open file.");
                    }
                  }}
                >
                  {doc.filename}
                </button>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    doc.status === "indexed"
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                      : doc.status === "failed"
                        ? "bg-destructive/15 text-destructive"
                        : "bg-secondary text-secondary-foreground"
                  }`}
                  title={doc.error_message || doc.status}
                >
                  {doc.status}
                </span>
                <button
                  type="button"
                  title="View in web app"
                  className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={async () => {
                    try {
                      await openDocumentInTab(doc.id);
                    } catch (err) {
                      setUploadStatus(err instanceof Error ? err.message : "Failed to open file.");
                    }
                  }}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="Delete file"
                  className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive"
                  onClick={async () => {
                    try {
                      await deleteDocument(doc.id);
                      setDocs((prev) => prev.filter((d) => d.id !== doc.id));
                      await onRefreshCollections();
                    } catch (err) {
                      setUploadStatus(err instanceof Error ? err.message : "Failed to delete file.");
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </Card>
    </div>
  );
}
