#!/usr/bin/env python3
"""Back-of-envelope capacity math for a system design interview.

Run:  python3 capacity_math.py

Change the ASSUMPTIONS block to model your own system. Everything is stdlib.
"""
import math

SECONDS_PER_DAY = 86_400

# ---- Assumptions (state these out loud in an interview) ----
ASSUMPTIONS = {
    "daily_active_users": 10_000_000,
    "requests_per_user_per_day": 20,       # page views + API calls
    "read_write_ratio": 10,                 # 10 reads for every write
    "peak_factor": 3.0,                     # peak hour vs. daily average
    "qps_per_server": 400,                  # measured with a load test, not guessed
    "target_utilization": 0.6,              # leave headroom for spikes and failover
    "spare_servers_n_plus": 1,              # survive losing one server (or one AZ share)
    "avg_write_size_bytes": 1_500,          # one stored record (row + indexes, roughly)
    "replication_factor": 3,                # copies of each byte (e.g. 3 replicas)
    "retention_years": 3,
    "avg_response_size_bytes": 20_000,      # for egress bandwidth
}


def human_bytes(n: float) -> str:
    for unit in ["B", "KB", "MB", "GB", "TB", "PB"]:
        if n < 1000:
            return f"{n:,.1f} {unit}"
        n /= 1000
    return f"{n:,.1f} EB"


def main() -> None:
    a = ASSUMPTIONS
    print("=== Assumptions ===")
    for k, v in a.items():
        print(f"  {k:28} {v:,}" if isinstance(v, int) else f"  {k:28} {v}")

    # 1. Requests per day -> average QPS -> peak QPS
    req_per_day = a["daily_active_users"] * a["requests_per_user_per_day"]
    avg_qps = req_per_day / SECONDS_PER_DAY
    peak_qps = avg_qps * a["peak_factor"]
    writes_per_day = req_per_day / (a["read_write_ratio"] + 1)
    reads_per_day = req_per_day - writes_per_day
    avg_write_qps = writes_per_day / SECONDS_PER_DAY
    avg_read_qps = reads_per_day / SECONDS_PER_DAY

    print("\n=== Traffic ===")
    print(f"  requests/day          {req_per_day:,.0f}")
    print(f"  average QPS           {avg_qps:,.0f}   (requests/day / 86,400)")
    print(f"  peak QPS              {peak_qps:,.0f}   (x{a['peak_factor']} peak factor)")
    print(f"  avg read QPS          {avg_read_qps:,.0f}")
    print(f"  avg write QPS         {avg_write_qps:,.0f}")
    print("  rule of thumb: 1M req/day ~ 12 QPS; 100M req/day ~ 1,157 QPS")

    # 2. Servers needed for the stateless app tier
    usable_qps_per_server = a["qps_per_server"] * a["target_utilization"]
    servers_for_peak = math.ceil(peak_qps / usable_qps_per_server)
    servers_total = servers_for_peak + a["spare_servers_n_plus"]
    print("\n=== App tier (stateless, scale out) ===")
    print(f"  usable QPS per server {usable_qps_per_server:,.0f}   "
          f"({a['qps_per_server']} x {a['target_utilization']:.0%} target)")
    print(f"  servers for peak      ceil({peak_qps:,.0f} / {usable_qps_per_server:,.0f}) = {servers_for_peak}")
    print(f"  with N+{a['spare_servers_n_plus']} spare      {servers_total}")
    per_az = math.ceil(servers_total / 3)
    print(f"  spread over 3 AZs     {per_az} per AZ (losing one AZ leaves "
          f"{per_az * 2} servers = {per_az * 2 * a['qps_per_server']:,} raw QPS)")

    # 3. Storage growth
    bytes_per_day = writes_per_day * a["avg_write_size_bytes"]
    bytes_per_year = bytes_per_day * 365
    total_raw = bytes_per_year * a["retention_years"]
    total_replicated = total_raw * a["replication_factor"]
    print("\n=== Storage ===")
    print(f"  new data/day          {human_bytes(bytes_per_day)}")
    print(f"  new data/year         {human_bytes(bytes_per_year)}")
    print(f"  {a['retention_years']}-year raw           {human_bytes(total_raw)}")
    print(f"  x{a['replication_factor']} replication       {human_bytes(total_replicated)}")

    # 4. Bandwidth
    peak_egress = peak_qps * a["avg_response_size_bytes"]
    print("\n=== Bandwidth ===")
    print(f"  peak egress           {human_bytes(peak_egress)}/s "
          f"(~{peak_egress * 8 / 1e9:,.2f} Gbit/s) -> a CDN takes most static bytes")

    # 5. Where is the bottleneck?
    print("\n=== Bottleneck check ===")
    db_write_limit = 5_000  # a single primary, order of magnitude only
    print(f"  peak write QPS        {avg_write_qps * a['peak_factor']:,.0f} vs ~{db_write_limit:,} "
          "on one primary -> " +
          ("fits; add read replicas + cache for reads" if avg_write_qps * a["peak_factor"] < db_write_limit
           else "too many writes; shard or use a write-scalable store"))
    print("  reads: put a cache in front (80-95% hit rate cuts DB reads 5-20x)")


if __name__ == "__main__":
    main()
