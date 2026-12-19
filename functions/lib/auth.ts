import {
  SESSION_COOKIE,
  SESSION_TTL_SEC,
  clearSessionCookie,
  readCookie,
  sessionCookie,
  signSession,
  verifyPin,
  verifySession,
} from "../../shared/crypto";
import type { UserPublic } from "../../shared/types";
import { sessionSecret, type Env } from "./env";
import { HttpError, isSecureRequest } from "./http";
import { isAcceptableNewPassword, NEW_PASSWORD_HINT } from "../../shared/password";

export interface AuthUser extends UserPublic {
  pin_hash?: string;
}

interface UserRow {
  id: number;
  username: string;
  display_name: string;
  pin_hash: string;
  height_cm: number | null;
  birth_year: number | null;
  sex: UserPublic["sex"];
  weight_kg: number | null;
  onboarding_complete: number;
}

export function publicUser(row: UserRow): UserPublic {
  return {
    id: row.id,
    username: row.username,
    display_name: row.display_name,
    height_cm: row.height_cm,
    birth_year: row.birth_year,
    sex: row.sex,
    weight_kg: row.weight_kg,
    onboarding_complete: Boolean(row.onboarding_complete),
  };
}

export async function getUserById(db: D1Database, id: number): Promise<UserRow | null> {
  return db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<UserRow>();
}

export async function getUserByUsername(db: D1Database, username: string): Promise<UserRow | null> {
  return db.prepare("SELECT * FROM users WHERE username = ?").bind(username).first<UserRow>();
}

export async function requireUser(request: Request, env: Env): Promise<UserPublic> {
  const token = readCookie(request.headers.get("cookie"), SESSION_COOKIE);
  if (!token) throw new HttpError("Нужно войти", 401);
  const payload = await verifySession(token, sessionSecret(env));
  if (!payload) throw new HttpError("Сессия истекла, войдите снова", 401);
  const row = await getUserById(env.DB, payload.uid);
  if (!row) throw new HttpError("Пользователь не найден", 401);
  return publicUser(row);
}

export async function loginUser(
  env: Env,
  request: Request,
  username: string,
  pin: string,
): Promise<{ user: UserPublic; cookie: string }> {
  const row = await getUserByUsername(env.DB, username.trim().toLowerCase());
  if (!row || !(await verifyPin(pin, row.pin_hash))) {
    throw new HttpError("Неверный логин или пароль", 401);
  }
  const token = await signSession(
    { uid: row.id, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC },
    sessionSecret(env),
  );
  return {
    user: publicUser(row),
    cookie: sessionCookie(token, SESSION_TTL_SEC, isSecureRequest(request)),
  };
}

export function logoutCookie(request: Request): string {
  return clearSessionCookie(isSecureRequest(request));
}

export async function changePin(db: D1Database, userId: number, currentPin: string, nextPin: string, pinHash: string) {
  const row = await getUserById(db, userId);
  if (!row || !(await verifyPin(currentPin, row.pin_hash))) {
    throw new HttpError("Текущий пароль неверный", 401);
  }
  if (!isAcceptableNewPassword(nextPin)) {
    throw new HttpError(NEW_PASSWORD_HINT, 400);
  }
  await db.prepare("UPDATE users SET pin_hash = ? WHERE id = ?").bind(pinHash, userId).run();
}
