const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8000";

export interface Application {
  id: string;
  rating: number | null;
  status: string | null;
  date_applied: string | null;
  company_name: string | null;
  position_title: string | null;
  team: string | null;
  referral: boolean | null;
  listing_link: string | null;
  salary: string | null;
  location: string | null;
  point_of_contact: string | null;
  notes: string | null;
  submitted: boolean | null;
}

export type ApplicationInput = Omit<Application, "id">;

// resume/cover letter are each a single generated document; free response is a list
// (see FreeResponseEntry) since an application can have several questions.
export type DocumentKind = "resume" | "cover_letter";
export type TailoringMode = "resume" | "cover_letter" | "free_response";

export interface FreeResponseEntry {
  question: string;
  answer: string | null;
}

export interface Documents {
  resume: string | null;
  cover_letter: string | null;
  free_response: FreeResponseEntry[];
}

// per-application tailoring draft, persisted to disk so it survives switching rows,
// page reloads, and backend restarts
export interface TailoringDraft {
  mode: TailoringMode;
  job_description: string;
  keywords: string[] | null;
  fit_note: string | null;
  // which entry in this application's documents.free_response list the Tailor panel
  // currently shows - the question/answer pairs themselves live there, not here
  active_free_response_index: number;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${init?.method ?? "GET"} ${path} failed: ${res.status} ${body}`);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

async function requestBlob(path: string, init?: RequestInit): Promise<Blob> {
  const res = await fetch(`${API_URL}${path}`, init);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${init?.method ?? "GET"} ${path} failed: ${res.status} ${body}`);
  }
  return res.blob();
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// shared by the live preview pane and the actual download/export button, so both always
// render through the exact same backend code path - no separate preview formatting to
// drift out of sync with what gets downloaded.
function fetchResumeDocxPreview(applicationId: string, content: string): Promise<Blob> {
  return requestBlob(`/applications/${applicationId}/documents/resume/docx/preview`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
  });
}

function fetchCoverLetterDocx(applicationId: string, content: string): Promise<Blob> {
  return requestBlob(`/applications/${applicationId}/documents/cover_letter/docx`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
  });
}

export const api = {
  health: () => request<{ status: string }>("/health"),

  listApplications: () => request<Application[]>("/applications"),
  createApplication: (data: Partial<ApplicationInput>) =>
    request<Application>("/applications", { method: "POST", body: JSON.stringify(data) }),
  updateApplication: (id: string, data: Partial<ApplicationInput>) =>
    request<Application>(`/applications/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteApplication: (id: string) => request<void>(`/applications/${id}`, { method: "DELETE" }),
  // dev-only: wipes every application + its generated documents, leaves career context/master resume alone
  clearSession: () => request<void>("/applications/clear-session", { method: "POST" }),

  extractResumeKeywords: (jobDescription: string) =>
    request<{ keywords: string[] }>("/generate/resume/keywords", {
      method: "POST",
      body: JSON.stringify({ job_description: jobDescription }),
    }),
  generateResume: (jobDescription: string, keywords: string[]) =>
    request<{ content: string; fit_note: string | null }>("/generate/resume", {
      method: "POST",
      body: JSON.stringify({ job_description: jobDescription, keywords }),
    }),
  generateCoverLetter: (jobDescription: string) =>
    request<{ content: string }>("/generate/cover-letter", {
      method: "POST",
      body: JSON.stringify({ job_description: jobDescription }),
    }),
  generateFreeResponse: (jobDescription: string, question: string) =>
    request<{ content: string }>("/generate/free-response", {
      method: "POST",
      body: JSON.stringify({ job_description: jobDescription, question }),
    }),

  getApplicationDocuments: (applicationId: string) =>
    request<Documents>(`/applications/${applicationId}/documents`),
  saveApplicationDocument: (applicationId: string, kind: DocumentKind, content: string) =>
    request<{ content: string }>(`/applications/${applicationId}/documents/${kind}`, {
      method: "PUT",
      body: JSON.stringify({ content }),
    }),
  saveFreeResponses: (applicationId: string, entries: FreeResponseEntry[]) =>
    request<{ entries: FreeResponseEntry[] }>(`/applications/${applicationId}/documents/free_response`, {
      method: "PUT",
      body: JSON.stringify({ entries }),
    }),

  getDraft: (applicationId: string) => request<TailoringDraft>(`/applications/${applicationId}/documents/draft`),
  saveDraft: (applicationId: string, draft: TailoringDraft) =>
    request<TailoringDraft>(`/applications/${applicationId}/documents/draft`, {
      method: "PUT",
      body: JSON.stringify(draft),
    }),
  submitApplication: (applicationId: string) =>
    request<Application>(`/applications/${applicationId}/submit`, { method: "POST" }),

  // the resume docx endpoint's shrink loop needs the job description + keyword list a
  // resume was last generated from, hence accepting the draft directly here.
  downloadResumeDocx: async (
    applicationId: string,
    meta?: Pick<TailoringDraft, "job_description" | "keywords">,
  ) => {
    const params = new URLSearchParams();
    if (meta?.keywords?.length) {
      params.set("job_description", meta.job_description);
      meta.keywords.forEach((k) => params.append("keywords", k));
    }
    const qs = params.toString();
    const blob = await requestBlob(
      `/applications/${applicationId}/documents/resume/docx${qs ? `?${qs}` : ""}`,
    );
    saveBlob(blob, `resume_${applicationId}.docx`);
  },

  exportCoverLetterDocx: async (applicationId: string, content: string) => {
    const blob = await fetchCoverLetterDocx(applicationId, content);
    saveBlob(blob, `cover_letter_${applicationId}.docx`);
  },

  // live preview pane: pure renders, no persistence, no AI calls - safe to call on every
  // debounced edit
  previewResumeDocx: fetchResumeDocxPreview,
  previewCoverLetterDocx: fetchCoverLetterDocx,
};
