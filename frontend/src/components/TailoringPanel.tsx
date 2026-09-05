import { useState } from "react";
import { api, type Application, type DocumentKind } from "../api";

const MODES: { key: DocumentKind; label: string }[] = [
  { key: "resume", label: "Resume" },
  { key: "cover_letter", label: "Cover Letter" },
  { key: "free_response", label: "Free Response" },
];

interface TailoringPanelProps {
  activeApplication: Application | null;
  onGenerated: (kind: DocumentKind, content: string) => void;
  onClearActive: () => void;
}

export default function TailoringPanel({ activeApplication, onGenerated, onClearActive }: TailoringPanelProps) {
  const [mode, setMode] = useState<DocumentKind>("resume");
  const [jobDescription, setJobDescription] = useState("");
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canGenerate = jobDescription.trim() !== "" && (mode !== "free_response" || question.trim() !== "");

  const generate = async () => {
    setError(null);
    setGenerating(true);
    try {
      let content: string;
      if (mode === "resume") {
        content = (await api.generateResume(jobDescription)).content;
      } else if (mode === "cover_letter") {
        content = (await api.generateCoverLetter(jobDescription)).content;
      } else {
        content = (await api.generateFreeResponse(jobDescription, question)).content;
      }
      setResult(content);
      if (activeApplication) onGenerated(mode, content);
    } catch (e) {
      setError(String(e));
    } finally {
      setGenerating(false);
    }
  };

  const copy = () => result && navigator.clipboard.writeText(result);

  const activeLabel = activeApplication
    ? [activeApplication.position_title, activeApplication.company_name].filter(Boolean).join(" at ") ||
      "this application"
    : null;

  return (
    <div className="tailoring-panel">
      <h2>Tailor</h2>

      {activeLabel ? (
        <div className="tailoring-active-banner">
          <span>
            Saving to: <strong>{activeLabel}</strong>
          </span>
          <button type="button" onClick={onClearActive}>
            Clear
          </button>
        </div>
      ) : (
        <div className="tailoring-active-banner tailoring-active-banner-empty">
          <span>Not linked to a row — click a row in the table to auto-save results there.</span>
        </div>
      )}

      <div className="tailoring-modes">
        {MODES.map((m) => (
          <button
            key={m.key}
            className={mode === m.key ? "active" : ""}
            onClick={() => {
              setMode(m.key);
              setResult(null);
            }}
          >
            {m.label}
          </button>
        ))}
      </div>

      <textarea
        rows={8}
        placeholder="Paste the job description here..."
        value={jobDescription}
        onChange={(e) => setJobDescription(e.target.value)}
      />

      {mode === "free_response" && (
        <input
          placeholder="Paste the application question here..."
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
      )}

      <button onClick={generate} disabled={!canGenerate || generating}>
        {generating ? "Generating..." : `Generate ${MODES.find((m) => m.key === mode)!.label}`}
      </button>

      {error && <p className="error">{error}</p>}

      {result !== null && (
        <>
          <textarea rows={14} value={result} onChange={(e) => setResult(e.target.value)} />
          <button onClick={copy}>Copy</button>
        </>
      )}
    </div>
  );
}
