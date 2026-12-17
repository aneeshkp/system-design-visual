# System design, animated

A study guide to system design, Kubernetes, AI inference and LLM security, read chapter by chapter. Every chapter has an animated diagram you can play or step through, the key points, formulas to remember (with a calculator where there's math), an interview angle and a short quiz. Each chapter folder also has longer notes and runnable examples.

## Run it

No build step and nothing to install. From the repo root:

```bash
python3 -m http.server 8000
```

Then open:

- http://localhost:8000/ for the chapter list
- http://localhost:8000/chapters/01-dns/ for one chapter as its own page (Previous and Next move between chapter pages)
- http://localhost:8000/#cheat-sheet for every formula on one page

Your quiz answers, calculator inputs and "studied" marks are kept in your browser's local storage.

The site is plain HTML, CSS and JavaScript (`index.html`, `style.css`, `engine.js`, `topics.js`), so it is ready for GitHub Pages from the repo root. Pages is not turned on.

## Chapters

### Part 1: Edge and networking

| # | Chapter | Folder |
|---|---|---|
| 1 | DNS | [chapters/01-dns](chapters/01-dns/) |
| 2 | CDN | [chapters/02-cdn](chapters/02-cdn/) |
| 3 | Forward and reverse proxies | [chapters/03-proxy](chapters/03-proxy/) |
| 4 | Load balancing | [chapters/04-load-balancing](chapters/04-load-balancing/) |
| 5 | API gateways and Kubernetes Gateway API | [chapters/05-gateway-api](chapters/05-gateway-api/) |
| 6 | Rate limiting | [chapters/06-rate-limiting](chapters/06-rate-limiting/) |
| 7 | Real-time: WebSockets, SSE and polling | [chapters/07-realtime](chapters/07-realtime/) |

### Part 2: Identity and access

| # | Chapter | Folder |
|---|---|---|
| 8 | Sessions and cookies | [chapters/08-sessions](chapters/08-sessions/) |
| 9 | JWT | [chapters/09-jwt](chapters/09-jwt/) |
| 10 | OAuth 2.0 and OpenID Connect | [chapters/10-oauth-oidc](chapters/10-oauth-oidc/) |
| 11 | Authentication vs authorization | [chapters/11-authorization](chapters/11-authorization/) |
| 12 | TLS and mutual TLS | [chapters/12-mtls](chapters/12-mtls/) |
| 13 | Encryption and key management | [chapters/13-encryption-kms](chapters/13-encryption-kms/) |

### Part 3: Data

| # | Chapter | Folder |
|---|---|---|
| 14 | Caching | [chapters/14-caching](chapters/14-caching/) |
| 15 | Redis in practice | [chapters/15-redis](chapters/15-redis/) |
| 16 | Database indexes | [chapters/16-indexes](chapters/16-indexes/) |
| 17 | PostgreSQL: transactions, MVCC and WAL | [chapters/17-postgres](chapters/17-postgres/) |
| 18 | Replication | [chapters/18-replication](chapters/18-replication/) |
| 19 | Sharding and partitioning | [chapters/19-sharding](chapters/19-sharding/) |
| 20 | Consistency and CAP | [chapters/20-cap](chapters/20-cap/) |
| 21 | Consensus and leader election | [chapters/21-consensus](chapters/21-consensus/) |
| 22 | Message queues and streams | [chapters/22-queues](chapters/22-queues/) |
| 23 | Kafka and event streaming | [chapters/23-kafka](chapters/23-kafka/) |
| 24 | Idempotency, outbox and sagas | [chapters/24-idempotency](chapters/24-idempotency/) |

### Part 4: Scaling and reliability

| # | Chapter | Folder |
|---|---|---|
| 25 | Vertical and horizontal scaling | [chapters/25-scaling](chapters/25-scaling/) |
| 26 | Load scaling math | [chapters/26-capacity-math](chapters/26-capacity-math/) |
| 27 | Autoscaling with HPA | [chapters/27-hpa](chapters/27-hpa/) |
| 28 | Timeouts, retries and circuit breakers | [chapters/28-resilience](chapters/28-resilience/) |
| 29 | Multi-region and disaster recovery | [chapters/29-multi-region](chapters/29-multi-region/) |
| 30 | Observability | [chapters/30-observability](chapters/30-observability/) |

### Part 5: Kubernetes

| # | Chapter | Folder |
|---|---|---|
| 31 | Pods, Deployments and Services | [chapters/31-k8s-workloads](chapters/31-k8s-workloads/) |
| 32 | ConfigMaps and Secrets | [chapters/32-configmaps-secrets](chapters/32-configmaps-secrets/) |
| 33 | ServiceAccounts and RBAC | [chapters/33-serviceaccounts](chapters/33-serviceaccounts/) |
| 34 | StatefulSets | [chapters/34-statefulset](chapters/34-statefulset/) |
| 35 | LeaderWorkerSet | [chapters/35-leaderworkerset](chapters/35-leaderworkerset/) |
| 36 | Helm charts | [chapters/36-helm](chapters/36-helm/) |

### Part 6: Service mesh and certificates

| # | Chapter | Folder |
|---|---|---|
| 37 | Istio service mesh | [chapters/37-istio](chapters/37-istio/) |
| 38 | cert-manager | [chapters/38-cert-manager](chapters/38-cert-manager/) |

### Part 7: AI inference systems

| # | Chapter | Folder |
|---|---|---|
| 39 | LLM model sizing math | [chapters/39-model-sizing](chapters/39-model-sizing/) |
| 40 | Prefill and decode | [chapters/40-prefill-decode](chapters/40-prefill-decode/) |
| 41 | Serving LLMs at scale | [chapters/41-llm-serving](chapters/41-llm-serving/) |
| 42 | Retrieval-augmented generation (RAG) | [chapters/42-rag](chapters/42-rag/) |

### Part 8: Securing LLM apps

| # | Chapter | Folder |
|---|---|---|
| 43 | Prompt injection | [chapters/43-prompt-injection](chapters/43-prompt-injection/) |
| 44 | Securing RAG | [chapters/44-rag-security](chapters/44-rag-security/) |
| 45 | MCP and agent tool security | [chapters/45-mcp-security](chapters/45-mcp-security/) |
| 46 | Guardrails, evals and red teaming | [chapters/46-guardrails-evals](chapters/46-guardrails-evals/) |

### Part 9: Design walkthroughs

| # | Chapter | Folder |
|---|---|---|
| 47 | Design a URL shortener | [chapters/47-url-shortener](chapters/47-url-shortener/) |
| 48 | Design a chat system | [chapters/48-chat-system](chapters/48-chat-system/) |
| 49 | Design a news feed | [chapters/49-news-feed](chapters/49-news-feed/) |

Each chapter folder has a `README.md` (in one minute, how it works step by step, key terms, trade-offs, interview questions, how to try it) and examples: Python scripts that run with the standard library unless the README says otherwise, Kubernetes YAML, a Helm chart, Istio and cert-manager resources, OPA and Cedar policies, and more.

## Formulas worth memorizing

| What | Formula |
|---|---|
| Average RPS | requests per day ÷ 86,400 |
| In flight (Little's law) | RPS × latency |
| Pods | peak RPS ÷ (RPS per pod × 0.7) |
| Survive a zone loss | pods × Z ÷ (Z − 1) |
| LLM weights | parameters × bytes (2 GB per billion at BF16) |
| KV cache per token | 2 × layers × KV heads × head dim × bytes |
| Decode speed ceiling | memory bandwidth ÷ model bytes |
| Prefill compute | 2 × parameters × prompt tokens |
| Vector storage | chunks × dimensions × 4 bytes |
| Quorum | majority = floor(n ÷ 2) + 1; survive f failures with 2f + 1 nodes |
| Data at risk in a failover | write rate × replication lag |
| Postgres pool size | RPS × query time (Little's law) |
| Kafka partitions | target throughput ÷ per-consumer throughput, at least |
| Short-code space | 62^length (62^7 ≈ 3.5 trillion) |
| Feed fan-out writes | posts per day × average followers |

## Add a chapter

1. Add an entry to `window.TOPICS` in `topics.js`. The comment at the top of that file explains the scene format: nodes, links and steps, where each step has a caption and a list of actions (`go`, `ret`, `pulse`, `on`, `off`, `sub`, `ok`, `bad`, `hl` and more). Formulas and a calculator are optional.
2. Run `python3 tools/make_chapter_pages.py` to write `chapters/NN-<id>/index.html`. It numbers chapters in `topics.js` order and lists any folder that no longer matches, so rename folders when you insert a chapter in the middle.
3. Put notes and examples in the chapter's folder.

## Secrets

Nothing in this repo is a real secret. Example Secrets use values like `CHANGE_ME`, AWS account IDs are the documentation placeholder `111122223333`, and scripts that need keys or certificates generate throwaway ones at run time into ignored folders.
