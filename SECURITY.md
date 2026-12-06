# Security policy

## Reporting a vulnerability

Please do not open a public issue for a suspected vulnerability. Use GitHub's
private reporting instead (**Security → Report a vulnerability** on the
repository), including steps to reproduce and, where relevant, the affected
page, collection, or rule. Reports are acknowledged and triaged before any
details become public.

## Scope

The deployed app (https://ar-vet.web.app), the Firestore and Storage rules in
the repository, and the operational scripts under `scripts/`.

The architecture — trust boundaries, authorization model, data pipeline, and
supply-chain policy — is documented in
[`docs/SECURITY_MODEL.md`](docs/SECURITY_MODEL.md).
