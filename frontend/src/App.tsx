import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Application, type DocumentKind, type Documents, type TailoringDraft } from "./api";
import SpreadsheetTable from "./components/SpreadsheetTable";
import TailoringPanel from "./components/TailoringPanel";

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

  useEffect(() => {
    const id = activeApplication?.id;
    if (!id || fetchedDraftIdsRef.current.has(id)) return;
    fetchedDraftIdsRef.current.add(id);
    api
      .getDraft(id)
      // only apply the fetched draft if nothing has populated it locally in the meantime
      // (e.g. the user started typing and saved a draft edit while this request was in flight) -
      // otherwise this stale response would clobber the newer local/saved state.
      .then((draft) => setDraftByAppId((prev) => (prev[id] ? prev : { ...prev, [id]: draft })))
      .catch(() => fetchedDraftIdsRef.current.delete(id));
  }, [activeApplication?.id]);

  const handleDocsUpdated = useCallback((id: string, docs: Documents) => {
    setDocsByAppId((prev) => ({ ...prev, [id]: docs }));
  }, []);

  const handleGenerated = (kind: DocumentKind, content: string) => {
    if (!activeApplication) return;
    const id = activeApplication.id;
    handleDocsUpdated(id, { ...(docsByAppId[id] ?? { resume: null, cover_letter: null, free_response: null }), [kind]: content });
    api.saveApplicationDocument(id, kind, content).catch(() => {});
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
        <div className="dashboard-top">
          <TailoringPanel
            activeApplication={activeApplication}
            draft={activeApplication ? draftByAppId[activeApplication.id] ?? null : null}
            onDraftChange={handleDraftChange}
            onGenerated={handleGenerated}
            onClearActive={() => setActiveApplication(null)}
          />
        </div>
        <SpreadsheetTable
          activeApplicationId={activeApplication?.id ?? null}
          onActiveApplicationChange={handleActiveApplicationChange}
          docsByAppId={docsByAppId}
          onDocsUpdated={handleDocsUpdated}
          draftByAppId={draftByAppId}
        />
      </main>
    </div>
  );
}

export default App;
