# Observability

## In one minute

Observability is being able to tell what your system is doing, and why, from the signals it emits, without shipping new code to find out. **Metrics** are cheap numbers over time that tell you something is wrong. **Traces** follow one request across services and tell you where the time went. **Logs** are detailed events that tell you why, and become far more useful when each line carries the trace id. OpenTelemetry is the vendor-neutral standard for emitting all three, and you alert on symptoms users feel, measured against SLOs, rather than on every busy CPU.

## How it works

These steps match the animation on the site.

1. A request enters the gateway, which starts a trace: a 128-bit trace id and a span for its own work.
2. Each hop passes the context on in the W3C `traceparent` header (`00-<trace id>-<parent span id>-01`) and records its own span with start time, duration and status.
3. All services send metrics, logs and spans to an OpenTelemetry Collector, which batches, samples and forwards them to backends (Prometheus, Tempo/Jaeger/X-Ray, Loki/CloudWatch Logs).
4. The trace waterfall shows Payments took 310 of 360 ms, so that's where to look. Its logs, filtered by trace id, say why.
5. Alerts fire on what users feel: p99 latency over the SLO or error budget burning too fast, not a single busy CPU.

## Key terms

- **RED** (for services): **R**ate (requests/s), **E**rrors (failed requests/s or ratio), **D**uration (latency distribution, p50/p95/p99).
- **USE** (for resources: CPU, memory, disk, network, connection pools): **U**tilization (% busy), **S**aturation (queued work), **E**rrors.
- **Golden signals** (Google SRE): latency, traffic, errors, saturation.
- **Span:** one timed operation with a trace id, span id, parent span id, attributes and status. **Trace:** the tree of spans for one request.
- **Context propagation:** passing trace context across process boundaries (HTTP headers, message attributes).
- **Sampling:** head-based (decide at the start, e.g. keep 10%) or tail-based (decide after the trace completes, e.g. keep all errors and slow traces; done in the Collector).
- **Cardinality:** the number of unique label combinations. User ids or URLs with ids as labels explode Prometheus memory.
- **Exemplars:** a trace id attached to a metric sample, so you can click from a latency spike to an example trace.
- **SLI:** what you measure, e.g. "fraction of checkout requests that succeed in under 500 ms".
- **SLO:** the target for the SLI over a window, e.g. 99.9% over 30 days.
- **Error budget:** `1 − SLO`. At 99.9% that is 0.1% of requests, or about 43 minutes of full downtime in 30 days.
- **Burn rate:** how fast you're using the budget. Burn rate 1 uses exactly the budget over the window; 14.4 for one hour uses 2% of a 30-day budget.

### Error budget math

| SLO | Budget | Allowed downtime per 30 days | per year |
|---|---|---|---|
| 99% | 1% | 7.2 hours | 3.65 days |
| 99.9% | 0.1% | 43.2 minutes | 8.76 hours |
| 99.95% | 0.05% | 21.6 minutes | 4.38 hours |
| 99.99% | 0.01% | 4.32 minutes | 52.6 minutes |

- Minutes in 30 days: 43,200. Budget minutes = 43,200 × (1 − SLO).
- Request-based: at 10M requests per 30 days and 99.9%, you may fail 10,000.
- Burn rate = observed error ratio / budget ratio. 1.44% errors against a 0.1% budget = burn rate 14.4: the whole month's budget is gone in about 2 days (30 / 14.4).
- Availability multiplies across serial dependencies: three services at 99.9% each give at best about 99.7%.

## Trade-offs and pitfalls

- **Averages lie.** Use percentiles from histograms; a mean of 80 ms can hide a p99 of 3 seconds. You can't average percentiles across pods: aggregate histogram buckets, then compute the quantile.
- **Cardinality explosions** are the most common way to break Prometheus. Never use user ids, request ids or raw paths as labels; put them in traces and logs.
- **Alert fatigue:** paging on CPU above 80% trains people to ignore pages. Page on SLO burn, ticket on causes.
- **Trace sampling cost vs. coverage:** 100% tracing is expensive at scale; head sampling can drop the one slow trace you need. Tail sampling in the Collector keeps errors and slow traces.
- **Logs are the most expensive signal** per byte. Use structured JSON, sensible levels, and retention tiers.
- **Missing propagation** breaks traces at async boundaries (queues, thread pools, background jobs). Put trace context in message attributes.
- **Observability of the observability:** a Collector or Prometheus outage should not go unnoticed. Use a dead man's switch alert.

