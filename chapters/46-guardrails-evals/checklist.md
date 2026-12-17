# Guardrails and evals release checklist

## Before a prompt, model, retriever or tool change ships
- [ ] The golden suite ran on both the current and the candidate version, on the same cases.
- [ ] No safety case (injection, PII, tool misuse, refusal) regressed.
- [ ] Quality, cost per request and latency are within agreed limits.
- [ ] Results were checked on raw output and on guarded output.
- [ ] LLM-judge scores were spot-checked against human labels.
- [ ] Rollout is gradual (shadow or canary), with a tested rollback.

## Guardrails in place
- [ ] Per-user and total rate limits, input size caps and max output tokens.
- [ ] Daily budgets per user and in total, with alerts before the cap.
- [ ] Input classifier for injection and jailbreaks; hits are logged.
- [ ] Output: PII and secret redaction, safe rendering, URL allow list.
- [ ] Every tool call validated against a strict schema; risky actions need a human.

## Red teaming
- [ ] Red team exercise before launch and after major changes.
- [ ] Every finding becomes a regression case in the suite.

## Production
- [ ] Dashboards: spend, flag rates, blocked tool calls, latency, user reports.
- [ ] Alerts with an owner on call.
- [ ] Incident runbook: disable a tool or feature, roll back the prompt or model, rotate keys, notify affected users.
