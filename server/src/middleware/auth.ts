import type { NextFunction, Request, Response } from "express";
import { verifyToken } from "../lib/jwt";
import { prisma } from "../prisma";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: "ADMIN" | "OFFICER";
  designation: string;
  avatar: string | null;
  department: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

/**
 * While a temporary password is in use, only these routes work: the officer
 * must choose their own password before seeing or submitting anything.
 */
const ALLOWED_BEFORE_PASSWORD_CHANGE = new Set(["/api/auth/me", "/api/auth/change-password"]);

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing authorization header" });
    return;
  }

  let payload;
  try {
    payload = verifyToken(header.slice(7));
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
    return;
  }

  const user = await prisma.user.findUnique({ where: { id: payload.userId } });
  if (!user) {
    res.status(401).json({ error: "Invalid token" });
    return;
  }
  // Deactivated accounts and sessions from before a password change or reset
  // are signed out at once, not when the token expires.
  if (!user.isActive) {
    res.status(401).json({ error: "This account has been deactivated. Please contact the DRM office.", code: "ACCOUNT_INACTIVE" });
    return;
  }
  if ((payload.v ?? 0) !== user.sessionVersion) {
    res.status(401).json({ error: "Your password was changed. Please sign in again.", code: "SESSION_REVOKED" });
    return;
  }

  req.user = {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    designation: user.designation,
    avatar: user.avatar,
    department: user.department,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
  };

  if (user.mustChangePassword && !ALLOWED_BEFORE_PASSWORD_CHANGE.has(req.originalUrl.split("?")[0])) {
    res.status(403).json({
      error: "Please change your temporary password before continuing.",
      code: "PASSWORD_CHANGE_REQUIRED",
    });
    return;
  }
  next();
}

export function requireAdmin(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void {
  if (req.user?.role !== "ADMIN") {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  next();
}

/** Officer portal routes: signed-in Branch Officers only. */
export function requireOfficer(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void {
  if (req.user?.role !== "OFFICER") {
    res.status(403).json({ error: "This page is for officers' own tasks." });
    return;
  }
  next();
}
