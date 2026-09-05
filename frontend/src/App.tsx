import { useCallback, useState } from "react";
import { api, type Application, type DocumentKind, type Documents } from "./api";
import SpreadsheetTable from "./components/SpreadsheetTable";
import TailoringPanel from "./components/TailoringPanel";

function App() {
  const [activeApplication, setActiveApplication] = useState<Application | null>(null);
  const [docsByAppId, setDocsByAppId] = useState<Record<string, Documents>>({});

  const handleActiveApplicationChange = useCallback((app: Application | null) => {
    setActiveApplication(app);
  }, []);

  const handleDocsUpdated = useCallback((id: string, docs: Documents) => {
    setDocsByAppId((prev) => ({ ...prev, [id]: docs }));
  }, []);

  const handleGenerated = (kind: DocumentKind, content: string) => {
    if (!activeApplication) return;
    const id = activeApplication.id;
    handleDocsUpdated(id, { ...(docsByAppId[id] ?? { resume: null, cover_letter: null, free_response: null }), [kind]: content });
    api.saveApplicationDocument(id, kind, content).catch(() => {});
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
            onGenerated={handleGenerated}
            onClearActive={() => setActiveApplication(null)}
          />
        </div>
        <SpreadsheetTable
          activeApplicationId={activeApplication?.id ?? null}
          onActiveApplicationChange={handleActiveApplicationChange}
          docsByAppId={docsByAppId}
          onDocsUpdated={handleDocsUpdated}
        />
      </main>
    </div>
  );
}

export default App;
