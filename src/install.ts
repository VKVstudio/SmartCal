import { icons } from "./icons";

export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type InstallPlatform = "ios-safari" | "ios-other" | "android" | "desktop";

const DISMISS_KEY = "smartcal_install_dismissed_until";

export function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const displayStandalone = window.matchMedia?.("(display-mode: standalone)")?.matches === true;
  const iosStandalone = (window.navigator as { standalone?: boolean }).standalone === true;
  const androidTwa = typeof document !== "undefined" && document.referrer.startsWith("android-app://");
  return displayStandalone || iosStandalone || androidTwa;
}

export function detectPlatform(
  ua = typeof navigator !== "undefined" ? navigator.userAgent : "",
  platform = typeof navigator !== "undefined" ? navigator.platform : "",
  maxTouchPoints = typeof navigator !== "undefined" ? navigator.maxTouchPoints : 0,
): InstallPlatform {
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (platform === "MacIntel" && maxTouchPoints > 1);
  if (isIos) {
    return /CriOS|FxiOS|EdgiOS|YaBrowser|OPiOS/i.test(ua) ? "ios-other" : "ios-safari";
  }
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

export function isInstallDismissed(): boolean {
  try {
    return Number(localStorage.getItem(DISMISS_KEY) || 0) > Date.now();
  } catch {
    return false;
  }
}

export function dismissInstallPrompt(days = 14): void {
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now() + days * 86_400_000));
  } catch {}
}

export function clearInstallDismissed(): void {
  try {
    localStorage.removeItem(DISMISS_KEY);
  } catch {}
}

function platformStepsHtml(platform: InstallPlatform): string {
  if (platform === "ios-safari") {
    return `
      <ol class="install-steps">
        <li>Нажми <span class="inline-ico">${icons.share(14)}</span> <strong>«Поделиться»</strong> внизу экрана Safari.</li>
        <li>Выбери <strong>«На экран «Домой»»</strong>.</li>
        <li>Нажми <strong>«Добавить»</strong> в правом верхнем углу.</li>
      </ol>`;
  }
  if (platform === "ios-other") {
    return `
      <ol class="install-steps">
        <li>Нажми <span class="inline-ico">${icons.share(14)}</span> <strong>«Поделиться»</strong> (или открой этот адрес в <strong>Safari</strong>).</li>
        <li>Выбери <strong>«На экран «Домой»»</strong>.</li>
        <li>Подтверди нажатием <strong>«Добавить»</strong>.</li>
      </ol>`;
  }
  if (platform === "android") {
    return `
      <ol class="install-steps">
        <li>Открой меню браузера <strong>⋮</strong> в правом верхнем углу.</li>
        <li>Выбери <strong>«Установить приложение»</strong> или <strong>«Добавить на главный экран»</strong>.</li>
        <li>Подтверди установку SmartCal.</li>
      </ol>`;
  }
  return `
    <ol class="install-steps">
      <li>Нажми иконку установки в адресной строке браузера или открой меню браузера.</li>
      <li>Выбери <strong>«Установить SmartCal»</strong> (или «Установить приложение»).</li>
    </ol>`;
}

export function installBannerHtml(opts: {
  canNativePrompt: boolean;
  platform: InstallPlatform;
  expanded: boolean;
  standalone: boolean;
  dismissed: boolean;
  placement: "login" | "today";
}): string {
  if (opts.standalone || opts.dismissed) return "";

  const subtitle = opts.canNativePrompt
    ? "Откроется в один тап как приложение — без адресной строки"
    : opts.platform === "ios-safari"
      ? "Добавь иконку SmartCal на главный экран iPhone"
      : opts.platform === "ios-other"
        ? "Открой в Safari и добавь SmartCal на главный экран"
        : "Вынеси SmartCal на главный экран — как обычное приложение";

  const actionLabel = opts.canNativePrompt
    ? "Установить"
    : opts.expanded
      ? "Скрыть шаги"
      : "Как добавить";

  return `
    <aside class="install-card ${opts.placement === "today" ? "in-shell" : ""}" aria-label="Установка SmartCal">
      <div class="install-head">
        <div class="install-badge" aria-hidden="true">${icons.smartphone(18)}</div>
        <div class="install-copy">
          <strong>Установить на экран «Домой»</strong>
          <p>${subtitle}</p>
        </div>
        <button type="button" class="icon-btn install-close" data-install-dismiss aria-label="Скрыть подсказку">
          ${icons.close(15)}
        </button>
      </div>
      <div class="install-actions">
        <button type="button" class="btn sm" data-install-action>
          ${opts.canNativePrompt ? icons.download(15) : icons.smartphone(15)}
          <span>${actionLabel}</span>
        </button>
      </div>
      ${opts.expanded && !opts.canNativePrompt ? platformStepsHtml(opts.platform) : ""}
    </aside>`;
}
