import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  EMPTY_DOCUMENTS,
  type Application,
  type DocumentKind,
  type Documents,
  type FreeResponseEntry,
  type TailoringDraft,
} from "./api";
import SpreadsheetTable from "./components/SpreadsheetTable";
import TailoringPanel from "./components/TailoringPanel";

function App() {
  const [activeApplication, setActiveApplication] = useState<Application | null>(null);
  const [docsByAppId, setDocsByAppId] = useState<Record<string, Documents>>({});
  // surfaces a failed autosave (draft/free-response) - these save on every edit, so
  // silently swallowing a failure would let the UI keep showing unsaved work as if it
  // were persisted, with no way to tell it wasn't
  const [saveError, setSaveError] = useState<string | null>(null);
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

  const handleGenerated = (kind: DocumentKind) => {
    if (!activeApplication) return;
    const id = activeApplication.id;
    handleDocsUpdated(id, { ...(docsByAppId[id] ?? EMPTY_DOCUMENTS), [kind]: true });
  };

  // shared by the TailoringPanel (always the active application) and SpreadsheetTable's
  // free-response modal (any row, not necessarily the active one)
  const saveFreeResponses = useCallback(
    (id: string, entries: FreeResponseEntry[]) => {
      handleDocsUpdated(id, { ...(docsByAppId[id] ?? EMPTY_DOCUMENTS), free_response: entries });
      api.saveFreeResponses(id, entries).catch((e) => setSaveError(String(e)));
    },
    [docsByAppId, handleDocsUpdated],
  );

  const handleFreeResponsesChange = (entries: FreeResponseEntry[]) => {
    if (!activeApplication) return;
    saveFreeResponses(activeApplication.id, entries);
  };

  const handleDraftChange = (draft: TailoringDraft) => {
    if (!activeApplication) return;
    const id = activeApplication.id;
    setDraftByAppId((prev) => ({ ...prev, [id]: draft }));
    api.saveDraft(id, draft).catch((e) => setSaveError(String(e)));
  };

  return (
    <div className="app">
      <header className="app-header">
        <h1>
          Oscar the Assistant
          <img src="/oscar-the-assistant.png" alt="" className="app-header-logo" />
        </h1>
        {saveError && <p className="error">Failed to save: {saveError}</p>}
      </header>
      <main>
        <SpreadsheetTable
          activeApplicationId={activeApplication?.id ?? null}
          onActiveApplicationChange={handleActiveApplicationChange}
          docsByAppId={docsByAppId}
          onDocsUpdated={handleDocsUpdated}
          draftByAppId={draftByAppId}
          onDraftFetched={cacheDraft}
          onFreeResponsesChange={saveFreeResponses}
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
