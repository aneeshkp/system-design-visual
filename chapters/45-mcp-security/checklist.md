# MCP and agent tool security checklist

## Servers
- [ ] Only servers from an approved list, at pinned versions, reviewed before upgrade.
- [ ] Local servers run in a container or sandbox with only the folders and network they need.
- [ ] No server builds shell commands from model input; paths are validated against an allowed root.

## Tools
- [ ] Each agent or task has an allow list of tools, not "everything the server offers".
- [ ] A hash of each approved tool definition is stored; a change disables the tool until re-approved.
- [ ] Descriptions are reviewed for hidden instructions and references to other servers' tools.
- [ ] Writes, sends, payments, deletes and sensitive reads need a human yes showing full arguments.
- [ ] Tool arguments are validated against the input schema; tool results are treated as untrusted text.

## Tokens
- [ ] Remote servers use OAuth 2.1; clients request tokens for a specific resource (audience).
- [ ] Servers reject tokens whose audience is not themselves, and never forward the caller's token.
- [ ] Tokens are short-lived with the narrowest scopes; no long-lived shared admin token.
- [ ] Proxy servers get user consent per client and don't reuse earlier consent across clients.

## Operate
- [ ] Every tool call is logged with server, tool, arguments, result size and the user it ran for.
- [ ] Alerts on new tools, changed definitions, denied calls and unusual call volume.
- [ ] A way to disconnect a server for everyone quickly.
