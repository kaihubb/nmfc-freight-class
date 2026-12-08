import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import test from "node:test";

const pallet = { length: 48, width: 40, height: 36, weight: 1200 };
const trailer = { lengthIn: 48, widthIn: 40, heightIn: 48, qty: 8, stackable: false };
const site = "https://palletclass.com";

async function exchange(t, messages) {
  const child = spawn(process.execPath, ["bin/nmfc-mcp.mjs"], {
    cwd: new URL("../", import.meta.url),
  });
  t.after(() => child.kill());
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
  child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
  child.stdin.on("error", (error) => {
    if (error.code !== "EPIPE") throw error;
  });
  const closed = once(child, "close");
  child.stdin.end(messages.map((message) => typeof message === "string" ? message : JSON.stringify(message)).join("\n") + "\n");
  assert.deepEqual(await closed, [0, null], stderr);
  assert.equal(stderr, "");
  assert.ok(stdout.endsWith("\n"));
  return stdout.slice(0, -1).split("\n").map((line) => JSON.parse(line));
}

function payload(response, path) {
  const result = response.result;
  assert.equal(result?.isError, undefined);
  const data = JSON.parse(result.content[0].text);
  assert.equal(result.content[0].type, "text");
  assert.deepEqual(data, result.structuredContent);
  assert.equal(data.url, site + path);
  return data;
}

function closeTo(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≈ ${expected}`);
}

test("stdio negotiates MCP, lists tools, calculates freight, and survives bad input", { timeout: 5000 }, async (t) => {
  const request = (id, method, params) => ({ jsonrpc: "2.0", id, method, params });
  const call = (id, name, args) => request(id, "tools/call", { name, arguments: args });
  const messages = await exchange(t, [
    request(1, "initialize", {
      protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "freight-test", version: "1.0.0" },
    }),
    { jsonrpc: "2.0", method: "notifications/initialized" },
    request(2, "ping"),
    request(3, "tools/list"),
    call(4, "calculate_freight_class", { items: [{ ...pallet, weight: 1400 }] }),
    call(5, "calculate_freight_class", { items: [{ ...pallet, weight: 2000 }] }),
    call(6, "calculate_freight_class", { items: [{ ...pallet, nonStackable: true }] }),
    call(7, "lookup_nmfc_density_scale", { pcf: 35 }),
    call(8, "lookup_nmfc_density_scale", {}),
    call(9, "calculate_linear_feet", { ...trailer, orientation: "straight" }),
    call(10, "calculate_linear_feet", { ...trailer, orientation: "turned" }),
    call(11, "convert_cbm_to_pcf", { cbm: 1, weightKg: 100 }),
    call(12, "calculate_freight_class", { items: [{ ...pallet, weight: -1 }] }),
    call(13, "calculate_linear_feet", { ...trailer, qty: 0 }),
    call(14, "convert_cbm_to_pcf", { cbm: 1 }),
    request(15, "unknown"),
    '{"jsonrpc":',
    request(16, "ping"),
  ]);

  assert.deepEqual(messages.map(({ id }) => id), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, null, 16]);
  assert.ok(messages.every(({ jsonrpc }) => jsonrpc === "2.0"));
  const [init, ping, list, class55, class50, nonStackable, lookup, table, straight, turned, cbm,
    negative, zero, missing, unknown, malformed, finalPing] = messages;
  assert.equal(init.result.protocolVersion, "2024-11-05");
  assert.deepEqual(init.result.capabilities.tools, {});
  assert.deepEqual(init.result.serverInfo, { name: "nmfc-freight-class", version: "0.2.0" });
  assert.deepEqual(ping.result, {});
  assert.deepEqual(finalPing.result, {});

  const expectedFields = {
    calculate_freight_class: ["items"],
    lookup_nmfc_density_scale: [],
    calculate_linear_feet: ["lengthIn", "widthIn", "heightIn", "qty", "stackable"],
    convert_cbm_to_pcf: ["cbm", "weightKg"],
  };
  assert.deepEqual(list.result.tools.map(({ name }) => name), Object.keys(expectedFields));
  for (const { name, description, inputSchema } of list.result.tools) {
    assert.ok(description.length > 0);
    assert.equal(inputSchema.type, "object");
    assert.deepEqual(inputSchema.required, expectedFields[name]);
    for (const field of inputSchema.required) assert.ok(inputSchema.properties[field]);
  }
  const itemSchema = list.result.tools[0].inputSchema.properties.items.items;
  assert.deepEqual(itemSchema.required, ["length", "width", "height", "weight"]);
  assert.equal(itemSchema.properties.nonStackable.type, "boolean");
  assert.equal(list.result.tools[1].inputSchema.properties.pcf.type, "number");
  assert.deepEqual(list.result.tools[2].inputSchema.properties.orientation.enum, ["auto", "straight", "turned"]);

  for (const [response, pcf, freightClass] of [[class55, 35, 55], [class50, 50, 50]]) {
    const data = payload(response, "/");
    assert.equal(data.effectiveDensityPcf, pcf);
    assert.equal(data.freightClass13, freightClass);
    assert.equal(data.legacyClass11, 60);
  }
  const rated = payload(nonStackable, "/");
  assert.equal(rated.actualClass13, 60);
  assert.equal(rated.effectiveDensityPcf, 11.25);
  assert.equal(rated.freightClass13, 92.5);
  assert.equal(rated.nonStackableTriggered, true);

  const tier = payload(lookup, "/nmfc-density-chart");
  assert.equal(tier.pcf, 35);
  assert.equal(tier.nmfc13Tier.freightClass, 55);
  assert.equal(tier.legacy11Tier.freightClass, 60);
  assert.deepEqual(payload(table, "/nmfc-density-chart").nmfc13Tier.map(({ freightClass }) => freightClass),
    [400, 300, 250, 175, 125, 100, 92.5, 85, 70, 65, 60, 55, 50]);

  for (const [response, orientation, feet] of [[straight, "straight", 16], [turned, "turned", 160 / 12]]) {
    const data = payload(response, "/linear-feet-calculator");
    assert.equal(data.orientation, orientation);
    assert.equal(data.linearFeet, feet);
    assert.equal(data.palletsAcross, 2);
    assert.equal(data.exceeds12FtRule, true);
  }

  const converted = payload(cbm, "/cbm-to-cubic-feet-calculator");
  assert.equal(converted.totalCbm, 1);
  closeTo(converted.totalCubicFeet, 35.31466672148859);
  closeTo(converted.totalWeightLbs, 220.46226218);
  closeTo(converted.densityPcf, 6.242796057476343);
  assert.equal(converted.freightClass13, 125);

  for (const response of [negative, zero, missing]) {
    assert.ok(response.result?.isError === true || response.error?.code === -32602);
  }
  assert.equal(unknown.error.code, -32601);
  assert.equal(malformed.error.code, -32700);
});
