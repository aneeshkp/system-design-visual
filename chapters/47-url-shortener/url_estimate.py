#!/usr/bin/env python3
"""Back-of-envelope numbers for a URL shortener. Standard library only.

    python3 url_estimate.py
    python3 url_estimate.py --creates 100 --ratio 100 --bytes 500 --years 5 --length 7
"""
import argparse


def estimate(creates_millions, ratio, bytes_per_record, years, length, peak):
    creates = creates_millions * 1e6
    write_qps = creates / 86_400
    read_qps = write_qps * ratio
    records = creates * 365 * years
    storage_tb = records * bytes_per_record / 1e12
    codes = 62 ** length
    return {
        "write_qps": write_qps,
        "read_qps": read_qps,
        "peak_read_qps": read_qps * peak,
        "records": records,
        "storage_tb": storage_tb,
        "codes": codes,
        "used_pct": records / codes * 100,
        "years_until_full": codes / (creates * 365),
    }


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--creates", type=float, default=100, help="new links a day, in millions")
    p.add_argument("--ratio", type=float, default=100, help="redirects per create (read:write)")
    p.add_argument("--bytes", type=float, default=500, help="bytes per stored link, with indexes")
    p.add_argument("--years", type=float, default=5)
    p.add_argument("--length", type=int, default=7, help="short code length in base62 characters")
    p.add_argument("--peak", type=float, default=3, help="peak ÷ average")
    a = p.parse_args()
    r = estimate(a.creates, a.ratio, a.bytes, a.years, a.length, a.peak)
    print(f"Write QPS (average)    {r['write_qps']:,.0f}   = {a.creates:g}M ÷ 86,400")
    print(f"Read QPS (average)     {r['read_qps']:,.0f}   = writes × {a.ratio:g}")
    print(f"Read QPS (peak)        {r['peak_read_qps']:,.0f}   = reads × {a.peak:g}")
    print(f"Links after {a.years:g} years    {r['records'] / 1e9:,.1f} billion")
    print(f"Storage                {r['storage_tb']:,.1f} TB   = links × {a.bytes:g} bytes")
    print(f"Codes of length {a.length}      {r['codes']:,}   (62^{a.length})")
    print(f"Share of codes used    {r['used_pct']:.2f}%")
    print(f"Years until codes run out at this rate: {r['years_until_full']:,.0f}")

    print("\nHow many codes each length gives (base62):")
    for n in range(5, 9):
        print(f"  {n} chars  {62 ** n:>22,}")

    # Self-check of the worked example used in the README.
    ex = estimate(100, 100, 500, 5, 7, 3)
    assert round(ex["write_qps"]) == 1157
    assert round(ex["read_qps"]) == 115_741
    assert ex["records"] == 182.5e9
    assert abs(ex["storage_tb"] - 91.25) < 1e-9
    assert ex["codes"] == 3_521_614_606_208


if __name__ == "__main__":
    main()
