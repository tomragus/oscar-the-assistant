import { useEffect, useState } from "react";
import { api, type Application, type DocumentKind, type TailoringDraft } from "../api";
import { useEscapeToClose } from "../hooks";

const MODES: { key: DocumentKind; label: string }[] = [
  { key: "resume", label: "Resume" },
  { key: "cover_letter", label: "Cover Letter" },
  { key: "free_response", label: "Free Response" },
];

const DEFAULT_DRAFT: TailoringDraft = {
  mode: "resume",
  job_description: "",
  question: "",
  keywords: null,
  fit_note: null,
};

interface TailoringPanelProps {
  activeApplication: Application | null;
  draft: TailoringDraft | null;
  onDraftChange: (draft: TailoringDraft) => void;
  onGenerated: (kind: DocumentKind, content: string) => void;
  onClearActive: () => void;
}

export default function TailoringPanel({
  activeApplication,
  draft,
  onDraftChange,
  onGenerated,
  onClearActive,
}: TailoringPanelProps) {
  const [generating, setGenerating] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showFitNote, setShowFitNote] = useState(false);

  // the draft may not have loaded yet for a newly-selected application
  const current = draft ?? DEFAULT_DRAFT;
  const { mode, job_description: jobDescription, question, keywords, fit_note: fitNote } = current;

  const canExtractKeywords = activeApplication !== null && mode === "resume" && jobDescription.trim() !== "";
  const canGenerate =
    activeApplication !== null &&
    (mode === "resume"
      ? keywords !== null && keywords.length > 0
      : jobDescription.trim() !== "" && (mode !== "free_response" || question.trim() !== ""));

  const resetForMode = (next: DocumentKind) => {
    if (next === mode) return;
    setError(null);
    onDraftChange({ ...current, mode: next, keywords: null, fit_note: null });
  };

  const extractKeywords = async () => {
    setError(null);
    setExtracting(true);
    try {
      const { keywords: extracted } = await api.extractResumeKeywords(jobDescription);
      onDraftChange({ ...current, keywords: extracted, fit_note: null });
    } catch (e) {
      setError(String(e));
    } finally {
      setExtracting(false);
    }
  };

  const updateKeyword = (index: number, value: string) => {
    if (!keywords) return;
    onDraftChange({ ...current, keywords: keywords.map((k, i) => (i === index ? value : k)) });
  };

  const removeKeyword = (index: number) => {
    if (!keywords) return;
    onDraftChange({ ...current, keywords: keywords.filter((_, i) => i !== index) });
  };

  const generate = async () => {
    setError(null);
    setGenerating(true);
    try {
      if (mode === "resume") {
        const cleanKeywords = (keywords ?? []).map((k) => k.trim()).filter(Boolean);
        const generated = await api.generateResume(jobDescription, cleanKeywords);
        if (activeApplication) onGenerated(mode, generated.content);
        onDraftChange({ ...current, keywords: cleanKeywords, fit_note: generated.fit_note });
        return;
      }
      const content =
        mode === "cover_letter"
          ? (await api.generateCoverLetter(jobDescription)).content
          : (await api.generateFreeResponse(jobDescription, question)).content;
      if (activeApplication) onGenerated(mode, content);
    } catch (e) {
      setError(String(e));
    } finally {
      setGenerating(false);
    }
  };

  const activeLabel = activeApplication
    ? [activeApplication.position_title, activeApplication.company_name].filter(Boolean).join(" at ") ||
      "this application"
    : null;

  const showKeywordsSide = mode === "resume" && keywords !== null;

  const activeBanner = activeLabel ? (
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
      <span>Check a row's box in the table below to generate for it.</span>
    </div>
  );

  const showFitFlag = mode === "resume" && !!fitNote;

  // reset so a stale "seen" state doesn't auto-open the modal next time a fit note
  // appears (e.g. after switching modes/applications or regenerating)
  useEffect(() => {
    if (!showFitFlag) setShowFitNote(false);
  }, [showFitFlag]);

  useEscapeToClose(() => setShowFitNote(false));

  if (activeApplication?.submitted) {
    return (
      <div className="tailoring-wrap">
        <div className="tailoring-panel">
          <div className="tailoring-panel-main">
            <h2>Tailor</h2>
            {activeBanner}
            <div className="tailoring-submitted-card">
              <p>
                This application has been submitted. Its materials are locked — delete the application to start
                over.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="tailoring-wrap">
      <div className={showKeywordsSide ? "tailoring-panel tailoring-panel-split" : "tailoring-panel"}>
      {showKeywordsSide && (
        <div className="tailoring-keywords-side">
          <p className="keyword-list-label">Top ATS keywords (edit or remove before generating):</p>
          <div className="keyword-list">
            {keywords!.map((k, i) => (
              <div key={i} className="keyword-row">
                <input value={k} onChange={(e) => updateKeyword(i, e.target.value)} />
                <button type="button" onClick={() => removeKeyword(i)} aria-label="Remove keyword">
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="tailoring-panel-main">
      <div className="tailoring-panel-title">
        <h2>Tailor</h2>
        {showFitFlag && (
          <button
            type="button"
            className="fit-flag-button"
            title="Possible fit concern — click to view"
            aria-label="Possible fit concern — click to view"
            onClick={() => setShowFitNote(true)}
          >
            🚩
          </button>
        )}
      </div>

      {activeBanner}

      <div className="tailoring-modes">
        {MODES.map((m) => (
          <button key={m.key} className={mode === m.key ? "active" : ""} onClick={() => resetForMode(m.key)}>
            {m.label}
          </button>
        ))}
      </div>

      <textarea
        rows={8}
        placeholder="Paste the job description here..."
        value={jobDescription}
        onChange={(e) =>
          onDraftChange({
            ...current,
            job_description: e.target.value,
            ...(mode === "resume" ? { keywords: null } : {}),
          })
        }
      />

      {mode === "free_response" && (
        <input
          placeholder="Paste the application question here..."
          value={question}
          onChange={(e) => onDraftChange({ ...current, question: e.target.value })}
        />
      )}

      {mode === "resume" ? (
        <>
          <button onClick={extractKeywords} disabled={!canExtractKeywords || extracting || keywords !== null}>
            {extracting ? "Extracting..." : "Extract Keywords"}
          </button>

          <button onClick={generate} disabled={!canGenerate || generating}>
            {generating ? "Generating..." : "Generate Resume"}
          </button>
        </>
      ) : (
        <button onClick={generate} disabled={!canGenerate || generating}>
          {generating ? "Generating..." : `Generate ${MODES.find((m) => m.key === mode)!.label}`}
        </button>
      )}

      {error && <p className="error">{error}</p>}
      </div>
      </div>

      {showFitNote && fitNote && (
        <div className="notes-modal-backdrop" onClick={() => setShowFitNote(false)}>
          <div className="notes-modal" onClick={(e) => e.stopPropagation()}>
            <div className="notes-modal-header">
              <h3>Possible fit concern</h3>
              <button type="button" onClick={() => setShowFitNote(false)} aria-label="Close">
                ✕
              </button>
            </div>
            <p className="fit-note-text">{fitNote}</p>
          </div>
        </div>
      )}
    </div>
  );
}
