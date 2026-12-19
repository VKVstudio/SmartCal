export const PASSWORD_MIN_LENGTH = 4;
export const PASSWORD_MAX_LENGTH = 128;

/** Strip CR/LF that paste often appends; keep other characters, including spaces. */
export function readPassword(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\r\n]/g, "");
}

export function isWithinPasswordLimit(value: string): boolean {
  return value.length > 0 && value.length <= PASSWORD_MAX_LENGTH;
}

export function isAcceptableNewPassword(value: string): boolean {
  if (value.length < PASSWORD_MIN_LENGTH || value.length > PASSWORD_MAX_LENGTH) return false;
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 32 || code === 127 || (code >= 128 && code <= 159)) return false;
  }
  return true;
}

export const NEW_PASSWORD_HINT = `Новый пароль: ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} символов, любые печатные знаки`;
