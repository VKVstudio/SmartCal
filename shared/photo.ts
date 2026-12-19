import { applyCaloriePolicy, emptyTotals, roundTotals, sumItems } from "./nutrition";
import { parseImageType, parseRecognition } from "./recognition";
import type { ImageType, PhotoModeHint, RecognitionResult } from "./types";

export const PHOTO_REJECT_UNREADABLE =
  "Фото не получилось прочитать. Переснимите ближе и при хорошем свете или выберите другое фото.";
export const PHOTO_REJECT_NOT_FOOD =
  "На фото не видно еды. Снимите тарелку или этикетку либо выберите другое фото.";
export const PACKAGING_NOTE =
  "Это лицевая сторона упаковки, цифры оценочные. Если есть этикетка с таблицей пищевой ценности, сфотографируйте её или поправьте значения.";

export const IMAGE_TYPE_BADGE: Record<ImageType, string> = {
  plate: "Тарелка",
  nutrition_label: "Этикетка",
  packaging_front: "Упаковка",
  receipt_or_screen: "Чек",
  unreadable: "Нечитаемо",
  not_food: "Не еда",
};

const MAX_IMAGES = 4;

export function parsePhotoMode(value: unknown): PhotoModeHint {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (raw === "plate" || raw === "блюдо" || raw === "dish") return "plate";
  if (raw === "label" || raw === "этикетка" || raw === "nutrition_label") return "label";
  return "auto";
}

export function collectImagePayloads(image?: unknown, images?: unknown): string[] {
  const out: string[] = [];
  const push = (value: unknown) => {
    if (typeof value === "string" && value.trim()) out.push(value.trim());
  };
  push(image);
  if (Array.isArray(images)) {
    for (const entry of images) push(entry);
  } else {
    push(images);
  }
  return [...new Set(out)].slice(0, MAX_IMAGES);
}

export function isDataUrlImage(value: string): boolean {
  return /^data:image\/(jpeg|jpg|png|webp|heic|heif);base64,/i.test(value);
}

export function photoModePrompt(mode: PhotoModeHint): string {
  if (mode === "plate") return "Пользователь указал режим «Блюдо»: скорее всего тарелка или готовая еда.";
  if (mode === "label") return "Пользователь указал режим «Этикетка»: ищи таблицу пищевой ценности и читай цифры без догадок.";
  return "Режим «Авто»: сам определи тип фото.";
}

function rejectResult(result: RecognitionResult, image_type: "unreadable" | "not_food"): RecognitionResult {
  const message = image_type === "not_food" ? PHOTO_REJECT_NOT_FOOD : PHOTO_REJECT_UNREADABLE;
  return {
    ...result,
    items: [],
    total: emptyTotals(),
    image_type,
    reject: true,
    reject_message: message,
    notes: result.notes || message,
    needs_clarification: false,
    clarification_question: "",
  };
}

export function applyPhotoOutcome(raw: unknown, mode: PhotoModeHint = "auto"): RecognitionResult {
  const parsed = parseRecognition(raw, mode === "label" ? "label" : "estimated");
  let image_type = parsed.image_type ?? parseImageType((raw as { image_type?: unknown } | null)?.image_type) ?? null;
  if (!image_type) {
    if (mode === "label") image_type = "nutrition_label";
    else if (mode === "plate") image_type = "plate";
    else image_type = parsed.items.length ? "plate" : "unreadable";
  }
  if (mode === "label" && image_type !== "unreadable" && image_type !== "not_food") {
    image_type = "nutrition_label";
  }

  if (image_type === "unreadable" || image_type === "not_food") {
    return rejectResult(parsed, image_type);
  }
  if (!parsed.items.length) {
    return rejectResult(parsed, "unreadable");
  }

  const items = parsed.items.map((item) => {
    if (image_type === "nutrition_label") {
      const policy = applyCaloriePolicy({
        source: "label",
        kcal: item.kcal,
        protein_g: item.protein_g,
        fat_g: item.fat_g,
        carbs_g: item.carbs_g,
        fiber_g: item.fiber_g,
      });
      return { ...item, source: "label" as const, kcal: policy.kcal, kcal_warning: policy.kcal_warning };
    }
    if (image_type === "packaging_front") {
      const notes = item.notes.includes("упаковк") ? item.notes : [item.notes, PACKAGING_NOTE].filter(Boolean).join(" ");
      return { ...item, source: "estimated" as const, notes };
    }
    return { ...item, source: item.source === "label" ? ("label" as const) : ("estimated" as const) };
  });

  const notes =
    image_type === "packaging_front" && !parsed.notes.includes("упаковк")
      ? [parsed.notes, PACKAGING_NOTE].filter(Boolean).join(" ")
      : parsed.notes;

  return {
    ...parsed,
    items,
    total: roundTotals(sumItems(items)),
    image_type,
    reject: false,
    reject_message: "",
    notes,
    needs_clarification: image_type === "receipt_or_screen" ? true : parsed.needs_clarification,
    clarification_question:
      image_type === "receipt_or_screen" && !parsed.clarification_question
        ? "Проверьте позиции и вес перед сохранением."
        : parsed.clarification_question,
  };
}

export function canSavePhotoDraft(result: Pick<RecognitionResult, "reject" | "items">): boolean {
  return !result.reject && Array.isArray(result.items) && result.items.length > 0;
}
