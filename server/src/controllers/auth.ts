import bcrypt from "bcryptjs";
import type { Response } from "express";
import { z } from "zod";
import { signToken } from "../lib/jwt";
import { hashPassword, newPasswordSchema } from "../lib/passwords";
import { broadcast } from "../lib/sse";
import { validate } from "../lib/validate";
import type { AuthRequest, AuthUser } from "../middleware/auth";
import { prisma } from "../prisma";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const emailSchema = z.object({
  email: z.string().email(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: newPasswordSchema,
});

const resetPasswordSchema = z.object({
  token: z.string().min(1),
  newPassword: newPasswordSchema,
});

const updateMeSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  avatar: z.string().max(2_500_000).nullable().optional(),
});

export function publicUser(user: {
  id: string;
  name: string;
  email: string;
  designation: string;
  role: string;
  avatar: string | null;
  department?: string | null;
  isActive?: boolean;
  mustChangePassword?: boolean;
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    designation: user.designation,
    role: user.role,
    avatar: user.avatar,
    department: user.department ?? null,
    isActive: user.isActive ?? true,
    mustChangePassword: user.mustChangePassword ?? false,
  };
}

export async function login(req: AuthRequest, res: Response): Promise<void> {
  const body = validate(loginSchema, req.body);
  const email = body.email.toLowerCase().trim();

  const user = await prisma.user.findUnique({ where: { email } });
  // Same message for an unknown e-mail and a wrong password.
  const ok = user ? await bcrypt.compare(body.password, user.password) : false;
  if (!user || !ok) {
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }
  if (!user.isActive) {
    res.status(403).json({
      error: "This account has been deactivated. Please contact the DRM office.",
      code: "ACCOUNT_INACTIVE",
    });
    return;
  }

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  const token = signToken({ userId: user.id, role: user.role, v: user.sessionVersion });
  res.json({ token, user: publicUser(user) });
}

export function me(req: AuthRequest, res: Response): void {
  const user = req.user as AuthUser;
  res.json({ user: publicUser(user) });
}

export async function updateMe(req: AuthRequest, res: Response): Promise<void> {
  const user = req.user as AuthUser;
  const body = validate(updateMeSchema, req.body);

  const data: { name?: string; avatar?: string | null } = {};
  if (body.name !== undefined) data.name = body.name;
  if (body.avatar !== undefined) data.avatar = body.avatar;

  const updated = await prisma.user.update({
    where: { id: user.id },
    data,
  });

  res.json({ user: publicUser(updated) });
  broadcast("user:updated", { id: updated.id });
}

export async function changePassword(
  req: AuthRequest,
  res: Response
): Promise<void> {
  const user = req.user as AuthUser;
  const body = validate(changePasswordSchema, req.body);

  const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
  if (!dbUser) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  const ok = await bcrypt.compare(body.currentPassword, dbUser.password);
  if (!ok) {
    res.status(400).json({ error: "Current password is incorrect" });
    return;
  }
  if (await bcrypt.compare(body.newPassword, dbUser.password)) {
    res.status(400).json({ error: "The new password must be different from the current one" });
    return;
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      password: await hashPassword(body.newPassword),
      mustChangePassword: false,
      // Signs out every other session; this one gets a new token below.
      passwordChangedAt: new Date(),
      sessionVersion: { increment: 1 },
      resetToken: null,
      resetTokenExpires: null,
      resetRequestedAt: null,
    },
  });

  res.json({
    message: "Password updated successfully",
    token: signToken({ userId: updated.id, role: updated.role, v: updated.sessionVersion }),
    user: publicUser(updated),
  });
}

/**
 * "Forgot password" on the sign-in page. There is no e-mail service, so the
 * request is passed to the DRM office, which issues a temporary password.
 * Nothing is returned that would let the requester reset the password
 * themselves, and the answer is the same whether or not the e-mail exists.
 */
export async function forgotPassword(
  req: AuthRequest,
  res: Response
): Promise<void> {
  const body = validate(emailSchema, req.body);
  const email = body.email.toLowerCase().trim();

  const user = await prisma.user.findUnique({ where: { email } });
  if (user && user.isActive) {
    await prisma.user.update({ where: { id: user.id }, data: { resetRequestedAt: new Date() } });
    broadcast("user:updated", { id: user.id });
  }

  res.json({
    message:
      "If this e-mail belongs to an active account, the DRM office has been notified and will give you a temporary password.",
  });
}

export async function resetPassword(
  req: AuthRequest,
  res: Response
): Promise<void> {
  const body = validate(resetPasswordSchema, req.body);

  const user = await prisma.user.findFirst({
    where: { resetToken: body.token },
  });
  if (!user || !user.resetTokenExpires || user.resetTokenExpires < new Date()) {
    res.status(400).json({ error: "Reset token is invalid or has expired" });
    return;
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      password: await hashPassword(body.newPassword),
      mustChangePassword: false,
      passwordChangedAt: new Date(),
      sessionVersion: { increment: 1 },
      resetToken: null,
      resetTokenExpires: null,
      resetRequestedAt: null,
    },
  });

  res.json({ message: "Password reset successfully. You can now sign in." });
}
