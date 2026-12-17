# RAG security review checklist

## Access
- [ ] Every chunk stores tenant, owner, groups, source and version.
- [ ] Tenant and groups come from the verified identity, never from the question or model output.
- [ ] The filter runs inside the vector search, through one shared function (or a per-tenant index).
- [ ] Automated tests try to retrieve another tenant's chunks and a restricted chunk inside the tenant.
- [ ] Answer and chunk caches are keyed by tenant and permissions.

## Ingest
- [ ] PII and secrets are detected and redacted or dropped before embedding.
- [ ] Permission changes in the source system reach the index within a known time.
- [ ] Edits from untrusted authors are reviewed or quarantined before they go live.
- [ ] Retrieved text is wrapped and labelled as data in the prompt.

## Storage and deletion
- [ ] The vector store has access control and encryption at rest, like the source documents.
- [ ] Deleting a source deletes its vectors, stored text and cached answers.
- [ ] Backups and exports of the index follow the same retention rules.

## Audit
- [ ] Answers cite chunk IDs and sources.
- [ ] Each retrieval logs user, tenant, query and chunk IDs; the log is protected and expires.
- [ ] You can answer "who retrieved document X in the last 30 days?"
