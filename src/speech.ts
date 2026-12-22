type SpeechRecResult = {
  isFinal?: boolean;
  0?: { transcript: string };
};

type SpeechRec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: { resultIndex?: number; results: ArrayLike<SpeechRecResult> }) => void) | null;
  onerror: ((event?: { error?: string }) => void) | null;
  onend: (() => void) | null;
};

export function canListen(): boolean {
  return Boolean((window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).SpeechRecognition
    || (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition);
}

export function listenRu(onText: (text: string) => void, onEnd: () => void): () => void {
  const Ctor = (window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec })
    .SpeechRecognition || (window as unknown as { webkitSpeechRecognition?: new () => SpeechRec }).webkitSpeechRecognition;
  if (!Ctor) {
    onEnd();
    return () => {};
  }
  const rec = new Ctor();
  rec.lang = "ru-RU";
  rec.interimResults = true;
  rec.continuous = true;

  let committed = "";
  let sessionFinal = "";
  let ended = false;
  let manualStop = false;
  let silenceTimer: ReturnType<typeof setTimeout> | null = null;

  const finish = () => {
    if (ended) return;
    ended = true;
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = null;
    onEnd();
  };

  const armSilenceTimer = (ms: number) => {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      manualStop = true;
      try {
        rec.stop();
      } catch {
        // ignore stop error
      }
      finish();
    }, ms);
  };

  rec.onresult = (event) => {
    let finals = "";
    let interim = "";
    for (let i = 0; i < event.results.length; i++) {
      const res = event.results[i];
      const t = res?.[0]?.transcript || "";
      if (res?.isFinal) {
        finals += `${t} `;
      } else {
        interim += t;
      }
    }
    sessionFinal = finals.trim();
    const combined = [committed, sessionFinal, interim.trim()].filter(Boolean).join(" ").trim();
    if (combined) {
      onText(combined);
      armSilenceTimer(6500);
    }
  };

  rec.onerror = (ev) => {
    const err = ev?.error || "";
    if (err === "not-allowed" || err === "service-not-allowed" || err === "audio-capture") {
      manualStop = true;
      finish();
    }
  };

  rec.onend = () => {
    if (sessionFinal) {
      committed = [committed, sessionFinal].filter(Boolean).join(" ").trim();
      sessionFinal = "";
    }
    if (manualStop || ended) {
      finish();
      return;
    }
    try {
      rec.start();
    } catch {
      finish();
    }
  };

  armSilenceTimer(12_000);
  rec.start();
  return () => {
    manualStop = true;
    try {
      rec.stop();
    } catch {
      // ignore stop error
    }
    finish();
  };
}

const FEMALE_VOICE_RE = /irina|svetlana|milena|katya|tatyana|dariya|elena|anna|female|жен|google русский/i;
const MALE_VOICE_RE = /dmitry|pavel|yuri|maxim|nikolay|aleksandr|male|муж/i;
const NATURAL_VOICE_RE = /neural|natural|premium|enhanced|google|online|microsoft/i;

function pickBestRussianVoice(userSex?: string | null): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("ru"));
  if (!voices.length) return null;
  const wantFemale = userSex === "male";
  const wantMale = userSex === "female";

  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -1e9;
  for (const v of voices) {
    const name = `${v.name} ${v.voiceURI}`;
    let score = 0;
    if (NATURAL_VOICE_RE.test(name)) score += 30;
    if (/espeak|robot/i.test(name)) score -= 50;
    if (wantFemale && FEMALE_VOICE_RE.test(name)) score += 25;
    if (wantFemale && MALE_VOICE_RE.test(name)) score -= 10;
    if (wantMale && MALE_VOICE_RE.test(name)) score += 25;
    if (wantMale && FEMALE_VOICE_RE.test(name)) score -= 10;
    if (v.localService === false) score += 5;
    if (score > bestScore) {
      bestScore = score;
      best = v;
    }
  }
  return best;
}

export function speakRu(text: string, userSex?: string | null) {
  if (!("speechSynthesis" in window)) return;
  const clean = String(text || "").replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
  if (!clean) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(clean);
  utter.lang = "ru-RU";
  const voice = pickBestRussianVoice(userSex);
  if (voice) utter.voice = voice;
  utter.rate = userSex === "female" ? 0.96 : 0.98;
  utter.pitch = userSex === "female" ? 0.9 : userSex === "male" ? 1.04 : 1.0;
  window.speechSynthesis.speak(utter);
}
