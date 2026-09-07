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
  resume: boolean;
  cover_letter: boolean;
  free_response: FreeResponseEntry[];
}

export interface FitCheck {
  verdict: string;
  justification: string;
}

// per-application tailoring draft, persisted to disk so it survives switching rows,
// page reloads, and backend restarts
export interface TailoringDraft {
  mode: TailoringMode;
  job_description: string;
  keywords: string[] | null;
  // independent of resume generation - assesses the job description against career
  // context directly; cleared whenever the job description changes
  fit_check: FitCheck | null;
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

// filesystem-unsafe characters stripped, remaining whitespace collapsed to underscores
function slugifyForFilename(text: string): string {
  return text
    .trim()
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, "_");
}

// "Tom_Ragus_{Company}_{Position}_{CV|Cover_Letter}.docx" - company/position segments are
// omitted (not placeholder-filled) when that field is blank on the application row
function docFilename(companyName: string | null, positionTitle: string | null, suffix: string): string {
  const parts = ["Tom_Ragus"];
  if (companyName?.trim()) parts.push(slugifyForFilename(companyName));
  if (positionTitle?.trim()) parts.push(slugifyForFilename(positionTitle));
  parts.push(suffix);
  return `${parts.join("_")}.docx`;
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
  generateFreeResponse: (jobDescription: string, question: string) =>
    request<{ content: string }>("/generate/free-response", {
      method: "POST",
      body: JSON.stringify({ job_description: jobDescription, question }),
    }),
  checkFit: (jobDescription: string) =>
    request<FitCheck>("/generate/fit-check", {
      method: "POST",
      body: JSON.stringify({ job_description: jobDescription }),
    }),

  // fused generate+persist: the backend calls the AI, renders straight to .docx, and
  // saves it server-side - the frontend never sees Markdown for these two document types.
  generateResumeDocx: (applicationId: string, jobDescription: string, keywords: string[]) =>
    request<void>(`/applications/${applicationId}/documents/resume/generate`, {
      method: "POST",
      body: JSON.stringify({ job_description: jobDescription, keywords }),
    }),
  generateCoverLetterDocx: (applicationId: string, jobDescription: string) =>
    request<void>(`/applications/${applicationId}/documents/cover_letter/generate`, {
      method: "POST",
      body: JSON.stringify({ job_description: jobDescription }),
    }),

  getApplicationDocuments: (applicationId: string) =>
    request<Documents>(`/applications/${applicationId}/documents`),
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

  downloadResumeDocx: async (applicationId: string, companyName: string | null, positionTitle: string | null) => {
    const blob = await requestBlob(`/applications/${applicationId}/documents/resume/docx`);
    saveBlob(blob, docFilename(companyName, positionTitle, "CV"));
  },

  exportCoverLetterDocx: async (applicationId: string, companyName: string | null, positionTitle: string | null) => {
    const blob = await requestBlob(`/applications/${applicationId}/documents/cover_letter/docx`);
    saveBlob(blob, docFilename(companyName, positionTitle, "Cover_Letter"));
  },
};
