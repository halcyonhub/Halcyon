import type { HoyoCharacter, HoyoGearPiece } from "./tauri";

export type HoyoGameKey = "GenshinImpact" | "StarRail" | "ZenlessZoneZero";
export type CvTier = "exceptional" | "great" | "solid" | "low" | "none";

export interface PieceCvResult {
  substatCv: number;
  mainStatCv: number;
  tier: CvTier;
}

export interface CharacterCvSummary {
  totalSubstatCv: number;
  totalMainStatCv: number;
  tier: CvTier;
  bySlot: Record<number, PieceCvResult>;
}

export function classifyCritStat(name: string): "cr" | "cd" | null {
  const norm = name.trim().toLowerCase().replace(/[%().\s_-]+/g, "");
  if (
    norm === "critrate" ||
    norm === "criticalrate" ||
    norm === "crit" ||
    norm === "cr"
  ) {
    return "cr";
  }
  if (
    norm === "critdmg" ||
    norm === "critdamage" ||
    norm === "criticaldmg" ||
    norm === "criticaldamage" ||
    norm === "cd"
  ) {
    return "cd";
  }
  return null;
}

export function parseStatPercent(raw: string): number {
  const cleaned = raw.replace(",", ".").replace(/[%,+\s]/g, "");
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function tierFromThresholds(
  cv: number,
  [exceptional, great, solid]: [number, number, number]
): CvTier {
  if (cv <= 0) return "none";
  if (cv >= exceptional) return "exceptional";
  if (cv >= great) return "great";
  if (cv >= solid) return "solid";
  return "low";
}

const PIECE_THRESHOLDS: Record<HoyoGameKey, [number, number, number]> = {
  GenshinImpact: [40, 30, 20],
  StarRail: [35, 25, 15],
  ZenlessZoneZero: [28, 20, 14],
};

const CHAR_THRESHOLDS: Record<HoyoGameKey, [number, number, number]> = {
  GenshinImpact: [210, 175, 130],
  StarRail: [180, 145, 105],
  ZenlessZoneZero: [145, 115, 85],
};

export function computePieceCv(
  piece: HoyoGearPiece,
  game: HoyoGameKey
): PieceCvResult {
  let subCr = 0;
  let subCd = 0;
  for (const s of piece.sub_stats) {
    const kind = classifyCritStat(s.name);
    if (kind === "cr") subCr += parseStatPercent(s.value);
    else if (kind === "cd") subCd += parseStatPercent(s.value);
  }
  let mainCr = 0;
  let mainCd = 0;
  if (piece.main_stat) {
    const kind = classifyCritStat(piece.main_stat.name);
    if (kind === "cr") mainCr = parseStatPercent(piece.main_stat.value);
    else if (kind === "cd") mainCd = parseStatPercent(piece.main_stat.value);
  }
  const substatCv = round1(2 * subCr + subCd);
  const mainStatCv = round1(2 * mainCr + mainCd);
  return {
    substatCv,
    mainStatCv,
    tier: tierFromThresholds(substatCv, PIECE_THRESHOLDS[game]),
  };
}

export function computeCharacterCv(
  character: HoyoCharacter | null | undefined,
  game: HoyoGameKey
): CharacterCvSummary {
  if (!character || !character.gear || character.gear.length === 0) {
    return {
      totalSubstatCv: 0,
      totalMainStatCv: 0,
      tier: "none",
      bySlot: {},
    };
  }
  let totalSub = 0;
  let totalMain = 0;
  const bySlot: Record<number, PieceCvResult> = {};
  for (const piece of character.gear) {
    const res = computePieceCv(piece, game);
    totalSub += res.substatCv;
    totalMain += res.mainStatCv;
    bySlot[piece.slot] = res;
  }
  const totalSubstatCv = round1(totalSub);
  const totalMainStatCv = round1(totalMain);
  return {
    totalSubstatCv,
    totalMainStatCv,
    tier: tierFromThresholds(totalSubstatCv, CHAR_THRESHOLDS[game]),
    bySlot,
  };
}

export function cvTierColor(tier: CvTier): string {
  switch (tier) {
    case "exceptional":
      return "var(--tone-warning)";
    case "great":
      return "var(--tone-success)";
    case "solid":
      return "var(--text-primary)";
    default:
      return "var(--text-muted)";
  }
}

export function cvTierLabel(tier: CvTier): string {
  switch (tier) {
    case "exceptional":
      return "Exceptional";
    case "great":
      return "Great";
    case "solid":
      return "Solid";
    case "low":
      return "Low";
    default:
      return "";
  }
}
