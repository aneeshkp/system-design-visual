#!/usr/bin/env python3
"""RPO and RTO calculator for the four disaster recovery patterns.

Given your write rate and a few timings, it estimates how much data each
pattern can lose and how long recovery takes, then marks the ones that meet
your targets. Every timing is an input you should replace with your own
measurements from a failover test; the defaults are examples.

Run: python3 dr_calc.py
     python3 dr_calc.py --writes 2000 --lag 0.5 --rpo 60 --rto 15
"""
import argparse


def patterns(a):
    """Each pattern: (name, RPO seconds, RTO minutes, relative cost, note)."""
    detect_decide = a.detect + a.decide
    dns = a.ttl / 60
    return [
        ("Backup and restore",
         a.backup_every * 3600,
         detect_decide + a.restore + a.deploy + a.scale + dns,
         "lowest", "only backups are copied; everything is rebuilt"),
        ("Pilot light",
         a.lag,
         detect_decide + a.promote + a.deploy + a.scale + dns,
         "low", "database replicated, app servers off or at zero"),
        ("Warm standby",
         a.lag,
         detect_decide + a.promote + a.scale + dns,
         "medium", "small full copy running, scale up on failover"),
        ("Active-active",
         a.lag,
         a.detect + dns,
         "highest", "every region serves users; shift traffic away"),
    ]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--writes", type=float, default=500, help="writes per second at peak")
    ap.add_argument("--lag", type=float, default=2.0, help="cross-region replication lag in seconds")
    ap.add_argument("--backup-every", type=float, default=24, help="hours between backups copied off-region")
    ap.add_argument("--detect", type=float, default=2, help="minutes to detect the outage")
    ap.add_argument("--decide", type=float, default=5, help="minutes for a person to decide to fail over")
    ap.add_argument("--restore", type=float, default=120, help="minutes to restore the database from backup")
    ap.add_argument("--promote", type=float, default=2, help="minutes to promote a replica")
    ap.add_argument("--deploy", type=float, default=20, help="minutes to deploy the app from scratch")
    ap.add_argument("--scale", type=float, default=5, help="minutes to scale the app to full size")
    ap.add_argument("--ttl", type=float, default=60, help="DNS TTL in seconds")
    ap.add_argument("--rpo", type=float, default=60, help="target RPO in seconds")
    ap.add_argument("--rto", type=float, default=30, help="target RTO in minutes")
    a = ap.parse_args()

    print(f"Peak writes {a.writes:,.0f}/s, replication lag {a.lag} s, targets: RPO <= {a.rpo:g} s, RTO <= {a.rto:g} min\n")
    print(f"  {'pattern':20s} {'RPO':>10s} {'writes at risk':>15s} {'RTO':>9s} {'cost':>8s}  meets?")
    for name, rpo_s, rto_m, cost, note in patterns(a):
        lost = a.writes * rpo_s
        meets = "yes" if rpo_s <= a.rpo and rto_m <= a.rto else "no"
        rpo_txt = f"{rpo_s / 3600:.0f} h" if rpo_s >= 3600 else f"{rpo_s:g} s"
        print(f"  {name:20s} {rpo_txt:>10s} {lost:15,.0f} {rto_m:6.0f} min {cost:>8s}  {meets:4s} ({note})")

    print("\nHow the numbers are built:")
    print("  writes at risk = peak write rate x RPO (an upper bound); for replication, RPO is about the replication lag")
    print("  RTO = detect + decide + (restore or promote) + (deploy) + scale up + DNS TTL")
    print("  cost only ranks the patterns; your bill depends on what you keep running in the second region")
    print("\nThe biggest lever is usually 'decide': a pre-approved runbook or automatic failover")
    print("cuts it, but automation can also fail over on a false alarm. Test it on game days.")


if __name__ == "__main__":
    main()
