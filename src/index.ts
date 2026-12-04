export type FreightClassValue =
  | 50
  | 55
  | 60
  | 65
  | 70
  | 85
  | 92.5
  | 100
  | 125
  | 175
  | 250
  | 300
  | 400;

export interface NmfcTier {
  sub: number;
  minPcf: number;
  maxPcf: number | null; // exclusive upper bound, null = open-ended
  freightClass: FreightClassValue;
  label: string;
}

/**
 * NMFC 13-tier density scale, including Class 55 at 35 PCF and Class 50 at 50 PCF.
 */
export const NMFC_13_TIER_SCALE: readonly NmfcTier[] = [
  { sub: 1, minPcf: 0, maxPcf: 1, freightClass: 400, label: "Less than 1 PCF" },
  { sub: 2, minPcf: 1, maxPcf: 2, freightClass: 300, label: "1 to < 2 PCF" },
  { sub: 3, minPcf: 2, maxPcf: 4, freightClass: 250, label: "2 to < 4 PCF" },
  { sub: 4, minPcf: 4, maxPcf: 6, freightClass: 175, label: "4 to < 6 PCF" },
  { sub: 5, minPcf: 6, maxPcf: 8, freightClass: 125, label: "6 to < 8 PCF" },
  { sub: 6, minPcf: 8, maxPcf: 10, freightClass: 100, label: "8 to < 10 PCF" },
  {
    sub: 7,
    minPcf: 10,
    maxPcf: 12,
    freightClass: 92.5,
    label: "10 to < 12 PCF",
  },
  {
    sub: 8,
    minPcf: 12,
    maxPcf: 15,
    freightClass: 85,
    label: "12 to < 15 PCF",
  },
  {
    sub: 9,
    minPcf: 15,
    maxPcf: 22.5,
    freightClass: 70,
    label: "15 to < 22.5 PCF",
  },
  {
    sub: 10,
    minPcf: 22.5,
    maxPcf: 30,
    freightClass: 65,
    label: "22.5 to < 30 PCF",
  },
  {
    sub: 11,
    minPcf: 30,
    maxPcf: 35,
    freightClass: 60,
    label: "30 to < 35 PCF",
  },
  {
    sub: 12,
    minPcf: 35,
    maxPcf: 50,
    freightClass: 55,
    label: "35 to < 50 PCF",
  },
  {
    sub: 13,
    minPcf: 50,
    maxPcf: null,
    freightClass: 50,
    label: "50 PCF or greater",
  },
] as const;

/**
 * Legacy 11-tier density scale, with Class 60 for any density of 30 PCF or more.
 */
export const LEGACY_11_TIER_SCALE: readonly NmfcTier[] = [
  ...NMFC_13_TIER_SCALE.slice(0, 10),
  {
    sub: 11,
    minPcf: 30,
    maxPcf: null,
    freightClass: 60,
    label: "30 PCF or greater",
  },
] as const;

export interface TierLookupResult {
  tier: NmfcTier;
  freightClass: FreightClassValue;
  sub: number;
  nextLowerClassTier: NmfcTier | null;
}

function clampNonNegative(n: number): number {
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}

/** Find the 13-tier class and the next lower class for pounds per cubic foot. */
export function lookupNmfc13Tier(pcf: number): TierLookupResult {
  const safePcf = clampNonNegative(pcf);
  const idx = NMFC_13_TIER_SCALE.findIndex(
    (t) => safePcf >= t.minPcf && (t.maxPcf === null || safePcf < t.maxPcf)
  );
  const tierIdx = idx >= 0 ? idx : NMFC_13_TIER_SCALE.length - 1;
  const tier = NMFC_13_TIER_SCALE[tierIdx];
  const nextLowerClassTier =
    tierIdx < NMFC_13_TIER_SCALE.length - 1
      ? NMFC_13_TIER_SCALE[tierIdx + 1]
      : null;

  return {
    tier,
    freightClass: tier.freightClass,
    sub: tier.sub,
    nextLowerClassTier,
  };
}

/** Find the legacy 11-tier class for pounds per cubic foot. */
export function lookupLegacy11Tier(pcf: number): {
  tier: NmfcTier;
  freightClass: FreightClassValue;
  sub: number;
} {
  const safePcf = clampNonNegative(pcf);
  const idx = LEGACY_11_TIER_SCALE.findIndex(
    (t) => safePcf >= t.minPcf && (t.maxPcf === null || safePcf < t.maxPcf)
  );
  const tier =
    idx >= 0
      ? LEGACY_11_TIER_SCALE[idx]
      : LEGACY_11_TIER_SCALE[LEGACY_11_TIER_SCALE.length - 1];

  return {
    tier,
    freightClass: tier.freightClass,
    sub: tier.sub,
  };
}

export interface CbmConversionInput {
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  weightKg: number;
  qty: number;
  dimDivisor?: 139 | 166;
}

