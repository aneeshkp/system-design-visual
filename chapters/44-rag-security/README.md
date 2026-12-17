# Securing RAG

## In one minute

A RAG system copies your documents into an index and then, a few chunks at a time, into prompts. Every permission the documents had in their original system has to come along, because once a chunk is in the prompt the model can repeat it. So the retriever enforces access, using a tenant and group filter taken from the user's verified identity. The prompt never does. Then secure the rest of the lifecycle: what you ingest (PII, poisoned edits), what you store (vectors leak text), what you delete, and what you log.

## How it works

These steps match the animation on the site.

1. **The naive query:** Alice from tenant A asks a question. The retriever searches the whole shared index with no filter.
2. **The leak:** tenant B's payroll chunk is the closest match and lands in the prompt. A line in the system prompt saying "never show other tenants' data" does not help: the text is already in the context, and the model repeats it.
3. **Poisoning:** someone edits a wiki page the pipeline ingests, adding false facts and a hidden instruction. Every later answer that retrieves it can repeat the lie or follow the instruction (an indirect prompt injection, see the prompt injection chapter).
4. **Fix retrieval:** the tenant and groups come from Alice's verified token, never from her question. The vector search applies them as a filter inside the query, so tenant B's chunks are never candidates.
5. **Fix ingest:** redact PII and secrets before embedding, keep owner, source and version on every chunk, sync permission changes and deletes from the source, and hold edits from untrusted authors for review.
6. **Audit:** answers cite their chunks, and every retrieval is logged with user, query and chunk IDs, so you can answer "who saw this document?" after an incident.

## Key terms

- **Metadata filter:** a condition on stored fields (tenant, groups, owner) applied during vector search. Prefer a filter applied inside the search (pre-filtering) to dropping results afterwards (post-filtering), which can leave too few results and is easy to forget on one code path.
- **Tenant isolation:** keeping one customer's data from another's. Options, strongest first: separate index or database per tenant, a namespace or partition per tenant, a shared index with a mandatory tenant filter that server code always adds.
- **ACL sync:** when someone loses access to a document in the source system, their access to its chunks must end too.
- **Data poisoning:** planting content in a source the index ingests so that answers repeat it. In OWASP's 2025 list this falls under data and model poisoning, and RAG-specific issues under vector and embedding weaknesses.
- **Embedding inversion:** research has shown that much of the original text can be reconstructed from its embedding. Treat vectors as being as sensitive as the text.
- **Provenance:** where a chunk came from, who wrote it, and when. It powers citations, review and deletion.

## Trade-offs and pitfalls

- An index per tenant is simplest to reason about but costs more with many small tenants. A shared index is cheaper but one missing filter leaks everything, so put the filter in one shared function and test it.
- Permissions copied at ingest go stale. Either sync on change events or check the source system's ACL again for the final chunks (slower, but always current).
- Don't let the model build the filter. If it writes a query from the user's text, the user can ask for `tenant=B`.
- Caches of answers or retrieved chunks need the same tenant key, or one tenant's cached answer is served to another.
- PII redaction by regex misses things (names, free-text addresses). Use a proper PII detection service for real data, and decide whether you need the PII in answers at all.
- Deleting a source must delete vectors, stored text, cached answers and backups on a schedule. "Right to be forgotten" requests reach the index.
- Logs of queries and retrieved chunks are themselves sensitive. Protect and expire them.

## Interview questions

**1. Design a multi-tenant document Q&A product. How do you stop one customer seeing another's data?**
Authenticate the user and read tenant and groups from the verified token. Every chunk carries tenant and ACL metadata. Retrieval goes through one function that always adds the tenant filter, or uses a per-tenant index for large or sensitive customers. Caches are keyed by tenant. Automated tests try to retrieve another tenant's chunks, and retrieval logs record chunk IDs for audit.

**2. Why not put "only use documents the user may see" in the system prompt?**
Because the model only sees what you put in its context. If the forbidden chunk is in there, an instruction is a request, not a control, and prompt injection or a plain mistake will reveal it. Enforcement belongs in the retrieval query.

**3. An attacker can edit pages in the company wiki you index. What do you do?**
Treat the wiki as untrusted input: record author and version, quarantine or review edits from untrusted authors before they go live, mark retrieved text as data in the prompt, keep tools behind policy checks so an injected instruction can't act, cite sources so users can check, and keep the ability to remove a source's chunks quickly.

## Try it

```bash
python3 secure_retriever.py            # filtered search, prompt with citations, audit record, delete
python3 secure_retriever.py --naive    # the same search without filters leaks another tenant
python3 test_secure_retriever.py       # 8 security tests: cross-tenant, ACL, forged token, PII, poisoning, delete, audit
```

The token here is a toy HMAC-signed claim set with a random key made at start-up; real systems use OIDC or JWT from an identity provider. See `checklist.md` for a review list.

## Further reading

- OWASP Top 10 for LLM Applications (see sensitive information disclosure, data and model poisoning, and vector and embedding weaknesses): https://genai.owasp.org/llm-top-10/
- OWASP project page: https://owasp.org/www-project-top-10-for-large-language-model-applications/
- NIST AI Risk Management Framework: https://www.nist.gov/itl/ai-risk-management-framework
