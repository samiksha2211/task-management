"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  FaCopy,
  FaKey,
  FaPlus,
  FaUserCheck,
  FaUserSlash,
  FaUserEdit,
} from "react-icons/fa";
import { apiFetch, formatDate } from "@/lib/api";
import {
  DEPARTMENTS,
  departmentOf,
  designationsByDepartment,
} from "@/lib/departments";
import { useRealtime } from "@/lib/realtime";

type AccountStatus =
  "NOT_SET_UP" | "AWAITING_FIRST_LOGIN" | "ACTIVE" | "DEACTIVATED";

interface Login {
  id: string;
  designation: string;
  name: string | null;
  department: string | null;
  email: string | null;
  suggestedEmail: string | null;
  ready: boolean;
  isActive: boolean;
  status: AccountStatus;
  lastLoginAt: string | null;
  resetRequestedAt: string | null;
  tasks: number;
}

type StatusFilter = "all" | AccountStatus | "RESET_REQUESTED";

const STATUS_LABEL: Record<AccountStatus, string> = {
  NOT_SET_UP: "Not set up",
  AWAITING_FIRST_LOGIN: "Awaiting first login",
  ACTIVE: "Active",
  DEACTIVATED: "Deactivated",
};

/** Designations that cannot log in: groups such as "All BOs", and the DRM. */
const hasNoLogin = (designation: string) =>
  /^all\b/i.test(designation) || designation.toLowerCase() === "drm";

interface Editing {
  designation: string;
  name: string;
  email: string;
  department: string;
  settingUp: boolean;
}

interface Issued {
  designation: string;
  email: string | null;
  password: string;
  reason: "created" | "reset";
}

/**
 * DRM Cell: officer login accounts, one per designation, listed department-wise.
 * Create (with a temporary password), edit, reset password, activate/deactivate.
 */
