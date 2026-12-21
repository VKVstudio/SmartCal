import { escapeHtml } from "../format";
import { icons } from "../icons";
import { ru } from "../i18n/ru";
import { PASSWORD_MAX_LENGTH } from "../../shared/password";

export function avatarInitial(name: string): string {
  const clean = (name || "?").trim();
  return clean.slice(0, 1).toLocaleUpperCase("ru-RU");
}

export function loginView(state: {
  accounts: Array<{ username: string; display_name: string }>;
  selectedUser: string;
  showPassword: boolean;
  installBannerHtml: string;
}) {
  const accounts = state.accounts.length
    ? state.accounts
    : [
        { username: "valerii", display_name: "Валерий" },
        { username: "azhela", display_name: "Анжела" },
        { username: "sonya", display_name: "Соня" },
        { username: "anya", display_name: "Аня" },
        { username: "vlad", display_name: "Влад" },
        { username: "volodya", display_name: "Володя" },
      ];

  return `
    <div class="login">
      <div class="login-grid">
        <div class="login-hero">
          <img src="/visuals/welcome-hero.webp" alt="Светлый завтрак" class="login-hero-img" width="880" height="660" />
          <div class="login-hero-brand">
            ${icons.logo(44)}
            <div>
              <strong>${ru.app}</strong>
              <p>${ru.tagline}</p>
            </div>
          </div>
        </div>
        <div class="login-col">
          <form class="card login-card stack" id="login-form">
            <div class="login-mobile-brand">
              ${icons.logo(40)}
              <strong>${ru.app}</strong>
            </div>
            <div>
              <h2>${ru.loginTitle}</h2>
              <p class="muted login-sub">${ru.loginHint}</p>
            </div>
            <div class="account-grid">
              ${accounts
                .map(
                  (acc) => `
                  <button type="button" class="account ${state.selectedUser === acc.username ? "on" : ""}" data-user="${escapeHtml(acc.username)}">
                    <span class="avatar-dot">${escapeHtml(avatarInitial(acc.display_name))}</span>
                    <span class="account-meta">
                      <strong>${escapeHtml(acc.display_name)}</strong>
                      <small>@${escapeHtml(acc.username)}</small>
                    </span>
                  </button>`,
                )
                .join("")}
            </div>
            <input class="visually-hidden" type="text" name="username" autocomplete="username" value="${escapeHtml(state.selectedUser)}" tabindex="-1" aria-hidden="true" />
            <label class="field-label">
              <span>${ru.password}</span>
              <div class="password-wrap">
                <input class="field" type="${state.showPassword ? "text" : "password"}" name="pin" id="login-pin" autocomplete="current-password" maxlength="${PASSWORD_MAX_LENGTH}" spellcheck="false" autocapitalize="off" autocorrect="off" placeholder="Введите пароль" />
                <button type="button" class="icon-btn" id="toggle-pw" aria-label="${state.showPassword ? "Скрыть пароль" : "Показать пароль"}">
                  ${state.showPassword ? icons.eyeOff(18) : icons.eye(18)}
                </button>
              </div>
            </label>
            <button class="btn block" type="submit">${ru.enter}</button>
          </form>
          ${state.installBannerHtml}
        </div>
      </div>
    </div>
  `;
}

export function onboardingView(user: any) {
  return `
    <div class="login">
      <form class="card login-card stack" id="onboard-form">
        <div class="spread">
          <div class="row">
            ${icons.logo(36)}
            <div>
              <h2>${ru.onboardingTitle}</h2>
              <p class="muted">Подберём стартовые нормы - потом всё можно изменить в Профиле.</p>
            </div>
          </div>
          <button type="button" class="btn ghost sm" data-logout>Выйти</button>
        </div>
        <label class="field-label"><span>Имя</span><input class="field" name="display_name" value="${escapeHtml(user.display_name)}" /></label>
        <div class="row-grid-2">
          <label class="field-label"><span>Пол</span>
            <select class="field" name="sex">
              <option value="female" ${user.sex === "female" ? "selected" : ""}>Женский</option>
              <option value="male" ${user.sex === "male" ? "selected" : ""}>Мужской</option>
            </select>
          </label>
          <label class="field-label"><span>Год рождения</span><input class="field" name="birth_year" inputmode="numeric" placeholder="1996" /></label>
        </div>
        <div class="row-grid-2">
          <label class="field-label"><span>Рост, см</span><input class="field" name="height_cm" inputmode="decimal" placeholder="168" /></label>
          <label class="field-label"><span>Вес, кг</span><input class="field" name="weight_kg" inputmode="decimal" placeholder="62" /></label>
        </div>
        <label class="field-label"><span>Цель</span>
          <select class="field" name="goal_mode">
            <option value="lose">Похудение (дефицит)</option>
            <option value="maintain" selected>Поддержание / рекомпозиция</option>
            <option value="gain">Набор массы (профицит)</option>
            <option value="health">Здоровье и энергия</option>
          </select>
        </label>
        <div class="row-grid-2">
          <label class="field-label"><span>Желаемый вес, кг</span><input class="field" name="target_weight_kg" inputmode="decimal" placeholder="например, 95" /></label>
          <label class="field-label"><span>Срок, мес.</span><input class="field" name="target_months" inputmode="decimal" placeholder="например, 4.5" /></label>
        </div>
        <label class="field-label"><span>Желаемый результат (по желанию)</span><input class="field" name="goal_note" placeholder="например: −10 кг за 4–5 мес и больше энергии" /></label>
        <label class="field-label"><span>Особенности здоровья или анализов (по желанию)</span><textarea class="field" name="health_story" rows="2" placeholder="Например: низкий ферритин, чувствительный ЖКТ, усталость, колени..."></textarea></label>
        <label class="field-label"><span>Активность</span>
          <select class="field" name="activity_level">
            <option value="sedentary">Сидячая работа (до 4 000 бытовых шагов)</option>
            <option value="light" selected>Лёгкая (прогулки 5 000–8 000 шагов)</option>
            <option value="moderate">Умеренная (8 000+ шагов / 2–3 тренировки)</option>
            <option value="active">Высокая (физическая работа / спорт)</option>
          </select>
        </label>
        <button class="btn block" type="submit">Начать</button>
        <button class="btn secondary block" type="button" data-logout>Сменить аккаунт</button>
      </form>
    </div>
  `;
}
