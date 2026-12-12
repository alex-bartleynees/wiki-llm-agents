import { Effect, Layer, Predicate } from "effect";
import { McpSchema, McpServer } from "effect/ai";

const SCHEMA_LISTS = ["anyOf", "oneOf", "allOf", "prefixItems"] as const;
const SCHEMA_MAPS = ["properties", "$defs", "definitions"] as const;
const SCHEMA_VALUES = ["items", "additionalProperties", "not"] as const;

const mapValues = (record: Record<string, unknown>, f: (value: unknown) => unknown) =>
  Object.fromEntries(Object.entries(record).map(([key, value]) => [key, f(value)]));

export const withListedProperties = (schema: unknown): unknown => {
  if (Array.isArray(schema)) return schema.map(withListedProperties);
  if (!Predicate.isObject(schema)) return schema;
  const out: Record<string, unknown> = { ...schema };
  for (const key of SCHEMA_LISTS) if (Array.isArray(out[key])) out[key] = out[key].map(withListedProperties);
  for (const key of SCHEMA_MAPS) if (Predicate.isObject(out[key])) out[key] = mapValues(out[key] as Record<string, unknown>, withListedProperties);
  for (const key of SCHEMA_VALUES) if (Predicate.isObject(out[key])) out[key] = withListedProperties(out[key]);
  if (out.type === "object" && out.properties === undefined) return { type: "object", properties: {}, ...out };
  return out;
};

export const ListedProperties = Layer.effect(
  McpServer.McpServer,
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    return McpServer.McpServer.of({
      ...server,
      addTool: (options) =>
        server.addTool({
          ...options,
          tool: new McpSchema.Tool({ ...options.tool, inputSchema: withListedProperties(options.tool.inputSchema) as McpSchema.ToolJson }),
        }),
    });
  }),
);
