import { describe, expect, it } from "vitest";
import { withListedProperties } from "./listed-properties.js";

describe("withListedProperties", () => {
  it("lists no properties on an object schema that has none", () => {
    expect(withListedProperties({ type: "object", additionalProperties: false })).toEqual({ type: "object", properties: {}, additionalProperties: false });
  });

  it("leaves listed properties as they are", () => {
    const schema = { type: "object", properties: { path: { type: "string" } }, required: ["path"], additionalProperties: false };
    expect(withListedProperties(schema)).toEqual(schema);
  });

  it("reaches objects inside properties, arrays, unions, records and definitions", () => {
    expect(
      withListedProperties({
        type: "object",
        properties: {
          options: { type: "object" },
          list: { type: "array", items: { type: "object" } },
          either: { anyOf: [{ type: "object" }, { type: "null" }] },
          byName: { type: "object", additionalProperties: { type: "object" } },
          ref: { $ref: "#/$defs/Empty" },
        },
        $defs: { Empty: { type: "object" } },
      }),
    ).toEqual({
      type: "object",
      properties: {
        options: { type: "object", properties: {} },
        list: { type: "array", items: { type: "object", properties: {} } },
        either: { anyOf: [{ type: "object", properties: {} }, { type: "null" }] },
        byName: { type: "object", properties: {}, additionalProperties: { type: "object", properties: {} } },
        ref: { $ref: "#/$defs/Empty" },
      },
      $defs: { Empty: { type: "object", properties: {} } },
    });
  });

  it("leaves a boolean schema alone", () => {
    expect(withListedProperties({ type: "object", properties: { anything: true } })).toEqual({ type: "object", properties: { anything: true } });
  });
});
