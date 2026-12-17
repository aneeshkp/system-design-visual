#!/usr/bin/env python3
"""Authorization models side by side: RBAC, then ABAC, then a ReBAC taste.

Every check is deny-by-default: anything not explicitly allowed is refused.
Each decision is logged, as it would be for an audit trail.

Run: python3 rbac_abac.py
"""
from dataclasses import dataclass, field

# --------------------------------------------------------------------------
# Data
# --------------------------------------------------------------------------


@dataclass
class User:
    name: str
    roles: set
    team: str
    region: str
    clearance: int = 1


@dataclass
class Doc:
    id: int
    owner_team: str
    region: str
    classification: int = 1
    editors: set = field(default_factory=set)  # for the ReBAC example


ALICE = User("alice", {"viewer"}, team="payments", region="eu")
BOB = User("bob", {"editor"}, team="payments", region="eu")
CAROL = User("carol", {"editor"}, team="search", region="us")
DAN = User("dan", {"admin"}, team="platform", region="us", clearance=3)

DOC7 = Doc(7, owner_team="payments", region="eu", classification=1)
DOC9 = Doc(9, owner_team="payments", region="eu", classification=3, editors={"carol"})

# --------------------------------------------------------------------------
# RBAC: permissions attach to roles
# --------------------------------------------------------------------------
ROLE_PERMISSIONS = {
    "viewer": {"doc:read"},
    "editor": {"doc:read", "doc:update", "doc:delete"},
    "admin": {"doc:read", "doc:update", "doc:delete", "user:manage"},
}


def rbac(user, action, doc):
    for role in user.roles:
        if action in ROLE_PERMISSIONS.get(role, set()):
            return True, f"role {role} grants {action}"
    return False, "no role grants it (default deny)"


# --------------------------------------------------------------------------
# ABAC: rules over attributes of user, resource, action and context
# --------------------------------------------------------------------------

def abac(user, action, doc, ctx):
    allowed, why = rbac(user, action, doc)
    if not allowed:
        return False, why
    # Explicit deny rules are checked first and always win.
    if ctx.get("mfa") is not True and action == "doc:delete":
        return False, "deny: delete needs MFA"
    if doc.classification > user.clearance:
        return False, f"deny: classification {doc.classification} > clearance {user.clearance}"
    # Allow conditions
    if "admin" in user.roles:
        return True, "admin, all conditions met"
    if action in ("doc:update", "doc:delete") and user.team != doc.owner_team:
        return False, "deny: writes only on your own team's docs"
    if user.region != doc.region:
        return False, "deny: data residency, user region != doc region"
    return True, f"{why}, and team/region/clearance conditions met"


# --------------------------------------------------------------------------
# ReBAC: access follows relationships (Zanzibar-style tuples)
# --------------------------------------------------------------------------
TUPLES = {("doc:9", "editor", "user:carol"), ("doc:9", "parent", "folder:42"),
          ("folder:42", "viewer", "group:payments#member"),
          ("group:payments", "member", "user:alice"), ("group:payments", "member", "user:bob")}


def has_relation(obj, rel, subject, depth=0):
    if depth > 5:
        return False
    if (obj, rel, subject) in TUPLES:
        return True
    # editors are also viewers
    if rel == "viewer" and has_relation(obj, "editor", subject, depth + 1):
        return True
    # group membership: group:payments#member
    for (o, r, s) in TUPLES:
        if o == obj and r == rel and "#" in s:
            grp, grel = s.split("#")
            if has_relation(grp, grel, subject, depth + 1):
                return True
    # inherit from parent folder
    for (o, r, s) in TUPLES:
        if o == obj and r == "parent" and has_relation(s, rel, subject, depth + 1):
            return True
    return False


def log(model, user, action, target, decision):
    allowed, why = decision
    status = "ALLOW (200/204)" if allowed else "DENY  (403)"
    print(f"  [{model}] {user:6} {action:11} {target:7} -> {status}  {why}")


def main():
    print("Authentication already happened: we know who each user is.")
    print("Authorization decides what they may do. Default: deny.\n")

    print("1) RBAC: roles map to permissions")
    for u, a in [(ALICE, "doc:read"), (ALICE, "doc:delete"), (BOB, "doc:delete"),
                 (CAROL, "doc:delete"), (ALICE, "user:manage")]:
        log("RBAC", u.name, a, "doc 7", rbac(u, a, DOC7))
    print("  Problem: carol (search team, US) may delete a payments doc in the EU.\n")

    print("2) ABAC: same roles, plus attribute conditions")
    for u, a, d, ctx in [
        (BOB, "doc:delete", DOC7, {"mfa": True}),
        (BOB, "doc:delete", DOC7, {"mfa": False}),
        (CAROL, "doc:delete", DOC7, {"mfa": True}),
        (CAROL, "doc:read", DOC7, {"mfa": True}),
        (BOB, "doc:read", DOC9, {"mfa": True}),
        (DAN, "doc:delete", DOC9, {"mfa": True}),
    ]:
        log("ABAC", u.name, a, f"doc {d.id}", abac(u, a, d, ctx))

    print("\n3) ReBAC: relationships, like Google Drive sharing")
    for user, rel in [("alice", "viewer"), ("alice", "editor"), ("carol", "viewer"),
                      ("carol", "editor"), ("dan", "viewer")]:
        ok = has_relation("doc:9", rel, f"user:{user}")
        why = "path found through tuples" if ok else "no relationship path (default deny)"
        log("ReBAC", user, rel, "doc 9", (ok, why))

    print("\nIn production the decision lives in one policy engine (OPA, Cedar,")
    print("Amazon Verified Permissions, OpenFGA) and every entry point enforces it.")
    print("See policy.rego and policy.cedar for the ABAC rules above as real policy.")


if __name__ == "__main__":
    main()
