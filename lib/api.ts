/** A DRM or BO attachment: an uploaded file or a Google Sheets link. */
export type ApiAttachment = {
  id: string;
  kind: "FILE" | "LINK";
  url: string;
  name: string;
  mimeType: string | null;
  sizeBytes: number | null;
  createdAt: string;
};

export type ApiTask = {
  id: string;
  taskNumber?: number;
  title: string;
  description: string | null;
  date: string;
  dueDate: string;
  actionPlan: string | null;
  actionPlanTdc: string | null;
  remarks: string | null;

  attachmentUrl: string | null;
  attachmentName: string | null;
  attachmentType: string | null;
  attachments?: ApiAttachment[];

  status: "Pending" | "Running" | "Completed" | "Overdue";
  priority?: string | null;

  // Monday meeting scheduling
  discussionFrequency?: "WEEKLY" | "FORTNIGHTLY" | "MONTHLY" | "NEXT_MONDAY" | "NEXT_MONTH" | "FLEXIBLE" | null;
  monthlyMondayOrdinal?: number | null;
  fortnightAnchor?: string | null;
  /** W / F1 / F2 / M, or the one-time frequency's name */
  reviewCode?: string | null;
  /** e.g. "Every Monday", "3rd Monday", "2nd Monday · alternate weeks", "9 Nov 2026" */
  allocatedMonday?: string | null;
  /** One-time frequencies: the allocated Monday (YYYY-MM-DD) */
  allocatedMondayDate?: string | null;
  lastDiscussedAt?: string | null;
  nextDiscussionDate?: string | null;
  scheduleState?: string;
  scheduleReason?: string | null;
  estimatedDiscussionMinutes?: number | null;
  isBlocked?: boolean;
  flaggedForReview?: boolean;
  latestReviewNote?: string | null;

  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  officer: {
    id: string;
    name: string;
    designation: string;
    email: string;
  };
  additionalAssignees: {
  id: string;
  name: string;
  designation: string;
  email: string;
}[];
officerUpdates: {
  id: string;
  actionPlan: string | null;
  /** The BO's own Action Plan Date (YYYY-MM-DD). */
  actionPlanDate?: string | null;
  remark: string | null;

  attachmentUrl: string | null;
  attachmentName: string | null;
  attachmentType: string | null;
  attachments?: ApiAttachment[];

  createdAt: string;
  updatedAt: string;

  officer: {
    id: string;
    name: string;
    designation: string;
    email: string;
  };
}[];


  offlinePending?: boolean;
  clientRequestId?: string;
  syncState?: "pending" | "syncing" | "failed";
  syncError?: string;
};

export type ApiUser = {
  id: string;
  name: string;
  email: string;
  designation: string;
  role: "ADMIN" | "OFFICER";
  avatar?: string | null;
  taskCount?: number;
  department?: string | null;
  isActive?: boolean;
  /** Signed in with a temporary password that must be changed first. */
  mustChangePassword?: boolean;
};

/** Where a signed-in user starts: the DRM dashboard, or the officers' portal. */
export function homePath(user: Pick<ApiUser, "role" | "mustChangePassword"> | null): string {
  if (!user) return "/";
  if (user.role === "ADMIN") return user.mustChangePassword ? "/settings" : "/dashboard";
  return user.mustChangePassword ? "/portal/profile?first=1" : "/portal";
}

export type ApiStats = {
  total: number;
  completed: number;
  pending: number;
  overdue: number;
  dueToday: ApiTask[];
  recentTasks: ApiTask[];
};

const TOKEN_KEY = "railwork_token";
const USER_KEY = "railwork_user";
const REMEMBER_KEY = "railwork_remember";
const OFFLINE_ACCESS_KEY = "railwork_offline_access";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function pickStorage(remember: boolean): StorageLike {
  return remember ? window.localStorage : window.sessionStorage;
}

function storageOf(key: string): StorageLike {
  const local = window.localStorage.getItem(key);
  if (local !== null) return window.localStorage;
  const session = window.sessionStorage.getItem(key);
  if (session !== null) return window.sessionStorage;
  return window.localStorage;
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return storageOf(TOKEN_KEY).getItem(TOKEN_KEY);
}

export function setToken(token: string | null, remember = true): void {
  if (typeof window === "undefined") return;
  if (token) {
    const target = pickStorage(remember);
    target.setItem(TOKEN_KEY, token);
    // Remove any stale token from the opposite storage so an un-checked
    // login never falls back to a previously remembered session.
    if (remember) window.sessionStorage.removeItem(TOKEN_KEY);
    else window.localStorage.removeItem(TOKEN_KEY);
  } else {
    window.localStorage.removeItem(TOKEN_KEY);
    window.sessionStorage.removeItem(TOKEN_KEY);
  }
  window.localStorage.setItem(REMEMBER_KEY, remember ? "1" : "0");
}

/** Fired when the stored user changes, so the top bar can show it at once. */
export const USER_CHANGED_EVENT = "railwork:user-changed";

export function setUser(user: ApiUser | null, remember = true): void {
  if (typeof window === "undefined") return;
  if (user) {
    const target = pickStorage(remember);
    target.setItem(USER_KEY, JSON.stringify(user));
    if (remember) window.sessionStorage.removeItem(USER_KEY);
    else window.localStorage.removeItem(USER_KEY);
  } else {
    window.localStorage.removeItem(USER_KEY);
    window.sessionStorage.removeItem(USER_KEY);
  }
  window.dispatchEvent(new Event(USER_CHANGED_EVENT));
}

