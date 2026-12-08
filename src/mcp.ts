import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline";
import {
  LEGACY_11_TIER_SCALE,
  NMFC_13_TIER_SCALE,
  calculateLinearFeet,
  calculateShipmentClass,
  convertCbmToFreightClass,
  lookupLegacy11Tier,
  lookupNmfc13Tier,
  type LinearFeetInput,
  type ShipmentClassInput,
} from "./index.js";

const protocolVersions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const site = "https://palletclass.com";
type JsonObject = Record<string, unknown>;
type RequestId = string | number;
type Response = { jsonrpc: "2.0" } & (
  | { id: RequestId; result: JsonObject }
  | { id: RequestId | null; error: { code: number; message: string } }
);

type Schema = {
  description?: string;
} & (
  | { type: "number" | "integer"; minimum?: number; exclusiveMinimum?: number }
  | { type: "string"; enum: readonly string[] }
  | { type: "boolean" }
  | { type: "array"; items: Schema; minItems: number }
  | { type: "object"; properties: Record<string, Schema>; required: readonly string[]; additionalProperties: false }
);

function objectSchema(properties: Record<string, Schema>, required: readonly string[]): Schema {
  return { type: "object", properties, required, additionalProperties: false };
}

function positive(description: string, type: "number" | "integer" = "number"): Schema {
  return { type, exclusiveMinimum: 0, description };
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function matchesSchema(value: unknown, schema: Schema): boolean {
  switch (schema.type) {
    case "number":
    case "integer":
      return typeof value === "number" && Number.isFinite(value)
        && (schema.type !== "integer" || Number.isSafeInteger(value))
        && (schema.minimum === undefined || value >= schema.minimum)
        && (schema.exclusiveMinimum === undefined || value > schema.exclusiveMinimum);
    case "string":
      return typeof value === "string" && schema.enum.includes(value);
    case "boolean":
      return typeof value === "boolean";
    case "array":
      return Array.isArray(value) && value.length >= schema.minItems
        && value.every((item) => matchesSchema(item, schema.items));
    case "object":
      return isObject(value) && schema.required.every((key) => Object.hasOwn(value, key))
        && Object.entries(value).every(([key, field]) =>
          Object.hasOwn(schema.properties, key) && matchesSchema(field, schema.properties[key]));
  }
}

interface Tool {
  name: string;
  description: string;
  inputSchema: Schema;
  url: string;
  calculate: (args: never) => JsonObject;
}

const tools: readonly Tool[] = [
  {
    name: "calculate_freight_class",
    description: "Estimate LTL freight class from shipment dimensions and weight, with optional non-stackable rating.",
    inputSchema: objectSchema({
      items: {
        type: "array", minItems: 1,
        items: objectSchema({
          length: positive("Length per piece in inches or centimeters."),
          width: positive("Width per piece in inches or centimeters."),
          height: positive("Height per piece in inches or centimeters."),
          weight: positive("Weight in pounds or kilograms."),
          qty: positive("Pieces on this line. Defaults to 1.", "integer"),
          weightMode: { type: "string", enum: ["per_unit", "total"], description: "Defaults to per_unit." },
          nonStackable: { type: "boolean", description: "Apply the minimum rating height to this line." },
        }, ["length", "width", "height", "weight"]),
      },
      unitSystem: { type: "string", enum: ["imperial", "metric"], description: "Defaults to inches and pounds." },
      nonStackableHeightIn: positive("Minimum rating height in inches. Defaults to 96."),
    }, ["items"]),
    url: site + "/",
    calculate: (args: ShipmentClassInput) => ({ ...calculateShipmentClass(args) }),
  },
  {
    name: "lookup_nmfc_density_scale",
    description: "Look up the 13-tier and legacy NMFC classes at a density, or retrieve both complete scales.",
    inputSchema: objectSchema({
      pcf: { type: "number", minimum: 0, description: "Density in pounds per cubic foot." },
    }, []),
    url: site + "/nmfc-density-chart",
    calculate: ({ pcf }: { pcf?: number }) => pcf === undefined
      ? { nmfc13Tier: NMFC_13_TIER_SCALE.map((tier) => ({ ...tier })), legacy11Tier: LEGACY_11_TIER_SCALE.map((tier) => ({ ...tier })) }
      : { pcf, nmfc13Tier: lookupNmfc13Tier(pcf), legacy11Tier: lookupLegacy11Tier(pcf) },
  },
  {
    name: "calculate_linear_feet",
    description: "Estimate trailer floor space and flag loads that use more than 12 linear feet.",
    inputSchema: objectSchema({
      lengthIn: positive("Length per pallet in inches."),
      widthIn: positive("Width per pallet in inches."),
      heightIn: positive("Height per pallet in inches."),
      qty: positive("Number of pallets.", "integer"),
      stackable: { type: "boolean", description: "Allow double stacking if the pallets fit." },
      trailerWidthIn: positive("Interior width in inches. Defaults to 96."),
      trailerLengthFt: positive("Interior length in feet. Defaults to 53."),
      trailerHeightIn: positive("Interior height in inches. Defaults to 96."),
      orientation: { type: "string", enum: ["auto", "straight", "turned"], description: "Auto selects the shorter layout that fits." },
    }, ["lengthIn", "widthIn", "heightIn", "qty", "stackable"]),
    url: site + "/linear-feet-calculator",
    calculate: (args: LinearFeetInput) => ({ ...calculateLinearFeet(args) }),
  },
  {
    name: "convert_cbm_to_pcf",
    description: "Convert total cubic meters and kilograms to cubic feet, pounds, density, and estimated NMFC class.",
    inputSchema: objectSchema({
      cbm: positive("Total shipment volume in cubic meters."),
      weightKg: positive("Total shipment weight in kilograms."),
    }, ["cbm", "weightKg"]),
    url: site + "/cbm-to-cubic-feet-calculator",
    calculate: ({ cbm, weightKg }: { cbm: number; weightKg: number }) => {
      // Density depends on total volume, so an equal-volume cube is sufficient.
      const sideCm = Math.cbrt(cbm) * 100;
      const { totalCubicFeet, totalWeightLbs, densityPcf, freightClass13, sub13, legacyClass11 } =
        convertCbmToFreightClass({ lengthCm: sideCm, widthCm: sideCm, heightCm: sideCm, weightKg, qty: 1 });
      return { totalCbm: cbm, totalCubicFeet, totalWeightLbs, densityPcf, freightClass13, sub13, legacyClass11 };
    },
  },
];

function error(id: RequestId | null, code: number, message: string): Response {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function success(id: RequestId, result: JsonObject): Response {
  return { jsonrpc: "2.0", id, result };
}

/** Handle one decoded JSON-RPC message without reading from or writing to a stream. */
export function handleJsonRpc(message: unknown): Response | undefined {
  if (!isObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return error(null, -32600, "Invalid Request");
  }

  if (!Object.hasOwn(message, "id")) return undefined;
  const { id, method, params } = message;
  if (typeof id !== "string" && (typeof id !== "number" || !Number.isFinite(id))) {
    return error(null, -32600, "Invalid Request");
  }
  if (params !== undefined && !isObject(params)) return error(id, -32602, "Invalid params");

  switch (method) {
    case "initialize": {
      const requested = params?.protocolVersion;
      if (typeof requested !== "string") return error(id, -32602, "Expected a protocolVersion string");
      return success(id, {
        protocolVersion: protocolVersions.includes(requested) ? requested : protocolVersions[0],
        capabilities: { tools: {} },
        serverInfo: { name: "nmfc-freight-class", version: "0.2.0" },
      });
    }
    case "ping":
      return success(id, {});
    case "tools/list":
      return success(id, { tools: tools.map(({ name, description, inputSchema }) => ({
        name, description, inputSchema: structuredClone(inputSchema),
      })) });
    case "tools/call": {
      const tool = tools.find(({ name }) => name === params?.name);
      if (!tool) return error(id, -32602, "Unknown or missing tool name");
      const args = params?.arguments === undefined ? {} : params.arguments;
      if (!matchesSchema(args, tool.inputSchema)) {
        return error(id, -32602, `Arguments do not match the input schema for ${tool.name}`);
      }
      const result = tool.calculate(args as never);
      if (Object.values(result).some((value) => typeof value === "number" && !Number.isFinite(value))) {
        return error(id, -32602, "Calculation exceeds the supported numeric range");
      }
      const structuredContent = structuredClone({ ...result, url: tool.url });
      return success(id, { content: [{ type: "text", text: JSON.stringify(structuredContent) }], structuredContent });
    }
    default:
      return error(id, -32601, "Method not found");
  }
}

export function startStdioServer(): void {
  const lines = createInterface({ input: stdin, crlfDelay: Infinity, terminal: false });
  lines.on("line", (line) => {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      stdout.write(JSON.stringify(error(null, -32700, "Parse error")) + "\n");
      return;
    }
    const response = handleJsonRpc(message);
    if (response) stdout.write(JSON.stringify(response) + "\n");
  });
}
