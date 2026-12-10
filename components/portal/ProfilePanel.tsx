"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { FaArrowLeft, FaCheck, FaCheckCircle, FaShieldAlt, FaTimes } from "react-icons/fa";
import { PASSWORD_RULES, USER_CHANGED_EVENT, apiFetch, changePassword, getStoredUser, passwordProblem, setUser, isRemembered, type ApiUser } from "@/lib/api";
import { officerDepartment, officerName } from "@/lib/portal";

/** The officer's details and "change password"; on first sign-in, only the password step. */
export default function ProfilePanel() {
  const router = useRouter();
  const params = useSearchParams();
  const [user, setLocalUser] = useState<ApiUser | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const read = () => setLocalUser(getStoredUser());
    read();
    window.addEventListener(USER_CHANGED_EVENT, read);
    // Refresh name / department set by the DRM office since sign-in.
    apiFetch<{ user: ApiUser }>("/api/auth/me")
      .then((d) => setUser({ ...(getStoredUser() ?? d.user), ...d.user }, isRemembered()))
      .catch(() => undefined);
    return () => window.removeEventListener(USER_CHANGED_EVENT, read);
  }, []);

  const firstLogin = Boolean(user?.mustChangePassword || params.get("first"));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const problem = passwordProblem(next);
    if (!current) return setError("Enter your current (temporary) password.");
    if (problem) return setError(problem);
    if (next !== confirm) return setError("The new passwords do not match.");
    if (next === current) return setError("Choose a password different from the current one.");
    setSaving(true);
    try {
      await changePassword(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      setDone(true);
      if (firstLogin) setTimeout(() => router.replace("/portal"), 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change the password.");
    } finally {
      setSaving(false);
    }
  };

  const details: [string, string | null | undefined][] = [
    ["Name", officerName(user) ?? "—"],
    ["Designation", user?.designation],
    ["Department", officerDepartment(user) ?? "—"],
    ["Login e-mail", user?.email],
  ];

  return (
    <div className="portal-page is-narrow">
      {!firstLogin && (
        <Link href="/portal" className="portal-back">
          <FaArrowLeft aria-hidden="true" /> My Assigned Tasks
        </Link>
      )}

      {firstLogin ? (
        <div className="portal-page-head">
          <div>
            <h1>Welcome{officerName(user) ? `, ${officerName(user)}` : ""}</h1>
            <p className="portal-lede">
              You signed in with a temporary password from the DRM Cell. Please choose your own password to continue.
            </p>
          </div>
        </div>
      ) : (
        <section className="portal-card">
          <h1 className="portal-card-title">My Profile</h1>
          <dl className="portal-facts is-profile">
            {details.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value || "—"}</dd>
              </div>
            ))}
          </dl>
          <p className="portal-hint">
            To correct your name, designation, department or e-mail, please contact the DRM Cell.
          </p>
        </section>
      )}

      <form id="password" className="portal-card portal-form" onSubmit={submit} noValidate>
        <div className="portal-form-head">
          <h2>
            <FaShieldAlt aria-hidden="true" /> {firstLogin ? "Set your password" : "Change password"}
          </h2>
        </div>

        {done && (
          <div className="portal-banner is-success" role="status">
            <FaCheckCircle aria-hidden="true" />
            <span>
              Password changed. {firstLogin ? "Taking you to your tasks…" : "Other devices signed in to your account have been signed out."}
            </span>
          </div>
        )}

        <div className="portal-section is-plain">
          <div className="portal-field is-medium">
            <label htmlFor="currentPassword">{firstLogin ? "Temporary password" : "Current password"}</label>
            <input
              id="currentPassword"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </div>
          <div className="portal-field is-medium">
            <label htmlFor="newPassword">New password</label>
            <input
              id="newPassword"
              type="password"
              autoComplete="new-password"
              aria-describedby="passwordRules"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
            <ul id="passwordRules" className="portal-rules">
              {PASSWORD_RULES.map((rule) => {
                const ok = rule.test(next);
                return (
                  <li key={rule.label} className={ok ? "is-ok" : ""}>
                    {ok ? <FaCheck aria-hidden="true" /> : <FaTimes aria-hidden="true" />} {rule.label}
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="portal-field is-medium">
            <label htmlFor="confirmPassword">Confirm new password</label>
            <input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </div>
        </div>

        {error && (
          <div className="portal-banner is-error" role="alert">
            {error}
          </div>
        )}

        <div className="portal-form-actions">
          <button type="submit" className="portal-btn is-primary" disabled={saving}>
            {saving ? "Saving…" : firstLogin ? "Save and continue" : "Change password"}
          </button>
        </div>
      </form>
    </div>
  );
}
