import { useEffect, useState } from "react";
import {
  api,
  type Application,
  type DocumentKind,
  type FreeResponseEntry,
  type TailoringDraft,
  type TailoringMode,
} from "../api";
import { useEscapeToClose } from "../hooks";

const MODES: { key: TailoringMode; label: string }[] = [
  { key: "resume", label: "Resume" },
  { key: "cover_letter", label: "Cover Letter" },
  { key: "free_response", label: "Free Response" },
];

const EMPTY_FREE_RESPONSE: FreeResponseEntry = { question: "", answer: null };

const DEFAULT_DRAFT: TailoringDraft = {
  mode: "resume",
  job_description: "",
  keywords: null,
  fit_note: null,
  active_free_response_index: 0,
};

interface TailoringPanelProps {
  activeApplication: Application | null;
  draft: TailoringDraft | null;
  onDraftChange: (draft: TailoringDraft) => void;
  freeResponses: FreeResponseEntry[];
  onFreeResponsesChange: (entries: FreeResponseEntry[]) => void;
  onGenerated: (kind: DocumentKind, content: string) => void;
  onClearActive: () => void;
}

export default function TailoringPanel({
  activeApplication,
  draft,
  onDraftChange,
  freeResponses,
  onFreeResponsesChange,
  onGenerated,
  onClearActive,
}: TailoringPanelProps) {
  const [generating, setGenerating] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showFitNote, setShowFitNote] = useState(false);

  // the draft may not have loaded yet for a newly-selected application
  const current = draft ?? DEFAULT_DRAFT;
  const { mode, job_description: jobDescription, keywords, fit_note: fitNote } = current;

  // there's always at least one question slot to show/edit, even before anything's saved
  const entries = freeResponses.length > 0 ? freeResponses : [EMPTY_FREE_RESPONSE];
  const activeFrIndex = Math.min(current.active_free_response_index, entries.length - 1);
  const activeFrEntry = entries[activeFrIndex];

  const canExtractKeywords = activeApplication !== null && mode === "resume" && jobDescription.trim() !== "";
  const canGenerate =
    activeApplication !== null &&
    (mode === "resume"
      ? keywords !== null && keywords.length > 0
      : jobDescription.trim() !== "" && (mode !== "free_response" || activeFrEntry.question.trim() !== ""));

  const switchMode = (next: TailoringMode) => {
    if (next === mode) return;
    setError(null);
    onDraftChange({ ...current, mode: next });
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

  const addKeyword = () => {
    onDraftChange({ ...current, keywords: [...(keywords ?? []), ""] });
  };

  const switchFrTab = (index: number) => {
    setError(null);
    onDraftChange({ ...current, active_free_response_index: index });
  };

  const updateActiveQuestion = (value: string) => {
    onFreeResponsesChange(entries.map((e, i) => (i === activeFrIndex ? { ...e, question: value } : e)));
  };

  const addFrQuestion = () => {
    onFreeResponsesChange([...entries, { ...EMPTY_FREE_RESPONSE }]);
    onDraftChange({ ...current, active_free_response_index: entries.length });
  };

  const removeFrQuestion = (index: number) => {
    if (entries.length <= 1) return;
    const updated = entries.filter((_, i) => i !== index);
    onFreeResponsesChange(updated);
    const shifted = index < activeFrIndex ? activeFrIndex - 1 : activeFrIndex;
    onDraftChange({ ...current, active_free_response_index: Math.min(shifted, updated.length - 1) });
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
      if (mode === "cover_letter") {
        const { content } = await api.generateCoverLetter(jobDescription);
        if (activeApplication) onGenerated(mode, content);
        return;
      }
      const { content } = await api.generateFreeResponse(jobDescription, activeFrEntry.question);
      onFreeResponsesChange(entries.map((e, i) => (i === activeFrIndex ? { ...e, answer: content } : e)));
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
          <button type="button" className="add-keyword-button" onClick={addKeyword}>
            + Add keyword
          </button>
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
          <button key={m.key} className={mode === m.key ? "active" : ""} onClick={() => switchMode(m.key)}>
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
        <>
          <div className="free-response-tabs">
            {entries.map((_, i) => (
              <div key={i} className="free-response-tab-wrap">
                <button
                  type="button"
                  className={i === activeFrIndex ? "free-response-tab active" : "free-response-tab"}
                  onClick={() => switchFrTab(i)}
                >
                  {i + 1}
                </button>
                {entries.length > 1 && (
                  <button
                    type="button"
                    className="free-response-tab-remove"
                    aria-label={`Remove question ${i + 1}`}
                    onClick={() => removeFrQuestion(i)}
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
            <button type="button" className="free-response-tab-add" aria-label="Add question" onClick={addFrQuestion}>
              +
            </button>
          </div>

          <textarea
            rows={4}
            placeholder="Paste the application question here..."
            value={activeFrEntry.question}
            onChange={(e) => updateActiveQuestion(e.target.value)}
          />
        </>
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
