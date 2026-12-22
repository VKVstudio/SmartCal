/** Clean unified SVG icons (stroke-width 1.75) + SmartCal brand mark. */

const svg = (paths: string, size = 20, cls = "") =>
  `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

export const icons = {
  logo: (size = 32) =>
    `<img src="/smartcal-logo.svg" width="${size}" height="${size}" alt="SmartCal" class="brand-logo" />`,

  today: (s = 20) => svg(`<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>`, s),
  workouts: (s = 20) => svg(`<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>`, s),
  progress: (s = 20) => svg(`<path d="M4 18l5-5 4 3 7-8"/><path d="M4 20h16"/>`, s),
  profile: (s = 20) => svg(`<circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/>`, s),

  camera: (s = 20) => svg(`<path d="M4 8h3l2-2h6l2 2h3a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>`, s),
  gallery: (s = 20) => svg(`<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="M21 15l-5-5-8 8"/>`, s),
  mic: (s = 20) => svg(`<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>`, s),
  text: (s = 20) => svg(`<path d="M4 7V5h16v2M12 5v14M9 19h6"/>`, s),
  star: (s = 18) => svg(`<path d="M12 3l2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 16.9 6.6 19.8l1-6.1-4.4-4.3 6.1-.9z"/>`, s),
  droplet: (s = 18) => svg(`<path d="M12 3s6 6.8 6 11a6 6 0 1 1-12 0c0-4.2 6-11 6-11z"/>`, s),
  steps: (s = 18) => svg(`<path d="M4 17h16M7 13l3-6 4 4 3-3"/>`, s),
  sparkle: (s = 18) => svg(`<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>`, s),
  check: (s = 16) => svg(`<path d="M5 12.5l4.2 4.2L19 7"/>`, s),
  checkCircle: (s = 18) => svg(`<circle cx="12" cy="12" r="9"/><path d="M8.5 12.3l2.4 2.4 4.8-5"/>`, s),
  circle: (s = 18) => svg(`<circle cx="12" cy="12" r="9"/>`, s),
  trash: (s = 16) => svg(`<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>`, s),
  repeat: (s = 16) => svg(`<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>`, s),
  chevronLeft: (s = 18) => svg(`<path d="M15 6l-6 6 6 6"/>`, s),
  chevronRight: (s = 18) => svg(`<path d="M9 6l6 6-6 6"/>`, s),
  calendar: (s = 16) => svg(`<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>`, s),
  refresh: (s = 16) => svg(`<path d="M20 11a8 8 0 1 0 2 5.3"/><path d="M20 4v7h-7"/>`, s),
  close: (s = 18) => svg(`<path d="M6 6l12 12M18 6L6 18"/>`, s),
  eye: (s = 18) => svg(`<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>`, s),
  eyeOff: (s = 18) => svg(`<path d="M3 3l18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17.5 17.5 0 0 1-3.2 4.3"/><path d="M6.6 6.6C4.1 8.4 2 12 2 12s3.5 7 10 7a10.4 10.4 0 0 0 5.4-1.5"/>`, s),
  moon: (s = 18) => svg(`<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>`, s),
  heart: (s = 18) => svg(`<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>`, s),
  shield: (s = 18) => svg(`<path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z"/><path d="M9.5 12l1.8 1.8 3.5-3.6"/>`, s),
  oil: (s = 16) => svg(`<path d="M12 3s5 6.2 5 9.5a5 5 0 1 1-10 0C7 9.2 12 3 12 3z"/>`, s),
  download: (s = 16) => svg(`<path d="M12 3v12m0 0l-4-4m4 4l4-4M4 19h16"/>`, s),
  smartphone: (s = 18) => svg(`<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18h3"/>`, s),
  share: (s = 15) => svg(`<path d="M12 3v11M8.5 6.5L12 3l3.5 3.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>`, s),
  volume: (s = 18) => svg(`<path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 6a8.5 8.5 0 0 1 0 12"/>`, s),
  chat: (s = 16) => svg(`<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 12.5 3 8.5 8.5 0 0 1 21 11.5z"/>`, s),
};
