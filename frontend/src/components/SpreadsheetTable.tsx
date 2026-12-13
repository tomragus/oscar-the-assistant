import { useEffect, useRef, useState } from "react";
import {
  api,
  applicationLabel,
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

// the "documents" pill-row column isn't a real Application field - it's spliced in once
// here, right after Position Title, so the colgroup/header/body renders all iterate one
// list instead of each re-deriving where it goes.
const DOCUMENTS_COLUMN = { key: "documents", label: "Documents" } as const;
type VisualColumn = (typeof COLUMNS)[number] | typeof DOCUMENTS_COLUMN;
const VISUAL_COLUMNS: VisualColumn[] = COLUMNS.flatMap((c) =>
  c.key === "position_title" ? [c, DOCUMENTS_COLUMN] : [c],
);

const STATUS_OPTIONS = ["applied", "initial call", "interviews", "role filled", "offer", "rejected", "ghosted"];

// statuses that mean this application is no longer active - the row stays (the user
// deletes it manually if/when they want it gone) but is visually crossed out as a signal
// it's out of the running.
const INACTIVE_STATUSES = new Set(["rejected", "ghosted", "role filled"]);

// how often the open table picks up rows added outside the app (e.g. by Claude via the API)
const LIVE_REFRESH_MS = 3000;

// people paste links without a scheme (e.g. "linkedin.com/jobs/123"), which browsers
// treat as relative to the current page rather than as a URL to visit
function normalizeUrl(value: string): string {
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

// table-layout is fixed (see .tracker-table), so every column needs an explicit starting
// width - "auto" layout looked like it supported per-column resize widths, but real cell
// content silently overrides a <col> width hint once any row exists, so dragging appeared
// to do nothing the moment the tracker had actual data in it.
const DEFAULT_COLUMN_WIDTHS: Record<string, number> = {
  rating: 130,
  status: 130,
  date_applied: 130,
  company_name: 200,
  position_title: 200,
  documents: 150,
  team: 140,
  referral: 90,
  listing_link: 200,
  salary: 110,
  location: 160,
  point_of_contact: 180,
  notes: 160,
};

const COLUMN_WIDTHS_STORAGE_KEY = "tracker-column-widths";
const MIN_COLUMN_WIDTH = 50;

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
  onFreeResponsesChange: (id: string, entries: FreeResponseEntry[]) => void;
}

export default function SpreadsheetTable({
  activeApplicationId,
  onActiveApplicationChange,
  docsByAppId,
  onDocsUpdated,
  draftByAppId,
  onDraftFetched,
  onFreeResponsesChange,
}: SpreadsheetTableProps) {
  const [rows, setRows] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [addingRow, setAddingRow] = useState(false);
  const [notesEditorId, setNotesEditorId] = useState<string | null>(null);
  const [keywordsEditorId, setKeywordsEditorId] = useState<string | null>(null);
  const [freeResponseEditorId, setFreeResponseEditorId] = useState<string | null>(null);
  const [submitArmed, setSubmitArmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submitArmTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [clearSessionArmed, setClearSessionArmed] = useState(false);
  const [clearSessionText, setClearSessionText] = useState("");
  const [clearingSession, setClearingSession] = useState(false);
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem(COLUMN_WIDTHS_STORAGE_KEY);
      return { ...DEFAULT_COLUMN_WIDTHS, ...(raw ? JSON.parse(raw) : {}) };
    } catch {
      return { ...DEFAULT_COLUMN_WIDTHS };
    }
  });
  const clearSessionArmTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // StrictMode double-invokes mount effects in dev; without this guard, both invocations
  // would independently see zero applications and each seed their own 5 rows.
  const initializedRef = useRef(false);
  // row ids whose docs/draft have already been fetched, so live refresh only loads new rows
  const knownIdsRef = useRef<Set<string>>(new Set());

  const loadRowExtras = (id: string) => {
    knownIdsRef.current.add(id);
    api
      .getApplicationDocuments(id)
      .then((docs) => onDocsUpdated(id, docs))
      .catch(() => {});
    api
      .getDraft(id)
      .then((draft) => onDraftFetched(id, draft))
      .catch(() => {});
  };

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    api
      .listApplications()
      .then(async (apps) => {
        if (apps.length === 0) {
          const seeded = await Promise.all(Array.from({ length: INITIAL_ROW_COUNT }, () => api.createApplication({})));
          seeded.forEach((a) => knownIdsRef.current.add(a.id));
          setRows(seeded);
          return;
        }
        setRows(apps);
        apps.forEach((a) => loadRowExtras(a.id));
      })
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
    // fetch once on mount; onDocsUpdated/onDraftFetched are stable parent callbacks
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // pick up rows added or changed outside the app (e.g. by Claude through the API) while the
  // tab is open. Skipped while a cell or editor is in use: cells save on every keystroke, so
  // a refresh mid-typing could briefly revert what was just typed.
  const editorOpen = notesEditorId !== null || keywordsEditorId !== null || freeResponseEditorId !== null;
  useEffect(() => {
    if (loading) return;
    const refresh = () => {
      const el = document.activeElement;
      const typing =
        el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
      if (document.visibilityState !== "visible" || editorOpen || typing) return;
      api
        .listApplications()
        .then((apps) => {
          // reuse unchanged row objects so the active row isn't re-set on every poll
          setRows((prev) => {
            const prevById = new Map(prev.map((r) => [r.id, r]));
            const next = apps.map((a) => {
              const old = prevById.get(a.id);
              return old && JSON.stringify(old) === JSON.stringify(a) ? old : a;
            });
            return next.length === prev.length && next.every((r, i) => r === prev[i]) ? prev : next;
          });
          apps.filter((a) => !knownIdsRef.current.has(a.id)).forEach((a) => loadRowExtras(a.id));
        })
        .catch(() => {});
    };
    const timer = setInterval(refresh, LIVE_REFRESH_MS);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
    // loadRowExtras only calls stable parent callbacks
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, editorOpen]);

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
      knownIdsRef.current.add(created.id);
      // a live refresh may have already picked this row up while the request was in flight
      setRows((prev) => (prev.some((r) => r.id === created.id) ? prev : [...prev, created]));
    } catch (e) {
      setError(String(e));
    } finally {
      setAddingRow(false);
    }
  };

  // drag-to-resize a column header, Excel-style - widths persist across reloads via
  // localStorage since there's no server-side concept of "how the tracker looks"
  const startColumnResize = (e: React.MouseEvent<HTMLSpanElement>, key: string) => {
    e.preventDefault();
    const th = e.currentTarget.closest("th");
    const startWidth = th?.getBoundingClientRect().width ?? columnWidths[key] ?? 120;
    const startX = e.clientX;
    document.body.style.userSelect = "none";

    const onMove = (ev: MouseEvent) => {
      const width = Math.max(MIN_COLUMN_WIDTH, startWidth + (ev.clientX - startX));
      setColumnWidths((prev) => ({ ...prev, [key]: width }));
    };
    const onUp = () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.body.style.userSelect = "";
      setColumnWidths((prev) => {
        try {
          localStorage.setItem(COLUMN_WIDTHS_STORAGE_KEY, JSON.stringify(prev));
        } catch {
          // localStorage can throw in private-browsing/storage-full edge cases - the
          // resize itself already worked, so just skip persisting it this time
        }
        return prev;
      });
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  };

  const handleFreeResponseSave = (appId: string, index: number, answer: string) => {
    const entries = docsByAppId[appId]?.free_response ?? [];
    const updated = entries.map((e, i) => (i === index ? { ...e, answer } : e));
    onFreeResponsesChange(appId, updated);
  };

  if (loading) return <p>Loading...</p>;

  const resizableHeader = (key: string, label: string) => (
    <th key={key} style={{ width: columnWidths[key] }}>
      {label}
      <span className="col-resize-handle" onMouseDown={(e) => startColumnResize(e, key)} />
    </th>
  );

  const renderDocumentsCell = (row: Application) => {
    const docs = docsByAppId[row.id];
    const keywords = draftByAppId[row.id]?.keywords;
    const hasKeywords = !!keywords && keywords.length > 0;
    const hasFreeResponses = !!docs?.free_response?.some((e) => e.answer);
    return (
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
          {DOC_KINDS.map((d) => {
            const generated = !!docs?.[d.key];
            const downloadUrl = d.key === "resume" ? api.resumeDownloadUrl(row.id) : api.coverLetterDownloadUrl(row.id);
            return generated ? (
              <a
                key={d.key}
                className="doc-pill filled"
                title={`Download ${d.title}`}
                href={downloadUrl}
              >
                {d.label}
              </a>
            ) : (
              <span key={d.key} className="doc-pill" title={`No ${d.title.toLowerCase()} generated yet`}>
                {d.label}
              </span>
            );
          })}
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
  };

  const renderFieldCell = (row: Application, c: { key: keyof Application; label: string }) => (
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
        <select value={row.status ?? ""} onChange={(e) => handleFieldChange(row.id, c.key, e.target.value)}>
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
      ) : c.key === "listing_link" ? (
        <div className="listing-link-cell">
          <input
            className="cell-text-input"
            placeholder="Paste a link"
            value={row.listing_link ?? ""}
            onChange={(e) => handleFieldChange(row.id, c.key, e.target.value)}
          />
          {row.listing_link?.trim() && (
            <a
              href={normalizeUrl(row.listing_link.trim())}
              target="_blank"
              rel="noopener noreferrer"
              className="listing-link-open"
              title="Open listing"
            >
              ↗
            </a>
          )}
        </div>
      ) : (
        <input
          className="cell-text-input"
          placeholder={c.key === "company_name" ? "Company" : c.key === "position_title" ? "Role" : undefined}
          value={(row[c.key] as string | number | null) ?? ""}
          onChange={(e) => handleFieldChange(row.id, c.key, e.target.value)}
        />
      )}
    </td>
  );

  return (
    <div>
      <div className="tracker-table-wrap">
        <table className="tracker-table">
          <colgroup>
            <col style={{ width: 36 }} />
            {VISUAL_COLUMNS.map((c) => (
              <col key={c.key} style={{ width: columnWidths[c.key] }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th></th>
              {VISUAL_COLUMNS.map((c) => resizableHeader(c.key, c.label))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className={[
                  row.id === activeApplicationId ? "row-active" : "",
                  row.status && INACTIVE_STATUSES.has(row.status) ? "row-inactive" : "",
                ]
                  .filter(Boolean)
                  .join(" ") || undefined}
              >
                <td>
                  <input
                    type="checkbox"
                    checked={row.id === activeApplicationId}
                    onChange={() => toggleRowSelected(row)}
                  />
                </td>
                {VISUAL_COLUMNS.map((c) =>
                  c.key === "documents" ? renderDocumentsCell(row) : renderFieldCell(row, c),
                )}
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

  const title = applicationLabel(row, "Notes");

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

  const title = applicationLabel(row, "Keywords");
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

  const title = applicationLabel(row, "Free Response");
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

