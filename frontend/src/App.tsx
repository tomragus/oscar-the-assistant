import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  type Application,
  type DocumentKind,
  type Documents,
  type FreeResponseEntry,
  type TailoringDraft,
} from "./api";
import SpreadsheetTable from "./components/SpreadsheetTable";
import TailoringPanel from "./components/TailoringPanel";

const EMPTY_DOCUMENTS: Documents = { resume: null, cover_letter: null, free_response: [] };

function App() {
  const [activeApplication, setActiveApplication] = useState<Application | null>(null);
  const [docsByAppId, setDocsByAppId] = useState<Record<string, Documents>>({});
  // per-application tailoring draft (mode, job description, question, keywords, fit note),
  // persisted to disk - fetched and cached the first time an application becomes active
  const [draftByAppId, setDraftByAppId] = useState<Record<string, TailoringDraft>>({});
  // ids already fetched (or in flight), so a draft save elsewhere doesn't re-trigger this effect
  const fetchedDraftIdsRef = useRef<Set<string>>(new Set());

  const handleActiveApplicationChange = useCallback((app: Application | null) => {
    setActiveApplication(app);
  }, []);

  // only apply a fetched draft if nothing has populated it locally in the meantime (e.g.
  // the user started typing and saved a draft edit while a request was in flight) -
  // otherwise a stale response would clobber the newer local/saved state.
  const cacheDraft = useCallback((id: string, draft: TailoringDraft) => {
    fetchedDraftIdsRef.current.add(id);
    setDraftByAppId((prev) => (prev[id] ? prev : { ...prev, [id]: draft }));
  }, []);

  useEffect(() => {
    const id = activeApplication?.id;
    if (!id || fetchedDraftIdsRef.current.has(id)) return;
    fetchedDraftIdsRef.current.add(id);
    api
      .getDraft(id)
      .then((draft) => cacheDraft(id, draft))
      .catch(() => fetchedDraftIdsRef.current.delete(id));
  }, [activeApplication?.id, cacheDraft]);

  const handleDocsUpdated = useCallback((id: string, docs: Documents) => {
    setDocsByAppId((prev) => ({ ...prev, [id]: docs }));
  }, []);

  const handleGenerated = (kind: DocumentKind, content: string) => {
    if (!activeApplication) return;
    const id = activeApplication.id;
    handleDocsUpdated(id, { ...(docsByAppId[id] ?? EMPTY_DOCUMENTS), [kind]: content });
    api.saveApplicationDocument(id, kind, content).catch(() => {});
  };

  const handleFreeResponsesChange = (entries: FreeResponseEntry[]) => {
    if (!activeApplication) return;
    const id = activeApplication.id;
    handleDocsUpdated(id, { ...(docsByAppId[id] ?? EMPTY_DOCUMENTS), free_response: entries });
    api.saveFreeResponses(id, entries).catch(() => {});
  };

  const handleDraftChange = (draft: TailoringDraft) => {
    if (!activeApplication) return;
    const id = activeApplication.id;
    setDraftByAppId((prev) => ({ ...prev, [id]: draft }));
    api.saveDraft(id, draft).catch(() => {});
  };

  return (
    <div className="app">
      <header className="app-header">
        <h1>Job Application Assistant</h1>
      </header>
      <main>
        <SpreadsheetTable
          activeApplicationId={activeApplication?.id ?? null}
          onActiveApplicationChange={handleActiveApplicationChange}
          docsByAppId={docsByAppId}
          onDocsUpdated={handleDocsUpdated}
          draftByAppId={draftByAppId}
          onDraftFetched={cacheDraft}
        />
        <div className="dashboard-tailoring">
          <TailoringPanel
            activeApplication={activeApplication}
            draft={activeApplication ? draftByAppId[activeApplication.id] ?? null : null}
            onDraftChange={handleDraftChange}
            freeResponses={activeApplication ? docsByAppId[activeApplication.id]?.free_response ?? [] : []}
            onFreeResponsesChange={handleFreeResponsesChange}
            onGenerated={handleGenerated}
            onClearActive={() => setActiveApplication(null)}
          />
        </div>
      </main>
    </div>
  );
}

export default App;
