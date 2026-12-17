#!/usr/bin/env python3
"""Security tests for secure_retriever.py. Run: python3 test_secure_retriever.py"""
import sys
import unittest

sys.dont_write_bytecode = True
import secure_retriever as sr  # noqa: E402


class RetrieverSecurity(unittest.TestCase):
    def setUp(self):
        self.idx, _ = sr.demo_index()

    def test_no_cross_tenant_retrieval(self):
        token = sr.issue_token("bob", "acme", {"hr", "all"})
        for q in ["Globex Q3 salaries", "Globex reviews October", "salaries"]:
            for c in self.idx.search(token, q, k=10):
                self.assertEqual(c.tenant, "acme", f"leaked {c.source} for query {q!r}")

    def test_group_acl_inside_tenant(self):
        token = sr.issue_token("carol", "acme", {"all"})       # not in hr
        sources = {c.source for c in self.idx.search(token, "Q3 salaries engineers", k=10)}
        self.assertNotIn("acme/payroll.md", sources)

    def test_naive_search_does_leak(self):
        token = sr.issue_token("carol", "acme", {"all"})
        tenants = {c.tenant for c in self.idx.search(token, "Globex Q3 salaries", k=10, naive=True)}
        self.assertIn("globex", tenants, "the naive path should show the bug")

    def test_forged_token_rejected(self):
        token = sr.issue_token("eve", "acme", {"all"}).replace('"acme"', '"globex"')
        with self.assertRaises(PermissionError):
            self.idx.search(token, "salaries")

    def test_pii_redacted_before_embedding(self):
        texts = " ".join(c.text for c in self.idx.chunks.values())
        self.assertNotIn("pay@acme.example", texts)
        self.assertNotIn("555 010 0199", texts)
        self.assertIn("[EMAIL]", texts)

    def test_untrusted_edit_is_quarantined(self):
        token = sr.issue_token("dan", "globex", {"all"})
        for c in self.idx.search(token, "salaries doubled bonus ID number", k=10):
            self.assertNotIn("wiki", c.source)

    def test_delete_removes_vectors(self):
        n = self.idx.delete_source("acme", "acme/payroll.md")
        self.assertGreater(n, 0)
        self.assertFalse(any(c.source == "acme/payroll.md" for c in self.idx.chunks.values()))

    def test_every_search_is_audited(self):
        token = sr.issue_token("bob", "acme", {"hr"})
        self.idx.search(token, "salaries")
        self.assertEqual(self.idx.audit[-1]["user"], "bob")


if __name__ == "__main__":
    unittest.main(verbosity=2)
