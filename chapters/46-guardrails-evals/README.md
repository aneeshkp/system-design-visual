# Guardrails, evals and red teaming

## In one minute

**Guardrails** are checks you run around the model: limits and filters on the way in, filters and validation on the way out. **Evals** are repeatable tests that tell you whether a prompt, model or retriever change made things better or worse before users find out. **Red teaming** is people (and tools) trying hard to break the system, and **monitoring** catches what all of that missed in production. None of these makes the model trustworthy. They lower the odds of failure. What the app lets the model do sets the size of the damage.

## The formulas

| What | Formula | Example |
|---|---|---|
| Cost per request | (input tokens × input price + output tokens × output price) ÷ 1M | (8,000 × $3 + 1,000 × $15) ÷ 1M = $0.039 (example prices) |
| Worst case per user per day | requests/min limit × 1,440 × cost per request | 20 × 1,440 × $0.039 ≈ $1,123 |
| Eval margin of error (95%) | 1.96 × √(p × (1 − p) ÷ n) | p = 0.95, n = 300: about ±2.5 points |

The last line is why tiny eval sets mislead: a 1-point drop on 300 cases is within noise. Compare the same cases between the old and new version (paired), and treat any failure on a safety case as blocking regardless of the average.

## How it works

These steps match the animation on the site.

1. **Denial of wallet:** a script sends thousands of long jailbreak prompts. With no limits, each reaches the model and the bill climbs.
2. **Unchecked output:** the fooled model returns a customer's email and phone number, and a tool call with a field nobody expected. Nothing checks it.
3. **Input guardrails:** the gateway enforces per-user rate limits and a token budget (request 21 in a minute gets 429), and an input classifier flags the jailbreak before it reaches the model.
4. **Output guardrails:** PII is redacted, answers are kept on topic, and every tool call is validated against a strict schema (known tool, required fields, no extras, values in range) before it runs.
5. **Evals as a release gate:** before a new prompt or model ships, the eval suite runs. The candidate fails cases the current version passed, so it doesn't ship.
6. **Red team and monitor:** red teaming adds new attacks to the suite, and monitoring tracks spend, flag rates and leaks, with an incident runbook ready.

## Key terms

- **Input guardrails:** rate limits, size and token caps, prompt injection and jailbreak classifiers, topic limits, blocked file types.
- **Output guardrails:** PII and secret filters, toxicity or policy classifiers, safe rendering (escape HTML, no auto-loaded images), URL allow lists, schema validation of tool calls and structured output.
- **Golden dataset:** a versioned set of inputs with expected results or grading rubrics: real user questions, edge cases, and adversarial and safety cases.
- **LLM-as-judge:** a model grades outputs against a rubric. It scales, but known biases include preferring longer answers (verbosity bias), preferring the option shown first (position bias), and favouring text like its own (self-preference). Randomise order, use clear rubrics, and check agreement with human labels on a sample.
- **Regression test:** the whole suite runs on every change to the prompt, model, retriever, tools or guardrails, and compares against the current version.
- **Red teaming:** deliberate attempts to make the system misbehave: jailbreaks, indirect injection, data extraction, tool misuse, cost abuse.
- **Denial of wallet:** abuse whose goal or effect is a huge bill rather than an outage. OWASP files it under unbounded consumption.

## The OWASP Top 10 for LLM Applications (2025) as a checklist

| Category | Ask yourself |
|---|---|
| Prompt injection | Can text the model reads change what it does? What can a fooled model reach? |
| Sensitive information disclosure | Can PII, secrets or another user's data reach the output? |
| Supply chain | Where did the model, adapters, datasets, plugins and MCP servers come from? Are versions pinned? |
| Data and model poisoning | Can someone plant content in training, fine-tuning or RAG sources? |
| Improper output handling | Is output escaped before rendering, and validated before it reaches SQL, shells or tools? |
| Excessive agency | Does the agent hold more tools, permissions or autonomy than the task needs? |
| System prompt leakage | Does the system prompt hold anything (keys, rules) that would hurt if read? It will be read. |
| Vector and embedding weaknesses | Are retrieval permissions and tenant isolation enforced? Are vectors protected? |
| Misinformation | Are answers grounded and cited, and do users know when to check? |
| Unbounded consumption | Are there rate limits, token caps, budgets and alerts per user and in total? |

## Trade-offs and pitfalls

- Every guard adds latency and false positives. Measure both, and run cheap checks first.
- A guard can hide a model regression: the redactor turns a leaked email into `[EMAIL]`, and the eval passes. Evaluate raw model output as well as guarded output (try `--no-guard` below).
- Classifiers are models too, so they can be fooled. Pair them with deterministic limits (allow lists, schemas, budgets).
- An eval set that never changes gets "learned" by prompt tuning. Keep a held-out set and keep adding real failures.
- Logging prompts and outputs helps incident response but stores sensitive data. Redact, restrict access and expire.
- Budgets need a total cap as well as per-user caps: many accounts at their limit add up.

## Interview questions

**1. You're about to swap the model behind a customer support bot. How do you know it's safe?**
Run the golden suite on both versions with the same cases: task quality, safety and injection cases, tool-call validity, cost and latency. Block on any safety regression. Use an LLM judge for open-ended quality, checked against human labels. Then roll out gradually (shadow or canary) and watch flag rates, spend and complaints, with a fast rollback.

**2. What guardrails would you put on an agent that can issue refunds?**
Authenticated users only, per-user rate limits and budgets, an input classifier, schema validation of the refund call (known order belonging to the user, amount within a limit), human approval above the limit, an audit log of every refund, and alerts on unusual refund volume.

**3. How do you prevent denial of wallet?**
Per-user and per-key rate limits, caps on input size and max output tokens, per-user and total daily budgets with alerts before they're hit, authentication before expensive features, caching repeated work, and monitoring spend per user so a runaway key is visible in minutes.

## Try it

```bash
python3 eval_harness.py              # v1 vs candidate v2 with the output guard on: v2 is blocked
python3 eval_harness.py --no-guard   # raw output: see what the guard was hiding
python3 wallet_guard.py              # a script hammering the API is held to a $5 daily budget
```

The models are fake functions, so results are repeatable. The "refusal" check stands in for an LLM judge. See `checklist.md` for a release checklist.

## Further reading

- OWASP Top 10 for LLM Applications: https://genai.owasp.org/llm-top-10/
- OWASP project page: https://owasp.org/www-project-top-10-for-large-language-model-applications/
- NIST AI Risk Management Framework: https://www.nist.gov/itl/ai-risk-management-framework
- MITRE ATLAS: https://atlas.mitre.org/
