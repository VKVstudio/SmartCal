/**
 * Lightweight offline action queue stored per user_id in localStorage.
 * Automatically syncs meals, weight, steps, water, and check-ins when connectivity returns.
 */

export interface OfflineAction {
  id: string;
  userId: number;
  kind: "meal" | "weight" | "steps" | "water" | "checkin";
  path: string;
  method: "POST" | "PUT";
  body: unknown;
  createdAt: string;
}

const KEY_PREFIX = "smartcal_offline_q_";

function storageKey(userId: number): string {
  return `${KEY_PREFIX}${userId}`;
}

export function loadQueue(userId: number): OfflineAction[] {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveQueue(userId: number, queue: OfflineAction[]): void {
  try {
    if (!queue.length) localStorage.removeItem(storageKey(userId));
    else localStorage.setItem(storageKey(userId), JSON.stringify(queue.slice(-50)));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function enqueueAction(userId: number, action: Omit<OfflineAction, "id" | "userId" | "createdAt">): OfflineAction {
  const entry: OfflineAction = {
    ...action,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    userId,
    createdAt: new Date().toISOString(),
  };
  const q = loadQueue(userId);
  q.push(entry);
  saveQueue(userId, q);
  return entry;
}

export async function flushQueue(userId: number): Promise<{ synced: number; remaining: number }> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { synced: 0, remaining: loadQueue(userId).length };
  }
  const q = loadQueue(userId);
  if (!q.length) return { synced: 0, remaining: 0 };

  const left: OfflineAction[] = [];
  let synced = 0;
  for (const item of q) {
    if (item.userId !== userId) {
      left.push(item);
      continue;
    }
    try {
      const res = await fetch(item.path, {
        method: item.method,
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(item.body),
      });
      if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 429)) {
        synced += res.ok ? 1 : 0;
      } else {
        left.push(item);
      }
    } catch {
      left.push(item);
    }
  }
  saveQueue(userId, left);
  return { synced, remaining: left.length };
}
