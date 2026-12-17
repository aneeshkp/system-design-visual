# OPA / Rego version of the ABAC rules in rbac_abac.py.
# Written in Rego v1 syntax (OPA 1.0+; also works on OPA 0.59+ thanks to the import).
#
# Query:  data.docs.authz.allow       (deny by default)
#         data.docs.authz.reasons     (why a request was denied)
#
# Try:
#   opa eval -d policy.rego -i opa-input.json 'data.docs.authz' --format pretty
# with an input like (see opa-input.json):
#   {"user": {"name": "bob", "roles": ["editor"], "team": "payments", "region": "eu", "clearance": 1},
#    "action": "doc:delete",
#    "resource": {"id": 7, "owner_team": "payments", "region": "eu", "classification": 1},
#    "context": {"mfa": true}}
package docs.authz

import rego.v1

default allow := false

role_permissions := {
	"viewer": {"doc:read"},
	"editor": {"doc:read", "doc:update", "doc:delete"},
	"admin": {"doc:read", "doc:update", "doc:delete", "user:manage"},
}

write_actions := {"doc:update", "doc:delete"}

# RBAC: some role of the user grants the action.
role_grants if {
	some role in input.user.roles
	input.action in role_permissions[role]
}

is_admin if "admin" in input.user.roles

# Explicit denies. Any of these blocks the request, whatever else is true.
deny contains "delete needs MFA" if {
	input.action == "doc:delete"
	not input.context.mfa
}

deny contains "classification above clearance" if {
	input.resource.classification > input.user.clearance
}

deny contains "writes only on your own team's docs" if {
	not is_admin
	input.action in write_actions
	input.user.team != input.resource.owner_team
}

deny contains "data residency: region mismatch" if {
	not is_admin
	input.user.region != input.resource.region
}

allow if {
	role_grants
	count(deny) == 0
}

reasons contains "no role grants this action" if not role_grants

reasons contains msg if {
	some msg in deny
}
