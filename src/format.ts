export function n0(value: number | null | undefined): string {
  return Math.round(Number(value) || 0).toLocaleString("ru-RU");
}

export function n1(value: number | null | undefined): string {
  return (Math.round((Number(value) || 0) * 10) / 10).toLocaleString("ru-RU");
}

export function pct(part: number, total: number): number {
  if (!total) return 0;
  return Math.max(0, Math.min(100, Math.round((part / total) * 100)));
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function todayGuess(): string {
  return new Date().toLocaleDateString("en-CA");
}

export function ruDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
}

export function ruTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
}

export function parseGrams(value: string): number | null {
  const n = Number(String(value).replace(",", ".").replace(/[^\d.]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}
