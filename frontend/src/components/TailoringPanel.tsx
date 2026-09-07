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

// mirrors prompts.FIT_CHECK_GOOD on the backend
const FIT_CHECK_GOOD = "Good fit";

const DEFAULT_DRAFT: TailoringDraft = {
  mode: "resume",
  job_description: "",
  keywords: null,
  fit_check: null,
  active_free_response_index: 0,
};

interface TailoringPanelProps {
  activeApplication: Application | null;
  draft: TailoringDraft | null;
  onDraftChange: (draft: TailoringDraft) => void;
  freeResponses: FreeResponseEntry[];
  onFreeResponsesChange: (entries: FreeResponseEntry[]) => void;
  onGenerated: (kind: DocumentKind) => void;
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
  const [checkingFit, setCheckingFit] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showFitCheck, setShowFitCheck] = useState(false);

  // the draft may not have loaded yet for a newly-selected application
  const current = draft ?? DEFAULT_DRAFT;
  const { mode, job_description: jobDescription, keywords, fit_check: fitCheck } = current;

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
      onDraftChange({ ...current, keywords: extracted });
    } catch (e) {
      setError(String(e));
    } finally {
      setExtracting(false);
    }
  };

  const checkFit = async () => {
    if (!activeApplication) return;
    setError(null);
    setCheckingFit(true);
    try {
      const result = await api.checkFit(jobDescription);
      onDraftChange({ ...current, fit_check: result });
    } catch (e) {
      setError(String(e));
    } finally {
      setCheckingFit(false);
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
    if (!activeApplication) return;
    setError(null);
    setGenerating(true);
    try {
      if (mode === "resume") {
        const cleanKeywords = (keywords ?? []).map((k) => k.trim()).filter(Boolean);
        await api.generateResumeDocx(activeApplication.id, jobDescription, cleanKeywords);
        onGenerated(mode);
        onDraftChange({ ...current, keywords: cleanKeywords });
        return;
      }
      if (mode === "cover_letter") {
        await api.generateCoverLetterDocx(activeApplication.id, jobDescription);
        onGenerated(mode);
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

  // reset so a stale "seen" state doesn't auto-open the modal next time a fit check
  // result appears (e.g. after switching applications or re-checking)
  useEffect(() => {
    if (!fitCheck) setShowFitCheck(false);
  }, [fitCheck]);

  useEscapeToClose(() => setShowFitCheck(false));

  if (activeApplication?.submitted) {
    return (
      <div className="tailoring-wrap">
        <div className="tailoring-panel">
          <div className="tailoring-panel-main">
            <h2>Tailoring Suite</h2>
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
      <h2>Tailoring Suite</h2>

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
            fit_check: null,
            ...(mode === "resume" ? { keywords: null } : {}),
          })
        }
      />

      <div className="fit-check-row">
        <button
          type="button"
          onClick={checkFit}
          disabled={activeApplication === null || jobDescription.trim() === "" || checkingFit}
        >
          {checkingFit ? "Checking fit..." : "Fit Check"}
        </button>
        {fitCheck && (
          <button
            type="button"
            className={fitCheck.verdict === FIT_CHECK_GOOD ? "fit-check-badge good" : "fit-check-badge mismatch"}
            onClick={() => setShowFitCheck(true)}
          >
            {fitCheck.verdict === FIT_CHECK_GOOD ? "✅" : "🚩"} {fitCheck.verdict}
          </button>
        )}
      </div>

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

      {showFitCheck && fitCheck && (
        <div className="notes-modal-backdrop" onClick={() => setShowFitCheck(false)}>
          <div className="notes-modal" onClick={(e) => e.stopPropagation()}>
            <div className="notes-modal-header">
              <h3>{fitCheck.verdict}</h3>
              <button type="button" onClick={() => setShowFitCheck(false)} aria-label="Close">
                ✕
              </button>
            </div>
            <p className="fit-check-text">{fitCheck.justification}</p>
          </div>
        </div>
      )}
    </div>
  );
}
