import "server-only";
import bcrypt from "bcryptjs";
import { z } from "zod";

const COST = 12;

export const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(200, "Password is too long.")
  .refine((p) => /[a-z]/i.test(p) && /[0-9\W_]/.test(p), "Mix letters with numbers or symbols.");

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, COST);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

// A valid bcrypt hash used to keep login timing constant for unknown emails.
export const DUMMY_HASH = "$2b$12$8MmdWGT4g6S8xFheYLZb7uI2CEd8XPvfZWSrNKSnV3bVpeQFuPGRa";
