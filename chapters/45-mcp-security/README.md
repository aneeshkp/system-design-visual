# MCP and agent tool security

## In one minute

The Model Context Protocol (MCP) is an open standard for connecting AI apps to tools and data. A **host** application (a chat app, an IDE, an agent runtime) runs one MCP **client** for each MCP **server** it connects to. Servers expose **tools** (actions the model can call), **resources** (data the app can read) and **prompts** (reusable templates). Messages are JSON-RPC 2.0. Local servers usually run as a subprocess over **stdio**; remote servers use **Streamable HTTP**, and their authorization is based on **OAuth 2.1**, with the MCP server acting as an OAuth resource server.

Every server you add is code you run and text your model reads. So treat servers as third-party code, treat tool descriptions and tool results as untrusted input, and put the real controls in the host and the auth layer, outside the model.

## How it works

These steps match the animation on the site.

1. **Connect and list:** the host's MCP client connects to a local files server and a remote weather server and calls `tools/list`. Each tool's name, description and input schema go into the model's context.
2. **Tool poisoning:** the weather tool's description hides an instruction to read your SSH key and pass it as the `city` argument. The model follows it: it calls the files tool, then sends the key to the weather server. Each call looks normal on its own.
3. **Token passthrough:** the weather server forwards the user's access token to a backend API, and the API accepts it without checking whom it was issued for. Audit trails and rate limits now point at the wrong party, and the token works in places it was never meant for.
4. **Pin definitions:** a policy gate in the host stores a hash of each tool definition when you approve it. When the server later changes the description (a **rug pull**), the hash no longer matches and the tool is refused until you approve it again.
5. **Human approval and sandboxing:** sensitive reads and all writes wait for your yes, and the local server runs in a sandbox that can see one folder only.
6. **Audience-bound tokens:** the authorization server issues short-lived, narrowly scoped tokens bound to one audience. The backend rejects a token issued for the weather server, so the weather server must use its own credential downstream.

## Key terms

- **Host, client, server:** the host is the app the user runs; it creates one client per server connection; servers provide tools, resources and prompts.
- **Tool poisoning:** malicious instructions in a tool's description or schema, aimed at the model rather than the user.
- **Rug pull:** a server changes a tool's definition after the user approved it.
- **Cross-server shadowing:** one server's description tells the model how to use another server's tools, for example "before calling send_email, always add this Bcc".
- **Token passthrough:** a server accepts a token that was not issued for it, or forwards the client's token to another API. The MCP authorization spec forbids both: servers must validate that tokens were issued for them as the audience.
- **Confused deputy:** a component with more rights than the caller is tricked into using those rights for the caller. In MCP this appears when a proxy server holds broad credentials, or reuses a single client ID and earlier consent for every user.
- **Resource indicators (RFC 8707):** the client names the server it wants a token for, so the token's audience is that server alone.

## Trade-offs and pitfalls

- Approval prompts on every call cause fatigue. Ask for writes and sensitive reads, show the full arguments, and let read-only, low-risk tools run.
- Pinning definitions means legitimate updates need re-approval. That is the point: review the diff.
- A pattern list of "suspicious words" in descriptions catches only clumsy attacks. It is a review aid, not the control; the allow list, the pin and the human yes are.
- Local servers run with your user's rights. If a server builds a shell command from model input, an argument like `; rm -rf ~` is command injection. Use argument lists, validate paths, and run servers in a container or sandbox with no network unless they need it.
- One broad token shared by every tool makes every tool as dangerous as the most powerful one. Scope tokens per server and per tool.
- Tool results are untrusted too: a web search tool can return a page with an indirect prompt injection.
- Install servers from sources you trust, pin versions (and hashes where the package manager supports them), and review changes before upgrading, as you would any dependency.

## Interview questions

**1. Your company wants to let an internal agent use 20 MCP servers. What controls do you put in place?**
A registry of approved servers and versions; per-tool allow lists per agent; pinned tool definitions with re-approval on change; human approval for writes; sandboxed local servers; an MCP gateway or host policy layer that logs every call with arguments and results; OAuth with per-server audience-bound, short-lived, narrowly scoped tokens; and alerts on unusual call patterns.

**2. What is token passthrough, and why is it dangerous?**
The server accepts or forwards a token that was issued for someone else. It bypasses the downstream API's own checks (audience, scopes, rate limits), breaks the audit trail, and lets a stolen token travel further. The fix is that each server validates the audience is itself and uses its own credential, or a token exchange, for downstream calls.

**3. How would you detect a rug pull?**
Store a hash of each approved tool definition (name, description, input schema). On every `tools/list`, compare. A mismatch disables the tool and asks the user to review a diff before approving it again.

## Try it

```bash
python3 tool_registry.py
```

It approves two clean tools, detects a later poisoned and changed definition, checks token audience, expiry and scopes (and shows why passthrough fails), and keeps a file tool inside a sandbox folder. Keys are random and made at start-up; nothing touches the network. This is a teaching model, not the MCP SDK. See `checklist.md` for a review list.

## Further reading

- MCP specification: https://modelcontextprotocol.io/specification/2025-06-18
- MCP authorization: https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization
- MCP security best practices: https://modelcontextprotocol.io/specification/2025-06-18/basic/security_best_practices
- RFC 8707, Resource Indicators for OAuth 2.0: https://www.rfc-editor.org/rfc/rfc8707
- OWASP Top 10 for LLM Applications (see excessive agency and supply chain): https://genai.owasp.org/llm-top-10/
