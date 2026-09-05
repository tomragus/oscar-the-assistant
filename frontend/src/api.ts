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
}

export type ApplicationInput = Omit<Application, "id">;

export type DocumentKind = "resume" | "cover_letter" | "free_response";

export interface Documents {
  resume: string | null;
  cover_letter: string | null;
  free_response: string | null;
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

export const api = {
  health: () => request<{ status: string }>("/health"),

  listApplications: () => request<Application[]>("/applications"),
  createApplication: (data: Partial<ApplicationInput>) =>
    request<Application>("/applications", { method: "POST", body: JSON.stringify(data) }),
  updateApplication: (id: string, data: Partial<ApplicationInput>) =>
    request<Application>(`/applications/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteApplication: (id: string) => request<void>(`/applications/${id}`, { method: "DELETE" }),

  generateResume: (jobDescription: string) =>
    request<{ content: string }>("/generate/resume", {
      method: "POST",
      body: JSON.stringify({ job_description: jobDescription }),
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
};