export default function LoginManager() {
  const [logins, setLogins] = useState<Login[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [newDesignation, setNewDesignation] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{ logins: Login[] }>("/api/users/logins");
      setLogins(data.logins);
      setError(null);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Failed to load officer accounts",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  // A "forgot password" request shows up without reloading the page.
  useRealtime(["user:updated"], () => void load());

  const byDesignation = useMemo(
    () => new Map(logins.map((l) => [l.designation.toLowerCase(), l])),
    [logins],
  );

  const statusOf = useCallback(
    (designation: string): AccountStatus =>
      byDesignation.get(designation.toLowerCase())?.status ?? "NOT_SET_UP",
    [byDesignation],
  );

  const groups = useMemo(() => {
    const { departments, other } = designationsByDepartment(
      logins.map((l) => l.designation),
    );
    const term = search.trim().toLowerCase();
    const keep = (d: string) => {
      if (hasNoLogin(d)) return false;
      const login = byDesignation.get(d.toLowerCase());
      const haystack =
        `${d} ${login?.name ?? ""} ${login?.email ?? ""}`.toLowerCase();
      if (term && !haystack.includes(term)) return false;
      if (statusFilter === "all") return true;
      if (statusFilter === "RESET_REQUESTED")
        return Boolean(login?.resetRequestedAt);
      return statusOf(d) === statusFilter;
    };
    const list = departments.map((g) => ({
      name: g.department as string,
      designations: g.designations.filter(keep),
    }));
    list.push({ name: "Other designations", designations: other.filter(keep) });
    return list.filter((g) => g.designations.length > 0);
  }, [logins, search, statusFilter, byDesignation, statusOf]);

  const counts = useMemo(() => {
    const { departments, other } = designationsByDepartment(
      logins.map((l) => l.designation),
    );
    const all = [
      ...departments.flatMap((g) => g.designations),
      ...other,
    ].filter((d) => !hasNoLogin(d));
    const c = {
      all: all.length,
      NOT_SET_UP: 0,
      AWAITING_FIRST_LOGIN: 0,
      ACTIVE: 0,
      DEACTIVATED: 0,
      RESET_REQUESTED: 0,
    };
    for (const d of all) c[statusOf(d)] += 1;
    c.RESET_REQUESTED = logins.filter((l) => l.resetRequestedAt).length;
    return c;
  }, [logins, statusOf]);

  const open = (designation: string) => {
    const login = byDesignation.get(designation.toLowerCase());
    setFormError(null);
    setIssued(null);
    setNotice(null);
    setEditing({
      designation,
      name: login?.name ?? "",
      email: login?.email ?? login?.suggestedEmail ?? "",
      department: login?.department ?? departmentOf(designation) ?? "",
      settingUp: !login?.ready,
    });
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setFormError(null);
    try {
      await action();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    run(async () => {
      if (!editing) return;
      if (!editing.email.trim())
        throw new Error("Enter the officer's official e-mail address.");
      const data = await apiFetch<{ login: Login; temporaryPassword?: string }>(
        "/api/users/logins",
        {
          method: "PUT",
          body: JSON.stringify({
            designation: editing.designation,
            email: editing.email.trim(),
            name: editing.name.trim() || null,
            department: editing.department || null,
            ...(editing.settingUp && { generatePassword: true }),
          }),
        },
      );
      if (data.temporaryPassword) {
        setIssued({
          designation: editing.designation,
          email: data.login.email,
          password: data.temporaryPassword,
          reason: "created",
        });
      } else {
        setNotice(`Saved the account for ${editing.designation}.`);
      }
      setEditing(null);
      setNewDesignation("");
      await load();
    });

  const resetPassword = (login: Login) => {
    if (
      !window.confirm(
        `Issue a new temporary password for ${login.designation}? Their current password stops working and they are signed out.`,
      )
    )
      return;
    void run(async () => {
      const data = await apiFetch<{ login: Login; temporaryPassword: string }>(
        `/api/users/logins/${login.id}/reset-password`,
        {
          method: "POST",
        },
      );
      setEditing(null);
      setNotice(null);
      setIssued({
        designation: login.designation,
        email: login.email,
        password: data.temporaryPassword,
        reason: "reset",
      });
      await load();
    });
  };

  const setActive = (login: Login, isActive: boolean) => {
    if (
      !isActive &&
      !window.confirm(
        `Deactivate the login for ${login.designation}? The officer is signed out and cannot sign in until it is activated again. Their tasks and responses are kept.`,
      )
    )
      return;
    void run(async () => {
      await apiFetch(`/api/users/logins/${login.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ isActive }),
      });
      setIssued(null);
      setNotice(
        `${login.designation} ${isActive ? "can sign in again" : "has been deactivated"}.`,
      );
      await load();
    });
  };

  const copy = async () => {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard not available: the password is on screen to copy by hand.
    }
  };

  const addDesignation = () => {
    const designation = newDesignation.trim();
    if (!designation) return;
    if (hasNoLogin(designation)) {
      setFormError(`${designation} cannot have an officer login.`);
      return;
    }
    const known = byDesignation.get(designation.toLowerCase());
    open(known?.designation ?? designation);
  };

  if (loading)
    return <p className="table-status">Loading officer accounts...</p>;
  if (error) return <p className="table-status table-error">{error}</p>;

  const editingUnlisted =
    editing &&
    !groups.some((g) =>
      g.designations.some(
        (d) => d.toLowerCase() === editing.designation.toLowerCase(),
      ),
    );

  const form = editing && (
    <div className="acct-form">
      <div className="acct-form-head">
        <strong>
          {editing.settingUp
            ? `Create login: ${editing.designation}`
            : `Edit account: ${editing.designation}`}
        </strong>
        {editing.settingUp && (
          <span className="logins-muted">
            A temporary password is generated. The officer must change it at
            first sign-in.
          </span>
        )}
      </div>
      <div className="acct-form-grid">
        <label>
          Officer name
          <input
            type="text"
            value={editing.name}
            placeholder="e.g. Shri A. Kumar"
            onChange={(e) => setEditing({ ...editing, name: e.target.value })}
          />
        </label>
        <label>
          Official e-mail (username)
          <input
            type="email"
            autoComplete="off"
            value={editing.email}
            placeholder="name@railnet.gov.in"
            onChange={(e) => setEditing({ ...editing, email: e.target.value })}
          />
        </label>
        <label>
          Department
          <select
            value={editing.department}
            onChange={(e) =>
              setEditing({ ...editing, department: e.target.value })
            }
          >
            <option value="">— Select —</option>
            {DEPARTMENTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
      </div>
      {formError && <p className="table-error">{formError}</p>}
      <div className="acct-form-buttons">
        <button
          type="button"
          className="acct-btn is-primary"
          disabled={busy}
          onClick={() => void save()}
        >
          {busy
            ? "Saving..."
            : editing.settingUp
              ? "Create login"
              : "Save changes"}
        </button>
        <button
          type="button"
          className="acct-btn"
          disabled={busy}
          onClick={() => setEditing(null)}
        >
          Cancel
        </button>
      </div>
    </div>
  );

  return (
    <div className="logins-page">
      <div className="page-header">
        <h1 className="page-title">Officer Accounts</h1>
      </div>
      <p className="logins-intro">
        Each officer designation has its own login to the Other Officers&apos;
        Portal, using the officer&apos;s official e-mail. An officer sees only
        the tasks assigned to them. New logins and password resets get a
        temporary password, which the officer must change at first sign-in.
      </p>

      <div
        className="acct-summary"
        role="group"
        aria-label="Filter by account status"
      >
        {(
          [
            ["all", "All designations"],
            ["ACTIVE", "Active"],
            ["AWAITING_FIRST_LOGIN", "Awaiting first login"],
            ["NOT_SET_UP", "Not set up"],
            ["DEACTIVATED", "Deactivated"],
            ["RESET_REQUESTED", "Reset requested"],
          ] as [StatusFilter, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`acct-filter ${statusFilter === key ? "is-active" : ""} ${key === "RESET_REQUESTED" && counts.RESET_REQUESTED ? "is-alert" : ""}`}
            aria-pressed={statusFilter === key}
            onClick={() => setStatusFilter(key)}
          >
            <span className="acct-filter-count">{counts[key]}</span>
            {label}
          </button>
        ))}
      </div>

      <div className="logins-toolbar">
        <input
          type="search"
          placeholder="Search designation, name or e-mail"
          aria-label="Search accounts"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="acct-add">
          <input
            type="text"
            list="acct-designations"
            placeholder="Designation not listed?"
            aria-label="Add an account for a designation"
            value={newDesignation}
            onChange={(e) => setNewDesignation(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addDesignation()}
          />
          <button
            type="button"
            className="acct-btn"
            onClick={addDesignation}
            disabled={!newDesignation.trim()}
          >
            <FaPlus aria-hidden="true" /> Add account
          </button>
        </div>
      </div>

      {issued && (
        <div className="logins-saved acct-issued" role="status">
          <div>
            <strong>
              {issued.reason === "created" ? "Login created" : "Password reset"}{" "}
              for {issued.designation}.
            </strong>{" "}
            Username: {issued.email ?? "-"}
          </div>
          <div className="acct-temp">
            Temporary password: <code>{issued.password}</code>
            <button
              type="button"
              className="acct-btn is-small"
              onClick={() => void copy()}
            >
              <FaCopy aria-hidden="true" /> {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="logins-muted">
            Give this to the officer personally. It is shown only once; they
            must change it at first sign-in.
          </div>
          <button
            type="button"
            className="logins-link"
            onClick={() => setIssued(null)}
          >
            Dismiss
          </button>
        </div>
      )}
      {notice && (
        <div className="logins-saved" role="status">
          {notice}{" "}
          <button
            type="button"
            className="logins-link"
            onClick={() => setNotice(null)}
          >
            Dismiss
          </button>
        </div>
      )}
      {formError && !editing && <p className="table-error">{formError}</p>}

      {editingUnlisted && <section className="logins-group">{form}</section>}

      {groups.length === 0 && (
        <p className="logins-muted">No accounts match.</p>
      )}

      {groups.map((group) => (
        <section className="logins-group" key={group.name}>
          <h2>{group.name}</h2>
          <div className="logins-table-wrap">
            <table className="logins-table acct-table">
              <thead>
                <tr>
                  <th>Designation</th>
                  <th>Officer</th>
                  <th>Login e-mail</th>
                  <th>Department</th>
                  <th>Status</th>
                  <th>Last login</th>
                  <th>Tasks</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {group.designations.map((designation) => {
                  const login = byDesignation.get(designation.toLowerCase());
                  const status = statusOf(designation);
                  const isEditing =
                    editing?.designation.toLowerCase() ===
                    designation.toLowerCase();
                  const ready = Boolean(login?.ready);
                  return (
                    <Fragment key={designation}>
                      <tr className={isEditing ? "is-editing" : undefined}>
                        <td className="logins-designation">{designation}</td>
                        <td>
                          {login?.name ?? (
                            <span className="logins-muted">-</span>
                          )}
                        </td>
                        <td className="acct-email">
                          {login?.email ?? (
                            <span className="logins-muted">-</span>
                          )}
                        </td>
                        <td>
                          {login?.department ?? (
                            <span className="logins-muted">
                              {departmentOf(designation) ?? "-"}
                            </span>
                          )}
                        </td>
                        <td>
                          <span
                            className={`acct-chip is-${status.toLowerCase()}`}
                          >
                            {STATUS_LABEL[status]}
                          </span>
                          {login?.resetRequestedAt && (
                            <span
                              className="acct-chip is-reset"
                              title={`Requested ${formatDate(login.resetRequestedAt)}`}
                            >
                              Reset requested
                            </span>
                          )}
                        </td>
                        <td className="logins-muted">
                          {login?.lastLoginAt
                            ? formatDate(login.lastLoginAt)
                            : "Never"}
                        </td>
                        <td>{login?.tasks ?? 0}</td>
                        <td className="acct-actions">
                          <div className="acct-actions-inner">
                            {!ready ? (
                              <button
                                type="button"
                                className="acct-btn is-primary is-small"
                                disabled={busy}
                                onClick={() => open(designation)}
                              >
                                <FaPlus aria-hidden="true" /> Set up login
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="acct-btn is-small"
                                  disabled={busy}
                                  onClick={() => open(designation)}
                                  title="Edit name, e-mail or department"
                                >
                                  <FaUserEdit aria-hidden="true" /> Edit
                                </button>
                                <button
                                  type="button"
                                  className="acct-btn is-small"
                                  disabled={busy || !login!.isActive}
                                  onClick={() => resetPassword(login!)}
                                  title="Issue a new temporary password"
                                >
                                  <FaKey aria-hidden="true" /> Reset password
                                </button>
                                {login!.isActive ? (
                                  <button
                                    type="button"
                                    className="acct-btn is-small is-danger"
                                    disabled={busy}
                                    onClick={() => setActive(login!, false)}
                                  >
                                    <FaUserSlash aria-hidden="true" />{" "}
                                    Deactivate
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="acct-btn is-small"
                                    disabled={busy}
                                    onClick={() => setActive(login!, true)}
                                  >
                                    <FaUserCheck aria-hidden="true" /> Activate
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isEditing && (
                        <tr className="acct-form-row">
                          <td colSpan={8}>{form}</td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <datalist id="acct-designations">
        {logins.map((l) => (
          <option key={l.designation} value={l.designation} />
        ))}
      </datalist>
    </div>
  );
}
