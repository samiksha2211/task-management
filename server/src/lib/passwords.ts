// Password rules, temporary passwords and session cut-off, shared by sign-in,
// "change password" and the DRM office's account management.

import bcrypt from "bcryptjs";
import { randomInt } from "crypto";
import { z } from "zod";

export const BCRYPT_ROUNDS = 10;
export const MIN_PASSWORD_LENGTH = 8;

/** A password an officer chooses: 8+ characters with at least one letter and one digit. */
export const newPasswordSchema = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`)
  .max(128, "Password must be at most 128 characters")
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "Password must contain letters and numbers");

// No look-alike characters (0/O, 1/l/I), so it can be read out or copied by hand.
const LETTERS = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";

/** A random 12-character temporary password with letters and digits. */
export function generateTemporaryPassword(): string {
  const all = LETTERS + DIGITS;
  const chars = Array.from({ length: 12 }, () => all[randomInt(all.length)]);
  // Guarantee at least one letter and one digit, at random positions.
  chars[randomInt(6)] = LETTERS[randomInt(LETTERS.length)];
  chars[6 + randomInt(6)] = DIGITS[randomInt(DIGITS.length)];
  return chars.join("");
}

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

/**
 * Update fields for a password set by the DRM office: temporary (changed at
 * the next sign-in), and every existing session of the account is ended.
 */
export async function temporaryPasswordData(password: string) {
  return {
    password: await hashPassword(password),
    mustChangePassword: true,
    passwordChangedAt: new Date(),
    sessionVersion: { increment: 1 },
    resetToken: null,
    resetTokenExpires: null,
    resetRequestedAt: null,
  };
}
