import { useEffect, useRef, useState } from "react";
import { api, type Application, type ApplicationInput, type DocumentKind, type Documents } from "../api";

const BLANK_ROWS = 5;
const TEMP_PREFIX = "temp-";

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
  { key: "free_response", label: "FR", title: "Free Response" },
];

const isTemp = (id: string) => id.startsWith(TEMP_PREFIX);

function useEscapeToClose(onClose: () => void) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);
}

function makeBlankRow(): Application {
  return {
    id: `${TEMP_PREFIX}${crypto.randomUUID()}`,
    rating: null,
    status: null,
    date_applied: null,
    company_name: "",
    position_title: "",
    team: null,
    referral: null,
    listing_link: null,
    salary: null,
    location: null,
    point_of_contact: null,
    notes: null,
  };
}

function coerce(key: keyof Application, raw: string): unknown {
  if (key === "rating") return raw === "" ? null : Number(raw);
  if (key === "referral") return raw === "" ? null : raw === "true";
  return raw;
}

function isBlank(row: Application): boolean {
  return COLUMNS.every((c) => row[c.key] === null || row[c.key] === "");
}

interface SpreadsheetTableProps {
  activeApplicationId: string | null;
  onActiveApplicationChange: (app: Application | null) => void;
  docsByAppId: Record<string, Documents>;
  onDocsUpdated: (id: string, docs: Documents) => void;
}

