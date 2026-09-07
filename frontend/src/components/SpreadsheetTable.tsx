import { useEffect, useRef, useState } from "react";
import { renderAsync } from "docx-preview";
import {
  api,
  type Application,
  type ApplicationInput,
  type DocumentKind,
  type Documents,
  type FreeResponseEntry,
  type TailoringDraft,
} from "../api";
import { useEscapeToClose } from "../hooks";

// how long the "Submit" button stays armed before auto-reverting if not confirmed
const SUBMIT_ARM_TIMEOUT_MS = 4000;

// live docx preview: wait for a pause in typing before re-rendering, so every keystroke
// doesn't trigger a request
const DOCX_PREVIEW_DEBOUNCE_MS = 400;

// dev-only "wipe everything" escape hatch - requires a second click plus typing this
// exact phrase, since it deletes every application and generated document with no undo
const CLEAR_SESSION_PHRASE = "fried bananas";
const CLEAR_SESSION_ARM_TIMEOUT_MS = 20000;

// how many empty rows the tracker seeds itself with the very first time it's opened
// (i.e. when there are no applications at all yet) - after that, rows are only added via
// the "+ Add Row" button.
const INITIAL_ROW_COUNT = 5;

const COLUMNS: { key: keyof Application; label: string }[] = [
  { key: "rating", label: "Rating" },
  { key: "status", label: "Status" },
  { key: "date_applied", label: "Date Applied" },
  { key: "company_name", label: "Company Name" },
  { key: "position_title", label: "Position Title" },
  { key: "team", label: "Team" },
  { key: "referral", label: "Referral?" },
  { key: "listing_link", label: "Listing Link" },
  { key: "salary", label: "Salary" },
  { key: "location", label: "Location" },
  { key: "point_of_contact", label: "Point of Contact" },
  { key: "notes", label: "Notes" },
];

const STATUS_OPTIONS = ["applied", "initial call", "interviews", "role filled", "offer", "ghosted"];

const DOC_KINDS: { key: DocumentKind; label: string; title: string }[] = [
  { key: "resume", label: "R", title: "Resume" },
  { key: "cover_letter", label: "CL", title: "Cover Letter" },
];

function coerce(key: keyof Application, raw: string): unknown {
  if (key === "rating") return raw === "" ? null : Number(raw);
  if (key === "referral") return raw === "" ? null : raw === "true";
  return raw;
}

interface SpreadsheetTableProps {
  activeApplicationId: string | null;
  onActiveApplicationChange: (app: Application | null) => void;
  docsByAppId: Record<string, Documents>;
  onDocsUpdated: (id: string, docs: Documents) => void;
  draftByAppId: Record<string, TailoringDraft>;
  onDraftFetched: (id: string, draft: TailoringDraft) => void;
}

