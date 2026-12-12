# List properties on every MCP tool schema

Tools that take no arguments leave out `parameters`, so Effect describes them with `Tool.EmptyParams`, which encodes to `{"type":"object","additionalProperties":false}` with no `properties`. JSON Schema allows that. GitHub Copilot's Gemini models do not: on OpenCode 2.5.0, a turn on `github-copilot/gemini-4-neon` failed with `HTTP 400: Bad Request` whenever `vault_status`, `project_ignored_files` or `schedule_list` was among the thread's tools. The same turn worked without the vault tools, and with them once those three schemas listed `"properties": {}`. OpenCode on its own worked because it had no such tool.

Effect has no clean way to make an empty parameter schema encode with `properties`: `Schema.Struct({})` encodes to `{"not":{"type":"null"}}`, and a `toJsonSchema` check adds the keyword inside an `allOf`.

So the router gives its registrations an `McpServer` (`ListedProperties`, in `features/mcp/listed-properties.ts`) whose `addTool` adds `"properties": {}` to every object schema in a tool's input schema that lacks it, nested ones included. This covers the vault tools, the manager-thread tools and the tools the gateway passes on from other MCP servers. Validation is unchanged: Effect still decodes arguments against the tool's own schema.
