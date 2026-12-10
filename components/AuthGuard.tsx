"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  getOfflineUser,
  getStoredUser,
  getToken,
  homePath,
} from "@/lib/api";

/**
 * Client-side routing only: the API enforces every permission itself.
 *
 * Officers (BOs) work in the Other Officers' Portal (/portal); the DRM Cell
 * pages are for ADMIN. A page without `roles` is a DRM Cell page.
 */
export default function AuthGuard({
  children,
  roles,
  fallback = "/",
}: {
  children: React.ReactNode;
  roles?: ("ADMIN" | "OFFICER")[];
  fallback?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const token = getToken();
    const offlineUser = getOfflineUser();
    const offline = !navigator.onLine;

    // Normal online session OR previously approved offline session
    if (!token && !(offline && offlineUser)) {
      router.replace(fallback);
      return;
    }

    const user = getStoredUser() ?? offlineUser;
    const role = user?.role ?? "OFFICER";
    const allowed = roles && roles.length > 0 ? roles : ["ADMIN"];

    // A temporary password must be changed before anything else.
    if (user?.mustChangePassword) {
      const target = homePath(user);
      if (pathname !== target.split("?")[0]) {
        router.replace(target);
        return;
      }
    }

    if (!allowed.includes(role)) {
      // Old links to a task open it in the portal.
      const id = role === "OFFICER" && pathname === "/tasks/view" ? new URLSearchParams(window.location.search).get("id") : null;
      router.replace(id ? `/portal/task?id=${encodeURIComponent(id)}` : homePath(user));
      return;
    }

    setReady(true);
  }, [router, roles, fallback, pathname]);

  if (!ready) return null;

  return <>{children}</>;
}