export function getStoredUser(): ApiUser | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = storageOf(USER_KEY).getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as ApiUser) : null;
  } catch {
    return null;
  }
}

export function enableOfflineAccess(user: ApiUser): void {
  if (typeof window === "undefined") return;

  window.localStorage.setItem(
    OFFLINE_ACCESS_KEY,
    JSON.stringify({
      allowed: true,
      user,
      enabledAt: new Date().toISOString(),
    })
  );
}

export function getOfflineUser(): ApiUser | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = window.localStorage.getItem(OFFLINE_ACCESS_KEY);

    if (!raw) return null;

    const data = JSON.parse(raw) as {
      allowed?: boolean;
      user?: ApiUser;
    };

    if (!data.allowed || !data.user) return null;

    return data.user;
  } catch {
    return null;
  }
}

export function clearOfflineAccess(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(OFFLINE_ACCESS_KEY);
}

export function getRole(): "ADMIN" | "OFFICER" | null {
  return getStoredUser()?.role ?? null;
}



export function clearAuth(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(USER_KEY);
  window.localStorage.removeItem(REMEMBER_KEY);
  window.sessionStorage.removeItem(TOKEN_KEY);
  window.sessionStorage.removeItem(USER_KEY);
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };

  if (options.body && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, { ...options, headers });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code: string | undefined;
    try {
      const body = await res.json();
      if (body?.error) message = body.error;
      if (typeof body?.code === "string") code = body.code;
    } catch {
      // keep default message
    }
    if (res.status === 401 && typeof window !== "undefined") {
      // Only treat a 401 as a session-ending event when a token was actually
      // sent AND it is confirmed invalid by the auth endpoint itself. A bare
      // 401 (request fired without a token during a loading transition) or a
      // transient/edge-case 401 must NOT wipe the session or bounce the user
      // to the login page.
      const currentToken = getToken();
      if (currentToken) {
        try {
          const check = await fetch("/api/auth/me", {
            headers: { Authorization: `Bearer ${currentToken}` },
          });
          if (check.status === 401 || check.status === 403) {
            clearAuth();
            if (window.location.pathname !== "/") {
              window.location.href = window.location.origin;
            }
          }
        } catch {
          // Verification request itself failed (network/proxy glitch):
          // keep the session intact rather than force a logout.
        }
      }
    }
    if (res.status === 403 && code === "PASSWORD_CHANGE_REQUIRED" && typeof window !== "undefined") {
      const stored = getStoredUser();
      if (stored && !stored.mustChangePassword) setUser({ ...stored, mustChangePassword: true }, isRemembered());
      const target = homePath({ role: stored?.role ?? "OFFICER", mustChangePassword: true });
      if (!window.location.pathname.startsWith(target.split("?")[0])) window.location.href = target;
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

/** Is this user the task's co-ordinator or one of its other officers? */
export function isAssignedTo(task: Pick<ApiTask, "officer" | "additionalAssignees">, userId: string | undefined): boolean {
  if (!userId) return false;
  return task.officer?.id === userId || (task.additionalAssignees ?? []).some((a) => a.id === userId);
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export async function updateCurrentUser(
  updates: { name?: string; avatar?: string | null },
  remember?: boolean
): Promise<ApiUser> {
  const data = await apiFetch<{ user: ApiUser }>("/api/auth/me", {
    method: "PATCH",
    body: JSON.stringify(updates),
  });
  const stored = getStoredUser();
  setUser(
    {
      ...(stored ?? data.user),
      ...data.user,
    },
    remember ?? stored !== null
  );
  return data.user;
}

/** Was the current session saved with "Remember Me"? */
export function isRemembered(): boolean {
  if (typeof window === "undefined") return true;
  return window.localStorage.getItem(TOKEN_KEY) !== null;
}

/**
 * Change the signed-in user's password. The server ends every other session
 * and returns a new token for this one, which is stored here.
 */
export async function changePassword(
  currentPassword: string,
  newPassword: string
): Promise<ApiUser> {
  const data = await apiFetch<{ token: string; user: ApiUser }>("/api/auth/change-password", {
    method: "POST",
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const remember = isRemembered();
  setToken(data.token, remember);
  setUser({ ...(getStoredUser() ?? data.user), ...data.user }, remember);
  return data.user;
}

/** Password rules (the server checks the same): 8+ characters, letters and numbers. */
export const PASSWORD_RULES = [
  { label: "At least 8 characters", test: (v: string) => v.length >= 8 },
  { label: "Contains a letter", test: (v: string) => /[A-Za-z]/.test(v) },
  { label: "Contains a number", test: (v: string) => /\d/.test(v) },
];

export function passwordProblem(value: string): string | null {
  const failed = PASSWORD_RULES.find((r) => !r.test(value));
  return failed ? `Password: ${failed.label.toLowerCase()}.` : null;
}

export async function forgotPassword(
  email: string
): Promise<{ message: string }> {
  return apiFetch("/api/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export async function resetPassword(
  token: string,
  newPassword: string
): Promise<void> {
  await apiFetch("/api/auth/reset-password", {
    method: "POST",
    body: JSON.stringify({ token, newPassword }),
  });
}

// Attachments are Vercel Blob URLs in production; older/local ones are
// paths served by the local API server.
export function fileUrl(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `http://localhost:4000${url}`;
}
