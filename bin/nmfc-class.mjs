#!/usr/bin/env node
import { calculateShipmentClass } from "../dist/index.js";

const HELP = `Usage
  nmfc-class L W H WEIGHT [options]
  nmfc-class --l L --w W --h H --weight WEIGHT [options]

Options
  --qty N                    Number of identical handling units (default 1)
  --metric                   Use centimeters and kilograms (default inches and pounds)
  --non-stackable [HEIGHT]   Rate at a minimum height in inches (default 96)
  --json                     Print the full calculation as JSON
  --help                     Show this help

WEIGHT is per handling unit. This is a density-only estimate.
The 13-tier scale rates 35 to under 50 PCF as Class 55 and 50 PCF or more as Class 50.
The legacy scale rates both ranges as Class 60.

Browser calculator and density chart at https://palletclass.com/`;

const DIMENSION_FLAGS = ["--l", "--w", "--h", "--weight"];

function positiveNumber(value, name) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    throw new Error(`${name} must be a positive number.`);
  }
  return number;
}

function parseOptions(args) {
  const positional = [];
  const named = new Map();
  let qty = 1;
  let metric = false;
  let json = false;
  let nonStackable = false;
  let heightCandidate;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (DIMENSION_FLAGS.includes(arg)) {
      named.set(arg, positiveNumber(args[++i], arg));
    } else if (arg === "--qty") {
      qty = positiveNumber(args[++i], arg);
      if (!Number.isSafeInteger(qty)) throw new Error("--qty must be a positive integer.");
    } else if (arg === "--metric") {
      metric = true;
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--non-stackable") {
      nonStackable = true;
      heightCandidate = args[i + 1]?.startsWith("--") ? undefined : positional.length;
    } else if (arg.startsWith("--")) {
      throw new Error(`Unknown option ${arg}.`);
    } else {
      positional.push(arg);
    }
  }

  // When a bare flag precedes the four dimensions, their first value is still the length.
  let nonStackableHeightIn;
  const expectedPositionals = named.size > 0 ? 0 : 4;
  if (positional.length === expectedPositionals + 1 && heightCandidate !== undefined) {
    const [height] = positional.splice(heightCandidate, 1);
    nonStackableHeightIn = positiveNumber(height, "Non-stackable rating height");
  }
  if (positional.length !== expectedPositionals || (named.size > 0 && named.size !== 4)) {
    throw new Error("Provide length, width, height, and weight as four values or four named options.");
  }
  const [length, width, height, weight] = DIMENSION_FLAGS.map((flag, index) =>
    named.get(flag) ?? positiveNumber(positional[index], flag)
  );
  return {
    json,
    input: {
      unitSystem: metric ? "metric" : "imperial",
      nonStackableHeightIn,
      items: [{ length, width, height, weight, qty, nonStackable }],
    },
  };
}

function main(args) {
  if (args.includes("--help")) {
    console.log(HELP);
    return;
  }

  const { input, json } = parseOptions(args);
  const result = calculateShipmentClass(input);
  if (json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log(`NMFC 13-tier Class ${result.freightClass13} (Sub ${result.sub13})`);
  console.log(`Rated density: ${result.effectiveDensityPcf.toFixed(2)} PCF`);
  if (result.nonStackableTriggered) {
    console.log(`Actual density: ${result.actualDensityPcf.toFixed(2)} PCF (Class ${result.actualClass13})`);
  }
  if (result.classImprovedUnder13Tier) {
    console.log(`Class ${result.freightClass13} at this density was legacy Class ${result.legacyClass11}.`);
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  console.error("Run nmfc-class --help for usage.");
  process.exitCode = 1;
}
