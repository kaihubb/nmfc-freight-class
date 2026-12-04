import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import {
  LEGACY_11_TIER_SCALE,
  NMFC_13_TIER_SCALE,
  calculateLinearFeet,
  calculateShipmentClass,
  convertCbmToFreightClass,
  lookupLegacy11Tier,
  lookupNmfc13Tier,
} from "../dist/index.js";

const pallet = { length: 48, width: 40, height: 36, weight: 1200 };
const closeTo = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≈ ${expected}`);

test("matches every NMFC Sub 1–13 boundary and the open upper tier", () => {
  const cases = [
    [0, 1, 400], [0.5, 1, 400], [1, 2, 300], [2, 3, 250], [4, 4, 175],
    [6, 5, 125], [8, 6, 100], [10, 7, 92.5], [12, 8, 85], [15, 9, 70],
    [22.5, 10, 65], [30, 11, 60], [35, 12, 55], [50, 13, 50], [65, 13, 50],
  ];
  assert.equal(NMFC_13_TIER_SCALE.length, 13);
  assert.equal(LEGACY_11_TIER_SCALE.length, 11);
  for (const [pcf, sub, freightClass] of cases) {
    const result = lookupNmfc13Tier(pcf);
    assert.equal(result.sub, sub, `${pcf} PCF`);
    assert.equal(result.freightClass, freightClass, `${pcf} PCF`);
    assert.equal(result.nextLowerClassTier?.sub ?? null, sub < 13 ? sub + 1 : null);
  }
});

test("35 and 50 PCF use the new classes while the legacy scale stays at Class 60", () => {
  for (const [pcf, freightClass] of [[35, 55], [50, 50]]) {
    assert.equal(lookupNmfc13Tier(pcf).freightClass, freightClass);
    assert.equal(lookupLegacy11Tier(pcf).freightClass, 60);
  }
  const result = calculateShipmentClass({ items: [{ ...pallet, weight: 1600 }] });
  assert.equal(result.effectiveDensityPcf, 40);
  assert.equal(result.freightClass13, 55);
  assert.equal(result.legacyClass11, 60);
});

test("shipment class aggregates unit and line weights after metric conversion", () => {
  const metric = { length: 121.92, width: 101.6, height: 91.44 };
  const result = calculateShipmentClass({ unitSystem: "metric", items: [
    { ...metric, qty: 2, weight: 1000 / 2.20462262185 },
    { ...metric, qty: 2, weight: 2000 / 2.20462262185, weightMode: "total" },
  ] });
  assert.equal(result.totalPieces, 4);
  closeTo(result.totalWeightLbs, 4000);
  closeTo(result.actualCubicFeet, 160);
  closeTo(result.actualDensityPcf, 25);
  assert.equal(result.freightClass13, 65);
});

test("non-stackable freight uses a 96-inch rating height by default", () => {
  const result = calculateShipmentClass({ items: [{ ...pallet, nonStackable: true }] });
  assert.equal(result.actualDensityPcf, 30);
  assert.equal(result.actualClass13, 60);
  assert.equal(result.effectiveDensityPcf, 11.25);
  assert.equal(result.freightClass13, 92.5);
  assert.equal(result.nonStackableTriggered, true);
  const custom = calculateShipmentClass({ nonStackableHeightIn: 48, items: [{ ...pallet, nonStackable: true }] });
  assert.equal(custom.effectiveDensityPcf, 22.5);
});

test("negative, NaN, and infinite inputs clamp to zero", () => {
  for (const value of [-1, NaN, Infinity, -Infinity]) {
    assert.equal(lookupNmfc13Tier(value).freightClass, 400);
    assert.equal(lookupLegacy11Tier(value).freightClass, 400);
    const result = calculateShipmentClass({ items: [{ length: value, width: value, height: value, weight: value, qty: value }] });
    assert.equal(result.totalPieces, 0);
    assert.equal(result.totalWeightLbs, 0);
    assert.equal(result.effectiveDensityPcf, 0);
    assert.equal(result.freightClass13, 400);
  }
  const linear = calculateLinearFeet({ lengthIn: -1, widthIn: Infinity, heightIn: NaN, qty: NaN, stackable: true });
  assert.equal(linear.linearFeet, 0);
  assert.equal(linear.fitsWidth, false);
  const cbm = convertCbmToFreightClass({ lengthCm: -1, widthCm: Infinity, heightCm: NaN, weightKg: Infinity, qty: -1 });
  assert.equal(cbm.totalCbm, 0);
  assert.equal(cbm.densityPcf, 0);
  assert.equal(cbm.billableParcelWeightLbs, 0);
});

test("linear feet compares straight and turned 53-foot layouts and accounts for stacking", () => {
  const input = { lengthIn: 48, widthIn: 40, heightIn: 48, qty: 8, stackable: false };
  const straight = calculateLinearFeet({ ...input, orientation: "straight" });
  assert.equal(straight.linearFeet, 16);
  const turned = calculateLinearFeet(input);
  assert.equal(turned.orientation, "turned");
  assert.equal(turned.palletsAcross, 2);
  assert.equal(turned.linearFeet, 160 / 12);
  closeTo(turned.trailerPercentUsed, 160 / 12 / 53 * 100);
  assert.equal(turned.exceeds12FtRule, true);
  assert.equal(calculateLinearFeet({ ...input, trailerWidthIn: 44 }).orientation, "straight");
  const stacked = calculateLinearFeet({ ...input, stackable: true });
  assert.equal(stacked.canDoubleStack, true);
  assert.equal(stacked.floorSpotsNeeded, 4);
  assert.equal(stacked.linearFeet, 80 / 12);
  assert.equal(stacked.exceeds12FtRule, false);
  const atLimit = calculateLinearFeet({ ...input, qty: 6, orientation: "straight" });
  assert.equal(atLimit.linearFeet, 12);
  assert.equal(atLimit.exceeds12FtRule, false);
});

test("CBM conversion returns density, freight class, parcel DIM weight, and limit checks", () => {
  const input = { lengthCm: 60, widthCm: 40, heightCm: 40, weightKg: 12, qty: 2 };
  const carton = convertCbmToFreightClass(input);
  const cubicInches = 96_000 / 2.54 ** 3;
  assert.equal(carton.totalCbm, 0.192);
  closeTo(carton.totalCubicFeet, 2 * cubicInches / 1728);
  closeTo(carton.densityPcf, 12 * 2.2046226218 / (cubicInches / 1728));
  assert.equal(carton.freightClass13, 125);
  closeTo(carton.parcelDimWeightPerUnitLbs, cubicInches / 139);
  assert.equal(carton.billableParcelWeightLbs, carton.totalParcelDimWeightLbs);
  assert.equal(carton.exceedsParcelLimits, false);
  const divisor166 = convertCbmToFreightClass({ ...input, dimDivisor: 166 });
  closeTo(divisor166.parcelDimWeightPerUnitLbs, cubicInches / 166);
  const heavy = convertCbmToFreightClass({ ...input, weightKg: 70 });
  assert.equal(heavy.exceedsParcelLimits, true);
  assert.equal(heavy.billableParcelWeightLbs, heavy.totalWeightLbs);
  assert.equal(convertCbmToFreightClass({ ...input, lengthCm: 280 }).exceedsParcelLimits, true);
  assert.equal(convertCbmToFreightClass({ ...input, lengthCm: 250, widthCm: 60, heightCm: 60 }).exceedsParcelLimits, true);
});

function runCli(...args) {
  return spawnSync(process.execPath, ["./bin/nmfc-class.mjs", ...args], {
    cwd: new URL("../", import.meta.url), encoding: "utf8",
  });
}

test("CLI accepts positional and flag input, metric units, and optional rating height", () => {
  const standard = runCli("48", "40", "36", "1200", "--json");
  assert.equal(standard.status, 0, standard.stderr);
  assert.equal(JSON.parse(standard.stdout).freightClass13, 60);
  const nonStackable = runCli("48", "40", "36", "1200", "--non-stackable");
  assert.equal(nonStackable.status, 0, nonStackable.stderr);
  assert.match(nonStackable.stdout, /Class 92\.5/);
  assert.match(nonStackable.stdout, /11\.25 PCF/);
  const custom = runCli("--non-stackable", "48", "--l", "48", "--w", "40", "--h", "36", "--weight", "1200", "--json");
  assert.equal(custom.status, 0, custom.stderr);
  assert.equal(JSON.parse(custom.stdout).freightClass13, 65);
  const metric = runCli("121.92", "101.6", "91.44", "500", "--metric", "--qty", "2", "--json");
  assert.equal(metric.status, 0, metric.stderr);
  assert.equal(JSON.parse(metric.stdout).freightClass13, 65);
  assert.equal(JSON.parse(metric.stdout).totalPieces, 2);
  assert.match(runCli("48", "40", "36", "1600").stdout, /Class 55.*legacy Class 60/i);
  assert.match(runCli("--help").stdout, /https:\/\/palletclass\.com\//);
});

test("CLI exits 1 for missing, invalid, or unknown inputs", () => {
  for (const args of [[], ["48", "40", "36", "NaN"], ["-48", "40", "36", "1200"], ["48", "40", "36", "1200", "--qty", "1.5"], ["--unknown"]]) {
    const result = runCli(...args);
    assert.equal(result.status, 1, args.join(" "));
    assert.notEqual(result.stderr, "");
  }
});