export default function SpreadsheetTable({
  activeApplicationId,
  onActiveApplicationChange,
  docsByAppId,
  onDocsUpdated,
}: SpreadsheetTableProps) {
  const [rows, setRows] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notesEditorId, setNotesEditorId] = useState<string | null>(null);
  const [docEditor, setDocEditor] = useState<{ appId: string; kind: DocumentKind } | null>(null);
  // tempId -> edits made while its create request is still in flight, applied once it resolves
  const pendingEdits = useRef<Map<string, Partial<ApplicationInput>>>(new Map());

  useEffect(() => {
    api
      .listApplications()
      .then((apps) => {
        setRows([...apps, ...Array.from({ length: BLANK_ROWS }, makeBlankRow)]);
        apps.forEach((a) => {
          api
            .getApplicationDocuments(a.id)
            .then((docs) => onDocsUpdated(a.id, docs))
            .catch(() => {});
        });
      })
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
    // fetch once on mount; onDocsUpdated is a stable parent callback
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // keep the parent's view of the active row's data (e.g. its label) fresh as it's edited
  useEffect(() => {
    if (!activeApplicationId) return;
    const row = rows.find((r) => r.id === activeApplicationId);
    if (row) onActiveApplicationChange(row);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, activeApplicationId]);

  const commitCreate = async (tempId: string, row: Application) => {
    const { id: _tempId, ...data } = row;
    try {
      const created = await api.createApplication(data as Partial<ApplicationInput>);
      setRows((prev) => prev.map((r) => (r.id === tempId ? { ...r, id: created.id } : r)));
      const queued = pendingEdits.current.get(tempId);
      pendingEdits.current.delete(tempId);
      if (queued && Object.keys(queued).length > 0) {
        await api.updateApplication(created.id, queued);
      }
    } catch (e) {
      setError(String(e));
      pendingEdits.current.delete(tempId);
    }
  };

  const handleFieldChange = (id: string, key: keyof Application, raw: string) => {
    const value = coerce(key, raw);
    const current = rows.find((r) => r.id === id);
    if (!current) return;
    const merged = { ...current, [key]: value };

    setRows((prev) => {
      const updated = prev.map((r) => (r.id === id ? merged : r));
      if (isTemp(id)) {
        const tempRows = updated.filter((r) => isTemp(r.id));
        const isLastTemp = tempRows[tempRows.length - 1]?.id === id;
        if (isLastTemp && !isBlank(merged)) {
          return [...updated, makeBlankRow()];
        }
      }
      return updated;
    });

    if (isTemp(id)) {
      if (pendingEdits.current.has(id)) {
        // a create for this row is already in flight; queue this edit for after it resolves
        pendingEdits.current.set(id, { ...pendingEdits.current.get(id), [key]: value });
      } else {
        pendingEdits.current.set(id, {});
        commitCreate(id, merged);
      }
    } else {
      api.updateApplication(id, { [key]: value } as Partial<ApplicationInput>).catch((e) => setError(String(e)));
    }
  };

  const toggleSelected = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDeleteSelected = async () => {
    const realIds = [...selected].filter((id) => !isTemp(id));
    try {
      await Promise.all(realIds.map((id) => api.deleteApplication(id)));
    } catch (e) {
      setError(String(e));
    }
    setRows((prev) => {
      const remaining = prev.filter((r) => !selected.has(r.id));
      const tempCount = remaining.filter((r) => isTemp(r.id)).length;
      const toAdd = Math.max(0, BLANK_ROWS - tempCount);
      return [...remaining, ...Array.from({ length: toAdd }, makeBlankRow)];
    });
    if (activeApplicationId && selected.has(activeApplicationId)) {
      onActiveApplicationChange(null);
    }
    setSelected(new Set());
  };

  const handleRowClick = (row: Application, e: React.MouseEvent) => {
    if (isTemp(row.id)) return;
    const target = e.target as HTMLElement;
    if (target.closest('input[type="checkbox"]') || target.closest(".notes-cell-button") || target.closest(".doc-pill")) {
      return;
    }
    onActiveApplicationChange(activeApplicationId === row.id ? null : row);
  };

  const handleDocSave = async (appId: string, kind: DocumentKind, content: string) => {
    onDocsUpdated(appId, { ...(docsByAppId[appId] ?? { resume: null, cover_letter: null, free_response: null }), [kind]: content });
    try {
      await api.saveApplicationDocument(appId, kind, content);
    } catch (e) {
      setError(String(e));
    }
  };

  if (loading) return <p>Loading...</p>;

  return (
    <div>
      <div className="tracker-toolbar">
        <button onClick={handleDeleteSelected} disabled={selected.size === 0}>
          Delete Selected ({selected.size})
        </button>
        {error && <span className="error">{error}</span>}
      </div>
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
              <tr
                key={row.id}
                className={row.id === activeApplicationId ? "row-active" : undefined}
                onClick={(e) => handleRowClick(row, e)}
              >
                <td>
                  <input type="checkbox" checked={selected.has(row.id)} onChange={() => toggleSelected(row.id)} />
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
                          value={(row[c.key] as string | number | null) ?? ""}
                          onChange={(e) => handleFieldChange(row.id, c.key, e.target.value)}
                        />
                      )}
                    </td>
                  );

                  if (c.key !== "position_title") return [cell];

                  const docs = docsByAppId[row.id];
                  const documentsCell = (
                    <td key="documents" className="documents-cell">
                      {!isTemp(row.id) && (
                        <div className="doc-pills">
                          {DOC_KINDS.map((d) => (
                            <button
                              key={d.key}
                              type="button"
                              className={docs?.[d.key] ? "doc-pill filled" : "doc-pill"}
                              title={d.title}
                              onClick={() => setDocEditor({ appId: row.id, kind: d.key })}
                            >
                              {d.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </td>
                  );

                  return [cell, documentsCell];
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {notesEditorId && (
        <NotesModal
          row={rows.find((r) => r.id === notesEditorId)!}
          onChange={(value) => handleFieldChange(notesEditorId, "notes", value)}
          onClose={() => setNotesEditorId(null)}
        />
      )}

      {docEditor && (
        <DocumentModal
          title={DOC_KINDS.find((d) => d.key === docEditor.kind)!.title}
          row={rows.find((r) => r.id === docEditor.appId)!}
          value={docsByAppId[docEditor.appId]?.[docEditor.kind] ?? ""}
          onChange={(value) => handleDocSave(docEditor.appId, docEditor.kind, value)}
          onClose={() => setDocEditor(null)}
        />
      )}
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

function DocumentModal({
  title,
  row,
  value,
  onChange,
  onClose,
}: {
  title: string;
  row: Application;
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
}) {
  useEscapeToClose(onClose);

  const subtitle = [row.position_title, row.company_name].filter(Boolean).join(" at ");
  const copy = () => value && navigator.clipboard.writeText(value);

  return (
    <div className="notes-modal-backdrop" onClick={onClose}>
      <div className="notes-modal" onClick={(e) => e.stopPropagation()}>
        <div className="notes-modal-header">
          <h3>
            {title}
            {subtitle && <span className="notes-modal-subtitle"> — {subtitle}</span>}
          </h3>
          <button type="button" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <textarea
          autoFocus
          rows={16}
          placeholder={`No ${title.toLowerCase()} saved yet — generate one in the Tailor panel with this row active.`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button type="button" onClick={copy} disabled={!value}>
          Copy
        </button>
      </div>
    </div>
  );
}
