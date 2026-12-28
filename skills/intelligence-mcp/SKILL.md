---
name: intelligence-mcp
description: Connect an MCP client (such as Claude Desktop) to the CrytoEdge Intelligence MCP endpoint (/api/intelligence-mcp) with 6 read-only-by-default tools.
---

# Intelligence MCP Integration Skill

## Client Configuration
```json
{
  "mcpServers": {
    "crytoedge-intelligence": {
      "url": "https://www.crytoedge.xyz/api/intelligence-mcp"
    }
  }
}
```

## Tools (9)
- `intel_get_domain_current`
- `intel_get_domain_history`
- `intel_get_domain_changes`
- `intel_verify_domain`
- `intel_get_evidence`
- `intel_research_domain`
- `intel_get_market_current`
- `intel_get_market_history`
- `intel_get_market_changes`

Existing `/api/mcp` and its 18 original tools remain completely separate and unchanged.
