# research-agent

Claude Code plugin for deep academic literature research over Semantic Scholar.

## What this plugin includes

- Claude plugin manifest at `.claude-plugin/plugin.json`
- MCP configuration at `.mcp.json`
- Slash command `/literature-research` in `commands/literature-research.md`
- `literature-research` skill with references and output templates
- Semantic Scholar MCP server in `servers/semantic-scholar`

## Semantic Scholar server

The MCP server is precompiled to `servers/semantic-scholar/dist` so install-time build is not required.

### Local build (for development)

```bash
cd servers/semantic-scholar
npm install
npm run build
```

### Local run

```bash
node servers/semantic-scholar/dist/index.js
```

## Environment variables

- `SEMANTIC_SCHOLAR_API_KEY` (optional): If set, requests use a higher in-flight concurrency limit.

## Notes

- Retrieval source is Semantic Scholar Graph API only.
- The v0.1 classifier input is abstract + Semantic Scholar TLDR only.
