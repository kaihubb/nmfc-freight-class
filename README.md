# nmfc-freight-class

Estimate US LTL freight class with the NMFC 13-tier density scale. The package includes a TypeScript API, a command-line calculator, and a local MCP server. It requires Node.js 18 or later and has zero runtime dependencies.

## Install and run

```sh
npm install nmfc-freight-class
npx nmfc-freight-class 48 40 36 1200
```

A 48 × 40 × 36 inch pallet at 1,200 lb rates at 30.00 pounds per cubic foot (PCF), Class 60. The installed command is `nmfc-class`. Use `--qty` for identical pallets, `--metric` for centimeters and kilograms, or `--json` for machine-readable output. `--non-stackable` uses a minimum rating height of 96 inches. Pass a different rating height in inches if the carrier specifies one.

```sh
npx nmfc-class --l 48 --w 40 --h 36 --weight 1200 --qty 2 --non-stackable --json
```

## TypeScript API

```ts
import {
  calculateShipmentClass,
  calculateLinearFeet,
  convertCbmToFreightClass,
} from "nmfc-freight-class";

const shipment = calculateShipmentClass({
  items: [{ length: 48, width: 40, height: 36, weight: 1200, nonStackable: true }],
});
// Actual density: 30.00 PCF, Class 60. Rated density: 11.25 PCF, Class 92.5.

const trailer = calculateLinearFeet({
  lengthIn: 48, widthIn: 40, heightIn: 48, qty: 8, stackable: true,
});
// Turned pallets use about 6.67 linear feet with double stacking.

const carton = convertCbmToFreightClass({
  lengthCm: 60, widthCm: 40, heightCm: 40, weightKg: 12, qty: 2, dimDivisor: 139,
});
// 0.192 total cubic meters at about 7.80 PCF, Class 125.
```

`calculateShipmentClass` combines weight and cube across all items. Each line defaults to one piece and per-piece weight. Use `weightMode: "total"` for the weight of the entire line and `unitSystem: "metric"` for dimensions in centimeters and weight in kilograms. The result includes both physical and rated density, plus the legacy class at the rated density.

`calculateLinearFeet` compares straight and turned layouts by default. Its default trailer is 53 feet long, 96 inches wide, and 96 inches high. `exceeds12FtRule` is true when the load uses more than 12 linear feet.

`convertCbmToFreightClass` converts metric dimensions to cubic feet, calculates density, and estimates parcel dimensional (DIM) weight using divisor `139` or `166`. `exceedsParcelLimits` checks 108 inches of length, 165 inches of length plus girth, and 150 lb per piece.

Use `lookupNmfc13Tier(pcf)` or `lookupLegacy11Tier(pcf)` when the density is already known. The same tables are exported as `NMFC_13_TIER_SCALE` and `LEGACY_11_TIER_SCALE`.

## MCP Server (Claude Desktop / Cursor / Codex / Antigravity)

The server runs locally over stdio. It requires no API key or network access at runtime.

Build it from this package directory with `npm install` and `npm run build`. Replace `<package-directory>` with the full path to this directory. If your client cannot find Node.js on its PATH, use the full path to the Node.js executable for `command`. The installed package also exposes the `nmfc-class-mcp` command.

Use this entry in Claude Desktop's `claude_desktop_config.json`, Cursor's `mcp.json`, or Antigravity's `mcp_config.json`.

```json
{
  "mcpServers": {
    "nmfc-freight-class": {
      "command": "node",
      "args": ["<package-directory>/bin/nmfc-mcp.mjs"]
    }
  }
}
```

For Codex, add the following to `config.toml`.

```toml
[mcp_servers.nmfc-freight-class]
command = "node"
args = ["<package-directory>/bin/nmfc-mcp.mjs"]
```

| Tool | Inputs and result |
| --- | --- |
| `calculate_freight_class` | Supply shipment `items` with dimensions and weight. Set `nonStackable` per line to apply the rating height. Returns physical and rated density and freight class. |
| `lookup_nmfc_density_scale` | Supply `pcf` for a class lookup under both scales. Omit it to return the full 13-tier and legacy tables. |
| `calculate_linear_feet` | Supply pallet dimensions in inches, `qty`, and `stackable`. Choose straight, turned, or automatic orientation to estimate trailer space and check the 12-foot threshold. |
| `convert_cbm_to_pcf` | Supply total `cbm` and `weightKg`. Returns cubic feet, pounds, PCF, and estimated freight class. |

### Glama MCP server listing

[![nmfc-freight-class MCP server on Glama](https://glama.ai/mcp/servers/kaihubb/nmfc-freight-class/badge)](https://glama.ai/mcp/servers/kaihubb/nmfc-freight-class)

You can view this server on [Glama](https://glama.ai/mcp/servers/kaihubb/nmfc-freight-class) to browse its four freight tools, check its listing details and quality score, or test MCP servers with [Glama MCP Inspector](https://glama.ai/mcp/inspector) before local installation.

## NMFTA 13-tier density scale

| Sub | Density (PCF) | Freight class |
| --- | --- | ---: |
| 1 | Under 1 | 400 |
| 2 | 1 to under 2 | 300 |
| 3 | 2 to under 4 | 250 |
| 4 | 4 to under 6 | 175 |
| 5 | 6 to under 8 | 125 |
| 6 | 8 to under 10 | 100 |
| 7 | 10 to under 12 | 92.5 |
| 8 | 12 to under 15 | 85 |
| 9 | 15 to under 22.5 | 70 |
| 10 | 22.5 to under 30 | 65 |
| 11 | 30 to under 35 | 60 |
| 12 | 35 to under 50 | 55 |
| 13 | 50 or more | 50 |

## Online tools

- [Free browser freight class calculator](https://palletclass.com/)
- [NMFC density chart and printable 13-tier wall poster PDF](https://palletclass.com/nmfc-density-chart)
- [VICS short-form bill of lading PDF generator](https://palletclass.com/bill-of-lading-generator)

## Rating limits

The package provides density-only estimates and contains no proprietary ClassIT tables. Check the commodity's NMFC item in NMFTA ClassIT for its classification and handling, stowability, or liability rules. Check the carrier tariff for rating height, linear-foot minimums, parcel limits, and other charges.

## Develop locally

```sh
npm install
npm test
```
