# Prompt injection review checklist

Use this when you review a feature where a model reads anything you didn't write.

## Map the trifecta
- [ ] List every source of untrusted text the model can read (web, email, files, tickets, retrieved chunks, tool results, memory).
- [ ] List every piece of private data in reach (mail, documents, other tenants, secrets in tool configs).
- [ ] List every way out (web requests, email, messages, rendered images and links, file writes, search queries).
- [ ] For each task, at least one of the three legs is missing. Write down which one.

## Tools and actions
- [ ] Each task gets only the tools it needs, with the narrowest scopes.
- [ ] Send, pay, delete, share and permission changes need a human yes that shows the full action.
- [ ] Allow lists for hosts, recipients and tools are enforced in code, outside the model.
- [ ] Tool arguments are validated against a schema before the tool runs.

## Content handling
- [ ] System, user and tool content use separate roles; untrusted text is wrapped and labelled as data.
- [ ] An input classifier flags likely injections, and a hit is logged (not silently dropped).
- [ ] Model output is escaped before rendering; images and links to unknown hosts are not loaded automatically.
- [ ] A Content Security Policy limits where the client can fetch from.

## Operate
- [ ] Prompts, tool calls, blocks and approvals are logged with enough context to replay an incident.
- [ ] Alerts fire on spikes in blocked calls or classifier hits.
- [ ] Known injection cases live in the eval suite and run before every prompt or model change.
- [ ] There is a kill switch to turn off a tool or a feature quickly.