export interface CbmConversionResult {
  qty: number;
  lengthIn: number;
  widthIn: number;
  heightIn: number;
  weightLbs: number;
  totalWeightLbs: number;
  cbmPerUnit: number;
  totalCbm: number;
  cubicFeetPerUnit: number;
  totalCubicFeet: number;
  densityPcf: number;
  freightClass13: FreightClassValue;
  sub13: number;
  legacyClass11: FreightClassValue;
  parcelDimWeightPerUnitLbs: number;
  totalParcelDimWeightLbs: number;
  billableParcelWeightLbs: number;
  lengthPlusGirthIn: number;
  exceedsParcelLimits: boolean;
}

/** Convert cm and kg to shipment volume, density class, and estimated parcel DIM weight. */
export function convertCbmToFreightClass(input: CbmConversionInput): CbmConversionResult {
  const lengthCm = clampNonNegative(input.lengthCm);
  const widthCm = clampNonNegative(input.widthCm);
  const heightCm = clampNonNegative(input.heightCm);
  const qty = clampNonNegative(input.qty);
  const divisor = input.dimDivisor === 166 ? 166 : 139;
  const lengthIn = lengthCm / 2.54;
  const widthIn = widthCm / 2.54;
  const heightIn = heightCm / 2.54;
  const weightLbs = clampNonNegative(input.weightKg) * 2.2046226218;
  const totalWeightLbs = weightLbs * qty;
  const cbmPerUnit = lengthCm * widthCm * heightCm / 1_000_000;
  const cubicInches = lengthIn * widthIn * heightIn;
  const cubicFeetPerUnit = cubicInches / 1728;
  const totalCubicFeet = cubicFeetPerUnit * qty;
  const densityPcf = totalCubicFeet > 0 ? totalWeightLbs / totalCubicFeet : 0;
  const tier = lookupNmfc13Tier(densityPcf);
  const parcelDimWeightPerUnitLbs = cubicInches / divisor;
  const totalParcelDimWeightLbs = parcelDimWeightPerUnitLbs * qty;
  const [longest, middle, shortest] = [lengthIn, widthIn, heightIn].sort((a, b) => b - a);
  const lengthPlusGirthIn = longest + 2 * (middle + shortest);

  return {
    qty, lengthIn, widthIn, heightIn, weightLbs, totalWeightLbs,
    cbmPerUnit, totalCbm: cbmPerUnit * qty, cubicFeetPerUnit, totalCubicFeet, densityPcf,
    freightClass13: tier.freightClass,
    sub13: tier.sub,
    legacyClass11: lookupLegacy11Tier(densityPcf).freightClass,
    parcelDimWeightPerUnitLbs, totalParcelDimWeightLbs,
    billableParcelWeightLbs: Math.max(totalWeightLbs, totalParcelDimWeightLbs),
    lengthPlusGirthIn,
    exceedsParcelLimits: longest > 108 || lengthPlusGirthIn > 165 || weightLbs > 150,
  };
}

type PalletOrientation = "straight" | "turned";

export interface LinearFeetInput {
  lengthIn: number;
  widthIn: number;
  heightIn: number;
  qty: number;
  stackable: boolean;
  trailerWidthIn?: number;
  trailerLengthFt?: number;
  trailerHeightIn?: number;
  orientation?: PalletOrientation | "auto";
}

export interface LinearFeetResult {
  orientation: PalletOrientation;
  alongIn: number;
  acrossIn: number;
  fitsWidth: boolean;
  canDoubleStack: boolean;
  floorSpotsNeeded: number;
  palletsAcross: number;
  rowsNeeded: number;
  linearFeet: number;
  trailerPercentUsed: number;
  exceeds12FtRule: boolean;
}

/** Estimate trailer floor space with 96-inch width and height and a 53-foot length by default. */
export function calculateLinearFeet({
  lengthIn, widthIn, heightIn, qty, stackable,
  trailerWidthIn = 96, trailerLengthFt = 53, trailerHeightIn = 96,
  orientation = "auto",
}: LinearFeetInput): LinearFeetResult {
  const length = clampNonNegative(lengthIn);
  const width = clampNonNegative(widthIn);
  const height = clampNonNegative(heightIn);
  const quantity = Math.round(clampNonNegative(qty));
  const canDoubleStack = stackable && height > 0 && height * 2 <= trailerHeightIn;
  const floorSpotsNeeded = canDoubleStack ? Math.ceil(quantity / 2) : quantity;

  function layout(direction: PalletOrientation, acrossIn: number, alongIn: number) {
    const palletsAcross = acrossIn > 0 && alongIn > 0
      ? Math.floor(clampNonNegative(trailerWidthIn) / acrossIn)
      : 0;
    const rowsNeeded = Math.ceil(floorSpotsNeeded / Math.max(1, palletsAcross));
    return {
      orientation: direction,
      acrossIn,
      alongIn,
      fitsWidth: palletsAcross >= 1,
      palletsAcross,
      rowsNeeded,
      linearFeet: (rowsNeeded * alongIn) / 12,
    };
  }

  const straight = layout("straight", width, length);
  const turned = layout("turned", length, width);
  const betterTurnedFit = turned.fitsWidth && (!straight.fitsWidth || turned.linearFeet < straight.linearFeet);
  const chosen = orientation === "turned" || (orientation === "auto" && betterTurnedFit)
    ? turned
    : straight;

  return {
    ...chosen,
    canDoubleStack,
    floorSpotsNeeded,
    trailerPercentUsed: trailerLengthFt > 0 ? (chosen.linearFeet / trailerLengthFt) * 100 : 0,
    exceeds12FtRule: chosen.linearFeet > 12,
  };
}