export default function SpreadsheetTable({
  activeApplicationId,
  onActiveApplicationChange,
  docsByAppId,
  onDocsUpdated,
  draftByAppId,
  onDraftFetched,
}: SpreadsheetTableProps) {
  const [rows, setRows] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [addingRow, setAddingRow] = useState(false);
  const [notesEditorId, setNotesEditorId] = useState<string | null>(null);
  const [docEditor, setDocEditor] = useState<{ appId: string; kind: DocumentKind } | null>(null);
  const [keywordsEditorId, setKeywordsEditorId] = useState<string | null>(null);
  const [freeResponseEditorId, setFreeResponseEditorId] = useState<string | null>(null);
  const [submitArmed, setSubmitArmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submitArmTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [clearSessionArmed, setClearSessionArmed] = useState(false);
  const [clearSessionText, setClearSessionText] = useState("");
  const [clearingSession, setClearingSession] = useState(false);
  const clearSessionArmTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // StrictMode double-invokes mount effects in dev; without this guard, both invocations
  // would independently see zero applications and each seed their own 5 rows.
  const initializedRef = useRef(false);

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    api
      .listApplications()
      .then(async (apps) => {
        if (apps.length === 0) {
          const seeded = await Promise.all(Array.from({ length: INITIAL_ROW_COUNT }, () => api.createApplication({})));
          setRows(seeded);
          return;
        }
        setRows(apps);
        apps.forEach((a) => {
          api
            .getApplicationDocuments(a.id)
            .then((docs) => onDocsUpdated(a.id, docs))
            .catch(() => {});
          api
            .getDraft(a.id)
            .then((draft) => onDraftFetched(a.id, draft))
            .catch(() => {});
        });
      })
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
    // fetch once on mount; onDocsUpdated/onDraftFetched are stable parent callbacks
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // keep the parent's view of the active row's data (e.g. its label) fresh as it's edited
  useEffect(() => {
    if (!activeApplicationId) return;
    const row = rows.find((r) => r.id === activeApplicationId);
    if (row) onActiveApplicationChange(row);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, activeApplicationId]);

  // switching the checked row disarms any pending "Submit" confirmation
  useEffect(() => {
    setSubmitArmed(false);
    if (submitArmTimeoutRef.current) clearTimeout(submitArmTimeoutRef.current);
  }, [activeApplicationId]);

  const handleFieldChange = (id: string, key: keyof Application, raw: string) => {
    const value = coerce(key, raw);
    const current = rows.find((r) => r.id === id);
    if (!current) return;
    const merged = { ...current, [key]: value };

    setRows((prev) => prev.map((r) => (r.id === id ? merged : r)));
    api.updateApplication(id, { [key]: value } as Partial<ApplicationInput>).catch((e) => setError(String(e)));
  };

  const toggleRowSelected = (row: Application) => {
    onActiveApplicationChange(activeApplicationId === row.id ? null : row);
  };

  const handleClearRow = async () => {
    if (!activeApplicationId) return;
    setClearing(true);
    try {
      await api.deleteApplication(activeApplicationId);
    } catch (e) {
      setError(String(e));
      setClearing(false);
      return;
    }
    setRows((prev) => prev.filter((r) => r.id !== activeApplicationId));
    onActiveApplicationChange(null);
    setClearing(false);
  };

  const activeRow = rows.find((r) => r.id === activeApplicationId) ?? null;

  const handleSubmitClick = async () => {
    if (!activeApplicationId) return;
    if (!submitArmed) {
      setSubmitArmed(true);
      submitArmTimeoutRef.current = setTimeout(() => setSubmitArmed(false), SUBMIT_ARM_TIMEOUT_MS);
      return;
    }
    if (submitArmTimeoutRef.current) clearTimeout(submitArmTimeoutRef.current);
    setSubmitArmed(false);
    setSubmitting(true);
    try {
      const updated = await api.submitApplication(activeApplicationId);
      setRows((prev) => prev.map((r) => (r.id === activeApplicationId ? updated : r)));
    } catch (e) {
      setError(String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const handleClearSessionClick = async () => {
    if (!clearSessionArmed) {
      setClearSessionArmed(true);
      setClearSessionText("");
      clearSessionArmTimeoutRef.current = setTimeout(() => {
        setClearSessionArmed(false);
        setClearSessionText("");
      }, CLEAR_SESSION_ARM_TIMEOUT_MS);
      return;
    }
    if (clearSessionText !== CLEAR_SESSION_PHRASE) return;
    if (clearSessionArmTimeoutRef.current) clearTimeout(clearSessionArmTimeoutRef.current);
    setClearingSession(true);
    try {
      await api.clearSession();
      // every id-keyed cache (docs, drafts, initial-seed guard) lives in this component
      // and its parent - a reload is the simplest way to reset all of it at once
      window.location.reload();
    } catch (e) {
      setError(String(e));
      setClearingSession(false);
    }
  };

  const handleAddRow = async () => {
    setAddingRow(true);
    try {
      const created = await api.createApplication({});
      setRows((prev) => [...prev, created]);
    } catch (e) {
      setError(String(e));
    } finally {
      setAddingRow(false);
    }
  };

  const handleDocSave = async (appId: string, kind: DocumentKind, content: string) => {
    onDocsUpdated(appId, { ...(docsByAppId[appId] ?? { resume: null, cover_letter: null, free_response: [] }), [kind]: content });
    try {
      await api.saveApplicationDocument(appId, kind, content);
    } catch (e) {
      setError(String(e));
    }
  };

  const handleFreeResponseSave = async (appId: string, index: number, answer: string) => {
    const entries = docsByAppId[appId]?.free_response ?? [];
    const updated = entries.map((e, i) => (i === index ? { ...e, answer } : e));
    onDocsUpdated(appId, { ...(docsByAppId[appId] ?? { resume: null, cover_letter: null, free_response: [] }), free_response: updated });
    try {
      await api.saveFreeResponses(appId, updated);
    } catch (e) {
      setError(String(e));
    }
  };

  if (loading) return <p>Loading...</p>;

  return (
    <div>
      <div className="tracker-table-wrap">
        <table className="tracker-table">
          <thead>
            <tr>
              <th></th>
              {COLUMNS.flatMap((c) =>
                c.key === "position_title"
                  ? [
                      <th key={c.key}>{c.label}</th>,
                      <th key="documents">Documents</th>,
                    ]
                  : [<th key={c.key}>{c.label}</th>],
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className={row.id === activeApplicationId ? "row-active" : undefined}>
                <td>
                  <input
                    type="checkbox"
                    checked={row.id === activeApplicationId}
                    onChange={() => toggleRowSelected(row)}
                  />
                </td>
                {COLUMNS.flatMap((c) => {
                  const cell = (
                    <td key={c.key}>
                      {c.key === "rating" ? (
                        <div className="star-rating">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button
                              key={n}
                              type="button"
                              className={n <= (row.rating ?? 0) ? "star filled" : "star"}
                              aria-label={`Rate ${n} star${n === 1 ? "" : "s"}`}
                              onClick={() => handleFieldChange(row.id, "rating", row.rating === n ? "" : String(n))}
                            >
                              ★
                            </button>
                          ))}
                        </div>
                      ) : c.key === "status" ? (
                        <select
                          value={row.status ?? ""}
                          onChange={(e) => handleFieldChange(row.id, c.key, e.target.value)}
                        >
                          <option value="">—</option>
                          {STATUS_OPTIONS.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      ) : c.key === "date_applied" ? (
                        <input
                          type="date"
                          value={row.date_applied ?? ""}
                          onChange={(e) => handleFieldChange(row.id, c.key, e.target.value)}
                        />
                      ) : c.key === "referral" ? (
                        <select
                          value={row.referral === null ? "" : String(row.referral)}
                          onChange={(e) => handleFieldChange(row.id, c.key, e.target.value)}
                        >
                          <option value="">—</option>
                          <option value="true">Yes</option>
                          <option value="false">No</option>
                        </select>
                      ) : c.key === "notes" ? (
                        <button type="button" className="notes-cell-button" onClick={() => setNotesEditorId(row.id)}>
                          {row.notes ? row.notes : <span className="notes-placeholder">+ Add note</span>}
                        </button>
                      ) : (
                        <input
                          placeholder={
                            c.key === "company_name" ? "Company" : c.key === "position_title" ? "Role" : undefined
                          }
                          value={(row[c.key] as string | number | null) ?? ""}
                          onChange={(e) => handleFieldChange(row.id, c.key, e.target.value)}
                        />
                      )}
                    </td>
                  );

                  if (c.key !== "position_title") return [cell];

                  const docs = docsByAppId[row.id];
                  const keywords = draftByAppId[row.id]?.keywords;
                  const hasKeywords = !!keywords && keywords.length > 0;
                  const hasFreeResponses = !!docs?.free_response?.some((e) => e.answer);
                  const documentsCell = (
                    <td key="documents" className="documents-cell">
                      <div className="doc-pills">
                        <button
                          type="button"
                          className={hasKeywords ? "doc-pill filled" : "doc-pill"}
                          title={hasKeywords ? "Keywords" : "No keywords saved yet"}
                          disabled={!hasKeywords}
                          onClick={() => setKeywordsEditorId(row.id)}
                        >
                          K
                        </button>
                        {DOC_KINDS.map((d) => (
                          <button
                            key={d.key}
                            type="button"
                            className={docs?.[d.key] ? "doc-pill filled" : "doc-pill"}
                            title={docs?.[d.key] ? d.title : `No ${d.title.toLowerCase()} saved yet`}
                            disabled={!docs?.[d.key]}
                            onClick={() => setDocEditor({ appId: row.id, kind: d.key })}
                          >
                            {d.label}
                          </button>
                        ))}
                        <button
                          type="button"
                          className={hasFreeResponses ? "doc-pill filled" : "doc-pill"}
                          title={hasFreeResponses ? "Free Response" : "No free response saved yet"}
                          disabled={!hasFreeResponses}
                          onClick={() => setFreeResponseEditorId(row.id)}
                        >
                          FR
                        </button>
                      </div>
                    </td>
                  );

                  return [cell, documentsCell];
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="tracker-toolbar">
        <button type="button" className="add-row-button" onClick={handleAddRow} disabled={addingRow}>
          {addingRow ? "Adding..." : "+ Add Row"}
        </button>
        <button onClick={handleClearRow} disabled={!activeApplicationId || clearing}>
          {clearing ? "Clearing..." : "Clear Row"}
        </button>
        <button
          onClick={handleSubmitClick}
          disabled={!activeApplicationId || !!activeRow?.submitted || submitting}
        >
          {submitting
            ? "Submitting..."
            : activeRow?.submitted
              ? "Submitted"
              : submitArmed
                ? "Click again to confirm — cannot be undone"
                : "Submit"}
        </button>
        <button
          type="button"
          className="clear-session-button"
          onClick={handleClearSessionClick}
          disabled={clearingSession || (clearSessionArmed && clearSessionText !== CLEAR_SESSION_PHRASE)}
          title="Dev only: wipes every application and generated document. Career context and master resume are untouched."
        >
          {clearingSession ? "Clearing session..." : clearSessionArmed ? "Confirm wipe" : "Clear Session (dev)"}
        </button>
        {clearSessionArmed && (
          <input
            autoFocus
            className="clear-session-confirm-input"
            placeholder={`Type "${CLEAR_SESSION_PHRASE}" to confirm`}
            value={clearSessionText}
            onChange={(e) => setClearSessionText(e.target.value)}
          />
        )}
        {error && <span className="error">{error}</span>}
      </div>

      {notesEditorId && (
        <NotesModal
          row={rows.find((r) => r.id === notesEditorId)!}
          onChange={(value) => handleFieldChange(notesEditorId, "notes", value)}
          onClose={() => setNotesEditorId(null)}
        />
      )}

      {docEditor && (() => {
        const editorRow = rows.find((r) => r.id === docEditor.appId)!;
        const editorDraft = draftByAppId[docEditor.appId];
        return (
          <DocumentModal
            title={DOC_KINDS.find((d) => d.key === docEditor.kind)!.title}
            kind={docEditor.kind}
            applicationId={docEditor.appId}
            row={editorRow}
            value={docsByAppId[docEditor.appId]?.[docEditor.kind] ?? ""}
            resumeMeta={editorDraft?.keywords ? editorDraft : undefined}
            readOnly={!!editorRow.submitted}
            onChange={(value) => handleDocSave(docEditor.appId, docEditor.kind, value)}
            onClose={() => setDocEditor(null)}
          />
        );
      })()}

      {keywordsEditorId && (
        <KeywordsModal
          row={rows.find((r) => r.id === keywordsEditorId)!}
          keywords={draftByAppId[keywordsEditorId]?.keywords ?? null}
          onClose={() => setKeywordsEditorId(null)}
        />
      )}

      {freeResponseEditorId && (() => {
        const editorRow = rows.find((r) => r.id === freeResponseEditorId)!;
        return (
          <FreeResponseModal
            row={editorRow}
            entries={docsByAppId[freeResponseEditorId]?.free_response ?? []}
            readOnly={!!editorRow.submitted}
            onChange={(index, answer) => handleFreeResponseSave(freeResponseEditorId, index, answer)}
            onClose={() => setFreeResponseEditorId(null)}
          />
        );
      })()}
    </div>
  );
}

function NotesModal({
  row,
  onChange,
  onClose,
}: {
  row: Application;
  onChange: (value: string) => void;
  onClose: () => void;
}) {
  useEscapeToClose(onClose);

  const title = [row.position_title, row.company_name].filter(Boolean).join(" at ") || "Notes";

  return (
    <div className="notes-modal-backdrop" onClick={onClose}>
      <div className="notes-modal" onClick={(e) => e.stopPropagation()}>
        <div className="notes-modal-header">
          <h3>{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <textarea
          autoFocus
          rows={12}
          placeholder="Write notes here..."
          value={row.notes ?? ""}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </div>
  );
}

function KeywordsModal({
  row,
  keywords,
  onClose,
}: {
  row: Application;
  keywords: string[] | null;
  onClose: () => void;
}) {
  useEscapeToClose(onClose);

  const title = [row.position_title, row.company_name].filter(Boolean).join(" at ") || "Keywords";
  const visible = (keywords ?? []).map((k) => k.trim()).filter(Boolean);

  return (
    <div className="notes-modal-backdrop" onClick={onClose}>
      <div className="notes-modal" onClick={(e) => e.stopPropagation()}>
        <div className="notes-modal-header">
          <h3>
            {title}
            <span className="notes-modal-subtitle"> — Keywords</span>
          </h3>
          <button type="button" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {visible.length > 0 ? (
          <ul className="keywords-view-list">
            {visible.map((k, i) => (
              <li key={i}>{k}</li>
            ))}
          </ul>
        ) : (
          <p className="notes-placeholder">
            No keywords saved yet — extract or add them in the Tailor panel with this row active.
          </p>
        )}
      </div>
    </div>
  );
}

function FreeResponseModal({
  row,
  entries,
  readOnly,
  onChange,
  onClose,
}: {
  row: Application;
  entries: FreeResponseEntry[];
  readOnly?: boolean;
  onChange: (index: number, answer: string) => void;
  onClose: () => void;
}) {
  useEscapeToClose(onClose);
  const [activeIndex, setActiveIndex] = useState(0);

  const title = [row.position_title, row.company_name].filter(Boolean).join(" at ") || "Free Response";
  const clampedIndex = Math.min(activeIndex, Math.max(entries.length - 1, 0));
  const active = entries[clampedIndex];
  const copy = () => active?.answer && navigator.clipboard.writeText(active.answer);

  return (
    <div className="notes-modal-backdrop" onClick={onClose}>
      <div className="notes-modal" onClick={(e) => e.stopPropagation()}>
        <div className="notes-modal-header">
          <h3>
            {title}
            <span className="notes-modal-subtitle"> — Free Response</span>
          </h3>
          <button type="button" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {entries.length === 0 ? (
          <p className="notes-placeholder">
            No free response saved yet — generate one in the Tailor panel with this row active.
          </p>
        ) : (
          <>
            <div className="free-response-tabs">
              {entries.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  className={i === clampedIndex ? "free-response-tab active" : "free-response-tab"}
                  onClick={() => setActiveIndex(i)}
                >
                  {i + 1}
                </button>
              ))}
            </div>
            <p className="free-response-view-question">{active.question || "(no question text)"}</p>
            <textarea
              autoFocus
              rows={12}
              readOnly={readOnly}
              placeholder="No answer generated yet — generate one in the Tailor panel with this row active."
              value={active.answer ?? ""}
              onChange={readOnly ? undefined : (e) => onChange(clampedIndex, e.target.value)}
            />
            <div className="document-modal-actions">
              <button type="button" onClick={copy} disabled={!active.answer}>
                Copy
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function DocumentModal({
  title,
  kind,
  applicationId,
  row,
  value,
  resumeMeta,
  readOnly,
  onChange,
  onClose,
}: {
  title: string;
  kind: DocumentKind;
  applicationId: string;
  row: Application;
  value: string;
  resumeMeta?: TailoringDraft;
  readOnly?: boolean;
  onChange: (value: string) => void;
  onClose: () => void;
}) {
  useEscapeToClose(onClose);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const subtitle = [row.position_title, row.company_name].filter(Boolean).join(" at ");
  const copy = () => value && navigator.clipboard.writeText(value);

  const downloadResumeDocx = async () => {
    setExportError(null);
    setExporting(true);
    try {
      await api.downloadResumeDocx(applicationId, resumeMeta);
    } catch (e) {
      setExportError(String(e));
    } finally {
      setExporting(false);
    }
  };

  const exportCoverLetterDocx = async () => {
    setExportError(null);
    setExporting(true);
    try {
      await api.exportCoverLetterDocx(applicationId, value);
    } catch (e) {
      setExportError(String(e));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="notes-modal-backdrop" onClick={onClose}>
      <div className="notes-modal notes-modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="notes-modal-header">
          <h3>
            {title}
            {subtitle && <span className="notes-modal-subtitle"> — {subtitle}</span>}
          </h3>
          <button type="button" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="document-modal-split">
          <textarea
            className="document-modal-markdown"
            autoFocus
            rows={16}
            readOnly={readOnly}
            placeholder={`No ${title.toLowerCase()} saved yet — generate one in the Tailor panel with this row active.`}
            value={value}
            onChange={readOnly ? undefined : (e) => onChange(e.target.value)}
          />
          <DocxPreviewPane applicationId={applicationId} kind={kind} content={value} />
        </div>
        {exportError && <p className="error">{exportError}</p>}
        <div className="document-modal-actions">
          <button type="button" onClick={copy} disabled={!value}>
            Copy
          </button>
          {kind === "resume" && (
            <button type="button" onClick={downloadResumeDocx} disabled={!value || exporting}>
              {exporting ? "Downloading..." : "Download .docx"}
            </button>
          )}
          {kind === "cover_letter" && (
            <button type="button" onClick={exportCoverLetterDocx} disabled={!value || exporting}>
              {exporting ? "Exporting..." : "Export as .docx"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function DocxPreviewPane({
  applicationId,
  kind,
  content,
}: {
  applicationId: string;
  kind: DocumentKind;
  content: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const requestIdRef = useRef(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    const timeout = setTimeout(async () => {
      try {
        const blob =
          kind === "resume"
            ? await api.previewResumeDocx(applicationId, content)
            : await api.previewCoverLetterDocx(applicationId, content);
        if (requestId !== requestIdRef.current || !containerRef.current) return;
        containerRef.current.innerHTML = "";
        await renderAsync(blob, containerRef.current, containerRef.current, { inWrapper: true });
        if (requestId === requestIdRef.current) setError(null);
      } catch (e) {
        if (requestId === requestIdRef.current) setError(String(e));
      }
    }, DOCX_PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timeout);
  }, [applicationId, kind, content]);

  return (
    <div className="docx-preview-pane">
      {error && <p className="error">{error}</p>}
      <div ref={containerRef} className="docx-preview-container" />
    </div>
  );
}
