import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { SemanticScholarClient } from "./s2-client.js";
import { executeTool, getToolDefinitions } from "./tools.js";
const server = new Server({
    name: "semantic-scholar",
    version: "0.1.0"
}, {
    capabilities: {
        tools: {}
    }
});
const client = new SemanticScholarClient(process.env.SEMANTIC_SCHOLAR_API_KEY);
server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
        tools: getToolDefinitions()
    };
});
server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const result = await executeTool(client, request.params.name, request.params.arguments ?? {});
    const isError = typeof result.error === "string";
    return {
        isError,
        content: [
            {
                type: "text",
                text: JSON.stringify(result)
            }
        ]
    };
});
async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("semantic-scholar MCP server ready");
}
main().catch((error) => {
    const message = error instanceof Error ? error.stack ?? error.message : String(error);
    console.error(`semantic-scholar MCP server fatal error: ${message}`);
    process.exit(1);
});
