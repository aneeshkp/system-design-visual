# System design, animated

A study guide to system design, Kubernetes and AI inference, read chapter by chapter. Every chapter has an animated diagram you can play or step through, the key points, formulas to remember (with a calculator where there's math), an interview angle and a short quiz. Each chapter folder also has longer notes and runnable examples.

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

The site is plain HTML, CSS and JavaScript (`index.html`, `style.css`, `engine.js`, `topics.js`), so it is ready for GitHub Pages from the repo root. Pages is not turned on: this repo is private, and on most plans a Pages site from a private repo is public.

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

### Part 2: Identity and access

| # | Chapter | Folder |
|---|---|---|
| 7 | Sessions and cookies | [chapters/07-sessions](chapters/07-sessions/) |
| 8 | JWT | [chapters/08-jwt](chapters/08-jwt/) |
| 9 | OAuth 2.0 and OpenID Connect | [chapters/09-oauth-oidc](chapters/09-oauth-oidc/) |
| 10 | Authentication vs authorization | [chapters/10-authorization](chapters/10-authorization/) |
| 11 | TLS and mutual TLS | [chapters/11-mtls](chapters/11-mtls/) |

### Part 3: Data

| # | Chapter | Folder |
|---|---|---|
| 12 | Caching | [chapters/12-caching](chapters/12-caching/) |
| 13 | Database indexes | [chapters/13-indexes](chapters/13-indexes/) |
| 14 | Replication | [chapters/14-replication](chapters/14-replication/) |
| 15 | Sharding and partitioning | [chapters/15-sharding](chapters/15-sharding/) |
| 16 | Consistency and CAP | [chapters/16-cap](chapters/16-cap/) |
| 17 | Message queues and streams | [chapters/17-queues](chapters/17-queues/) |

### Part 4: Scaling and reliability

| # | Chapter | Folder |
|---|---|---|
| 18 | Vertical and horizontal scaling | [chapters/18-scaling](chapters/18-scaling/) |
| 19 | Load scaling math | [chapters/19-capacity-math](chapters/19-capacity-math/) |
| 20 | Autoscaling with HPA | [chapters/20-hpa](chapters/20-hpa/) |
| 21 | Timeouts, retries and circuit breakers | [chapters/21-resilience](chapters/21-resilience/) |
| 22 | Observability | [chapters/22-observability](chapters/22-observability/) |

### Part 5: Kubernetes

| # | Chapter | Folder |
|---|---|---|
| 23 | Pods, Deployments and Services | [chapters/23-k8s-workloads](chapters/23-k8s-workloads/) |
| 24 | ConfigMaps and Secrets | [chapters/24-configmaps-secrets](chapters/24-configmaps-secrets/) |
| 25 | ServiceAccounts and RBAC | [chapters/25-serviceaccounts](chapters/25-serviceaccounts/) |
| 26 | StatefulSets | [chapters/26-statefulset](chapters/26-statefulset/) |
| 27 | LeaderWorkerSet | [chapters/27-leaderworkerset](chapters/27-leaderworkerset/) |
| 28 | Helm charts | [chapters/28-helm](chapters/28-helm/) |

### Part 6: Service mesh and certificates

| # | Chapter | Folder |
|---|---|---|
| 29 | Istio service mesh | [chapters/29-istio](chapters/29-istio/) |
| 30 | cert-manager | [chapters/30-cert-manager](chapters/30-cert-manager/) |

### Part 7: AI inference systems

| # | Chapter | Folder |
|---|---|---|
| 31 | LLM model sizing math | [chapters/31-model-sizing](chapters/31-model-sizing/) |
| 32 | Prefill and decode | [chapters/32-prefill-decode](chapters/32-prefill-decode/) |
| 33 | Serving LLMs at scale | [chapters/33-llm-serving](chapters/33-llm-serving/) |
| 34 | Retrieval-augmented generation (RAG) | [chapters/34-rag](chapters/34-rag/) |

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

## Add a chapter

1. Add an entry to `window.TOPICS` in `topics.js`. The comment at the top of that file explains the scene format: nodes, links and steps, where each step has a caption and a list of actions (`go`, `ret`, `pulse`, `on`, `off`, `sub`, `ok`, `bad`, `hl` and more). Formulas and a calculator are optional.
2. Run `python3 tools/make_chapter_pages.py` to write `chapters/NN-<id>/index.html`. It numbers chapters in `topics.js` order and lists any folder that no longer matches, so rename folders when you insert a chapter in the middle.
3. Put notes and examples in the chapter's folder.

## Secrets

Nothing in this repo is a real secret. Example Secrets use values like `CHANGE_ME`, AWS account IDs are the documentation placeholder `111122223333`, and scripts that need keys or certificates generate throwaway ones at run time into ignored folders.