## Interview questions

**1. Checkout is slow. Walk me through debugging it.**
Start with the RED dashboard for checkout: is it rate (a traffic spike), errors, or duration, and since when? Correlate with deploys. Take an exemplar or a slow trace from that window and read the waterfall to find the hop that grew, say payments' call to the card processor. Then filter logs by that trace id to see why (timeouts, retries, a slow query), and check USE metrics on the resource involved, such as connection pool saturation.

**2. What is an error budget, and how does it change engineering decisions?**
It's `1 − SLO`: at 99.9% over 30 days you may fail 0.1% of requests, about 43 minutes of full outage. While budget remains, teams ship faster and take more risk; when it's spent, they slow releases and prioritise reliability work. It turns "how reliable should we be?" into a number product and engineering agree on in advance.

**3. Why alert on burn rate rather than "error rate above 1%"?**
A fixed threshold is either noisy for short spikes or too slow for real incidents, and it doesn't relate to the SLO. Multi-window burn-rate alerts (e.g. 14.4x over both 1h and 5m) page quickly when the budget is draining fast, ignore blips that won't matter, and reset quickly once the problem stops. Slower burns go to a ticket instead of waking someone.

**4. How would you set up observability for a set of services on EKS?**
Instrument services with OpenTelemetry SDKs (or auto-instrumentation via the OpenTelemetry Operator), run the Collector as a DaemonSet or gateway Deployment, and export metrics to Amazon Managed Service for Prometheus or self-hosted Prometheus, traces to X-Ray or Tempo, and logs to CloudWatch Logs or Loki, with Grafana on top. Keep trace ids in logs and exemplars on metrics, define SLOs per user journey, and alert through Alertmanager to the on-call tool. Container Insights covers node and pod USE metrics.

**5. What's the difference between head-based and tail-based sampling?**
Head-based decides at the root span whether to keep a trace and propagates the decision in the `traceparent` flags; it's cheap but blind to whether the trace turns out to be slow or failed. Tail-based buffers all spans of a trace in the Collector and decides once it's complete, so you can keep all errors and slow traces plus a small sample of the rest. It costs memory and requires routing all spans of a trace to the same Collector instance.

**6. A team added `user_id` as a label on their request counter, and Prometheus fell over. Why?**
Each unique label combination is a separate time series held in memory; a million users creates a million series per metric and per other label combination. Keep labels low-cardinality (service, route template, status class) and put high-cardinality data in traces and logs, where it's indexed per event rather than per series.

## Try it

```bash
python3 otel_trace_demo.py
```

Look for: the same trace id in both `traceparent` headers with a different parent span id per hop; the waterfall showing payments' card-processor call taking most of the time; the logs for that trace id; RED metrics per service; and the SLI dropping during the simulated incident, with the error budget burn rate.

With kube-prometheus-stack installed (it provides the PrometheusRule CRD):

```bash
kubectl create namespace monitoring --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f prometheus-rules.yaml
kubectl -n monitoring port-forward svc/kube-prometheus-stack-prometheus 9090   # name depends on your release
# open http://localhost:9090/rules and /alerts
```

The rules assume `http_server_request_duration_seconds` histograms with `service` and `http_response_status_code` labels; adjust to your metric names. If you have `promtool`, `promtool check rules` needs the inner `groups:` part only, not the Kubernetes wrapper.

## Further reading

- OpenTelemetry documentation: https://opentelemetry.io/docs/
- W3C Trace Context: https://www.w3.org/TR/trace-context/
- Google SRE Workbook, Alerting on SLOs: https://sre.google/workbook/alerting-on-slos/
- Prometheus alerting rules: https://prometheus.io/docs/prometheus/latest/configuration/alerting_rules/
