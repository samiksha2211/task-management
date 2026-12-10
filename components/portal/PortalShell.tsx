"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FaChevronDown, FaKey, FaSignOutAlt, FaTrain, FaUserCircle } from "react-icons/fa";
import { USER_CHANGED_EVENT, clearAuth, getStoredUser, type ApiUser } from "@/lib/api";
import { disconnectRealtime } from "@/lib/realtime";
import { initials, officerDepartment, officerName } from "@/lib/portal";

/** Header, officer identity and profile menu around every portal page. */
export default function PortalShell({ children, locked = false }: { children: React.ReactNode; locked?: boolean }) {
  const router = useRouter();
  const [user, setUser] = useState<ApiUser | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const read = () => setUser(getStoredUser());
    read();
    window.addEventListener(USER_CHANGED_EVENT, read);
    return () => window.removeEventListener(USER_CHANGED_EVENT, read);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menuOpen]);

  const logout = () => {
    disconnectRealtime();
    clearAuth();
    router.push("/");
  };

  const name = officerName(user);
  const department = officerDepartment(user);

  return (
    <div className="portal">
      <header className="portal-header">
        <div className="portal-header-inner">
          <Link href={locked ? "#" : "/portal"} className="portal-brand" aria-label="My Assigned Tasks">
            <span className="portal-emblem" aria-hidden="true">
              <FaTrain />
            </span>
            <span className="portal-brand-text">
              <span className="portal-brand-org">Indian Railways</span>
              <span className="portal-brand-title">Monday Meeting Task Management</span>
            </span>
          </Link>

          <div className="portal-user" ref={menuRef}>
            <button
              type="button"
              className="portal-user-button"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <span className="portal-user-text">
                <span className="portal-user-name">{name ?? user?.designation ?? "Officer"}</span>
                <span className="portal-user-meta">
                  {name ? user?.designation : null}
                  {name && department ? " · " : null}
                  {department}
                </span>
              </span>
              <span className="portal-avatar" aria-hidden="true">
                {initials(user)}
              </span>
              <FaChevronDown className="portal-caret" aria-hidden="true" />
            </button>

            {menuOpen && (
              <div className="portal-menu" role="menu">
                <div className="portal-menu-head">
                  <strong>{name ?? user?.designation}</strong>
                  <span>{user?.email}</span>
                </div>
                {!locked && (
                  <Link href="/portal/profile" role="menuitem" className="portal-menu-item" onClick={() => setMenuOpen(false)}>
                    <FaUserCircle aria-hidden="true" /> My profile
                  </Link>
                )}
                <Link
                  href="/portal/profile#password"
                  role="menuitem"
                  className="portal-menu-item"
                  onClick={() => setMenuOpen(false)}
                >
                  <FaKey aria-hidden="true" /> Change password
                </Link>
                <button type="button" role="menuitem" className="portal-menu-item is-danger" onClick={logout}>
                  <FaSignOutAlt aria-hidden="true" /> Log out
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="portal-subbar">
          <div className="portal-header-inner">
            <span>Other Officers&apos; Portal</span>
            {department && <span className="portal-subbar-dept">{department} Department</span>}
          </div>
        </div>
      </header>

      <main className="portal-main">{children}</main>

      <footer className="portal-footer">
        Monday Meeting Task Management System · DRM Cell. You can see only the tasks assigned to you.
      </footer>
    </div>
  );
}
