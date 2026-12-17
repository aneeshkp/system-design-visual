// Cedar version of the ABAC rules in rbac_abac.py.
// Cedar is deny-by-default and "forbid" always overrides "permit".
// Used by Amazon Verified Permissions; also runs locally with the cedar CLI.
//
// Assumed entity shapes (see the README for a schema and example entities):
//   User     { team: String, region: String, clearance: Long }, member of Role
//   Role     e.g. Role::"viewer", Role::"editor", Role::"admin"
//   Document { owner_team: String, region: String, classification: Long }
//   Actions  Action::"read", Action::"update", Action::"delete"
//   context  { mfa: Bool }

// --- RBAC permits ------------------------------------------------------

permit (
  principal in Role::"viewer",
  action == Action::"read",
  resource is Document
);

permit (
  principal in Role::"editor",
  action in [Action::"read", Action::"update", Action::"delete"],
  resource is Document
);

permit (
  principal in Role::"admin",
  action in [Action::"read", Action::"update", Action::"delete"],
  resource is Document
);

// --- ABAC forbids (always win over permits) -----------------------------

// Deleting needs MFA.
forbid (principal, action == Action::"delete", resource)
when { !context.mfa };

// Clearance must cover the document's classification.
forbid (principal is User, action, resource is Document)
when { resource.classification > principal.clearance };

// Non-admins may only change their own team's documents.
forbid (principal is User, action in [Action::"update", Action::"delete"], resource is Document)
unless { principal in Role::"admin" || principal.team == resource.owner_team };

// Data residency: non-admins only touch documents in their own region.
forbid (principal is User, action, resource is Document)
unless { principal in Role::"admin" || principal.region == resource.region };
