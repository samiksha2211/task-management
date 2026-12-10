import jwt from "jsonwebtoken";

const SECRET = process.env.JWT_SECRET || "railwork-dev-secret-change-in-production";
const EXPIRES_IN = "7d";

export interface JwtPayload {
  userId: string;
  role: "ADMIN" | "OFFICER";
  /** The user's sessionVersion when signed; tokens from before it was raised are refused. */
  v?: number;
}

export function signToken(payload: JwtPayload): string {
  return jwt.sign(payload, SECRET, { expiresIn: EXPIRES_IN });
}

export function verifyToken(token: string): JwtPayload {
  return jwt.verify(token, SECRET) as JwtPayload;
}