export interface ShipmentItem {
  length: number;
  width: number;
  height: number;
  weight: number;
  qty?: number;
  weightMode?: "per_unit" | "total";
  nonStackable?: boolean;
}

export interface ShipmentClassInput {
  items: readonly ShipmentItem[];
  unitSystem?: "imperial" | "metric";
  /** Rating height in inches in either unit system. Defaults to 96. */
  nonStackableHeightIn?: number;
}

export interface ShipmentClassResult {
  unitSystem: NonNullable<ShipmentClassInput["unitSystem"]>;
  totalPieces: number;
  totalWeightLbs: number;
  actualCubicFeet: number;
  effectiveCubicFeet: number;
  actualDensityPcf: number;
  effectiveDensityPcf: number;
  actualClass13: FreightClassValue;
  actualSub13: number;
  freightClass13: FreightClassValue;
  sub13: number;
  legacyClass11: FreightClassValue;
  classImprovedUnder13Tier: boolean;
  nonStackableTriggered: boolean;
}

const CM_PER_INCH = 2.54;
const LBS_PER_KG = 2.20462262185;
const CUBIC_INCHES_PER_CUBIC_FOOT = 1728;

/**
 * Rate combined handling units by total pounds divided by total rated cubic feet.
 * Use inches and pounds in imperial mode or centimeters and kilograms in metric mode.
 * Quantity defaults to one, and weight applies per unit unless weightMode is "total".
 * A non-stackable unit with positive height uses at least the configured rating height.
 */
export function calculateShipmentClass({
  items, unitSystem = "imperial", nonStackableHeightIn = 96,
}: ShipmentClassInput): ShipmentClassResult {
  const ratingHeight = clampNonNegative(nonStackableHeightIn);
  const lengthFactor = unitSystem === "metric" ? 1 / CM_PER_INCH : 1;
  const weightFactor = unitSystem === "metric" ? LBS_PER_KG : 1;
  let totalPieces = 0;
  let totalWeightLbs = 0;
  let actualCubicFeet = 0;
  let effectiveCubicFeet = 0;
  let nonStackableTriggered = false;

  for (const item of items) {
    const qty = Math.round(clampNonNegative(item.qty ?? 1));
    const length = clampNonNegative(item.length) * lengthFactor;
    const width = clampNonNegative(item.width) * lengthFactor;
    const height = clampNonNegative(item.height) * lengthFactor;
    const weight = clampNonNegative(item.weight) * weightFactor;
    const nonStackableApplied = Boolean(item.nonStackable) && height > 0 && height < ratingHeight;
    const effectiveHeight = nonStackableApplied ? ratingHeight : height;

    totalPieces += qty;
    totalWeightLbs += item.weightMode === "total" ? weight : weight * qty;
    actualCubicFeet += (length * width * height / CUBIC_INCHES_PER_CUBIC_FOOT) * qty;
    effectiveCubicFeet += (length * width * effectiveHeight / CUBIC_INCHES_PER_CUBIC_FOOT) * qty;
    nonStackableTriggered ||= nonStackableApplied;
  }

  const actualDensityPcf = actualCubicFeet > 0 ? totalWeightLbs / actualCubicFeet : 0;
  const effectiveDensityPcf = effectiveCubicFeet > 0 ? totalWeightLbs / effectiveCubicFeet : 0;
  const actual = lookupNmfc13Tier(actualDensityPcf);
  const effective = lookupNmfc13Tier(effectiveDensityPcf);
  const legacyClass11 = lookupLegacy11Tier(effectiveDensityPcf).freightClass;

  return {
    unitSystem,
    totalPieces,
    totalWeightLbs,
    actualCubicFeet,
    effectiveCubicFeet,
    actualDensityPcf,
    effectiveDensityPcf,
    actualClass13: actual.freightClass,
    actualSub13: actual.sub,
    freightClass13: effective.freightClass,
    sub13: effective.sub,
    legacyClass11,
    classImprovedUnder13Tier: effectiveDensityPcf > 0 && effective.freightClass < legacyClass11,
    nonStackableTriggered,
  };
}
