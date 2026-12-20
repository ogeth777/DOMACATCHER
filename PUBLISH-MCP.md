# Publish DOMA CATCHER to the MCP Registry

This repository already contains a remote-only MCP Registry manifest in `server.json`. No npm package is required: the Registry quickstart explicitly supports publishing metadata for public remote MCP endpoints.

**Server name:** `io.github.ogeth777/doma-catcher`  
**Remote endpoint:** `https://www.crytoedge.xyz/api/mcp`

## One-time publish from Windows

1. Open PowerShell.
2. Clone the repository and enter its folder (skip this if you already have the latest local copy):

```powershell
git clone https://github.com/ogeth777/DOMACATCHER.git
cd DOMACATCHER
```

3. Download the official MCP Registry publisher:

```powershell
$arch = if ([System.Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq "Arm64") { "arm64" } else { "amd64" }
Invoke-WebRequest -Uri "https://github.com/modelcontextprotocol/registry/releases/latest/download/mcp-publisher_windows_$arch.tar.gz" -OutFile "mcp-publisher.tar.gz"
tar xf mcp-publisher.tar.gz mcp-publisher.exe
Remove-Item mcp-publisher.tar.gz
```

4. Validate the existing remote-only manifest:

```powershell
.\mcp-publisher.exe validate
```

5. Start GitHub device authentication:

```powershell
.\mcp-publisher.exe login github
```

The publisher prints a one-time device code. Open [github.com/login/device](https://github.com/login/device), enter the code displayed in PowerShell, and authorize the Registry publisher using the GitHub account that owns the `ogeth777` namespace. Never share the device code with anyone.

6. Publish the manifest:

```powershell
.\mcp-publisher.exe publish
```

7. Verify that the server appears in the Registry:

```powershell
Invoke-RestMethod "https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.ogeth777/doma-catcher"
```

## Important

- This publishes MCP server metadata to the Registry; it does not generate agent visits by itself.
- The Registry is currently in preview and may change.
- The Registry verifies control of the GitHub namespace, not ownership or health of the remote endpoint.
- Before publishing, confirm that `https://www.crytoedge.xyz/api/mcp` accepts MCP `POST` requests and completes the `initialize` and `tools/list` handshake. A normal `GET` returning `405 Method Not Allowed` is not a POST protocol test.
- Do not publish until the live MCP POST handshake has been tested successfully.

Official guide: https://modelcontextprotocol.io/registry/quickstart

## List the hosted server on Glama

DOMA CATCHER is already deployed as a public HTTPS Streamable HTTP MCP endpoint. After publishing `server.json` to the official MCP Registry, Glama syncs published Streamable HTTP servers automatically on its hourly schedule.

For direct manual listing instead:

1. Open [Glama MCP Connectors](https://glama.ai/mcp/connectors).
2. Choose **Add Server** and select **Hosted endpoint**.
3. Enter:
   - **Name:** DOMA CATCHER
   - **Description:** Read-only MCP tools for a free Doma-community browser arcade: game facts, domain catalog, Agent Missions, and browser-play guidance.
   - **Server URL:** `https://www.crytoedge.xyz/api/mcp`
4. Check the endpoint using the [Glama MCP Inspector](https://glama.ai/mcp/inspector) and complete the submission.

The same endpoint is used by the official Registry manifest. Do not list it as a local `stdio` package: it is already hosted remotely.
