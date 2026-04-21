import { normalizeClientError } from "./s2-client.js";
function asString(value, fieldName) {
    if (typeof value !== "string" || value.trim().length === 0) {
        throw new Error(`Invalid or missing '${fieldName}'`);
    }
    return value.trim();
}
function asOptionalNumber(value, fieldName) {
    if (value === undefined || value === null) {
        return undefined;
    }
    if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(`Invalid '${fieldName}': expected number`);
    }
    return value;
}
function asOptionalString(value, fieldName) {
    if (value === undefined || value === null) {
        return undefined;
    }
    if (typeof value !== "string" || value.trim().length === 0) {
        throw new Error(`Invalid '${fieldName}': expected non-empty string`);
    }
    return value.trim();
}
function asOptionalStringArray(value, fieldName) {
    if (value === undefined || value === null) {
        return undefined;
    }
    if (Array.isArray(value)) {
        const parsed = value
            .filter((item) => typeof item === "string")
            .map((item) => item.trim())
            .filter(Boolean);
        return parsed.length > 0 ? parsed : undefined;
    }
    if (typeof value === "string") {
        const parsed = value
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean);
        return parsed.length > 0 ? parsed : undefined;
    }
    throw new Error(`Invalid '${fieldName}': expected string[] or comma-delimited string`);
}
function validateBatchIds(value) {
    if (!Array.isArray(value)) {
        throw new Error("Invalid 'ids': expected string[]");
    }
    const ids = value
        .filter((item) => typeof item === "string")
        .map((id) => id.trim())
        .filter(Boolean);
    if (ids.length === 0) {
        throw new Error("'ids' must contain at least one paper ID");
    }
    if (ids.length > 500) {
        throw new Error("'ids' exceeds maximum of 500");
    }
    return ids;
}
function parsePaperId(input) {
    if (typeof input.paperId === "string" && input.paperId.trim().length > 0) {
        return input.paperId.trim();
    }
    if (typeof input.id === "string" && input.id.trim().length > 0) {
        return input.id.trim();
    }
    throw new Error("Missing required 'paperId'");
}
export function getToolDefinitions() {
    return [
        {
            name: "search_papers",
            description: "Search Semantic Scholar papers by keyword query with optional filters.",
            inputSchema: {
                type: "object",
                properties: {
                    query: { type: "string", description: "Search query text" },
                    limit: { type: "number", minimum: 1, maximum: 100, default: 20 },
                    offset: { type: "number", minimum: 0, default: 0 },
                    year: {
                        type: "string",
                        description: "Year filter string supported by Semantic Scholar"
                    },
                    fieldsOfStudy: {
                        anyOf: [
                            { type: "array", items: { type: "string" } },
                            { type: "string" }
                        ],
                        description: "Field of study list"
                    },
                    minCitationCount: { type: "number", minimum: 0 },
                    venue: { type: "string" },
                    author: { type: "string" }
                },
                required: ["query"],
                additionalProperties: false
            }
        },
        {
            name: "get_paper",
            description: "Fetch detailed metadata for a paper by Semantic Scholar paper ID.",
            inputSchema: {
                type: "object",
                properties: {
                    paperId: { type: "string" },
                    id: { type: "string", description: "Alias for paperId" }
                },
                additionalProperties: false
            }
        },
        {
            name: "get_paper_batch",
            description: "Fetch minimal metadata for up to 500 papers in one request.",
            inputSchema: {
                type: "object",
                properties: {
                    ids: {
                        type: "array",
                        items: { type: "string" },
                        minItems: 1,
                        maxItems: 500
                    }
                },
                required: ["ids"],
                additionalProperties: false
            }
        },
        {
            name: "get_citations",
            description: "List papers citing a given paper.",
            inputSchema: {
                type: "object",
                properties: {
                    paperId: { type: "string" },
                    id: { type: "string", description: "Alias for paperId" },
                    limit: { type: "number", minimum: 1, maximum: 1000, default: 25 },
                    offset: { type: "number", minimum: 0, default: 0 }
                },
                additionalProperties: false
            }
        },
        {
            name: "get_references",
            description: "List papers referenced by a given paper.",
            inputSchema: {
                type: "object",
                properties: {
                    paperId: { type: "string" },
                    id: { type: "string", description: "Alias for paperId" },
                    limit: { type: "number", minimum: 1, maximum: 1000, default: 25 },
                    offset: { type: "number", minimum: 0, default: 0 }
                },
                additionalProperties: false
            }
        }
    ];
}
export async function executeTool(client, name, rawInput) {
    const input = rawInput && typeof rawInput === "object" ? rawInput : {};
    try {
        if (name === "search_papers") {
            const query = asString(input.query, "query");
            const result = await client.searchPapers({
                query,
                limit: asOptionalNumber(input.limit, "limit"),
                offset: asOptionalNumber(input.offset, "offset"),
                year: asOptionalString(input.year, "year"),
                fieldsOfStudy: asOptionalStringArray(input.fieldsOfStudy, "fieldsOfStudy"),
                minCitationCount: asOptionalNumber(input.minCitationCount, "minCitationCount"),
                venue: asOptionalString(input.venue, "venue"),
                author: asOptionalString(input.author, "author")
            });
            return result;
        }
        if (name === "get_paper") {
            const paperId = parsePaperId(input);
            const result = await client.getPaper(paperId);
            return result;
        }
        if (name === "get_paper_batch") {
            const ids = validateBatchIds(input.ids);
            const result = await client.getPaperBatch(ids);
            return result;
        }
        if (name === "get_citations") {
            const paperId = parsePaperId(input);
            const result = await client.getCitations({
                paperId,
                limit: asOptionalNumber(input.limit, "limit"),
                offset: asOptionalNumber(input.offset, "offset")
            });
            return result;
        }
        if (name === "get_references") {
            const paperId = parsePaperId(input);
            const result = await client.getReferences({
                paperId,
                limit: asOptionalNumber(input.limit, "limit"),
                offset: asOptionalNumber(input.offset, "offset")
            });
            return result;
        }
        throw new Error(`Unknown tool '${name}'`);
    }
    catch (error) {
        return normalizeClientError(error);
    }
}
