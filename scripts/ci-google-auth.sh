#!/usr/bin/env bash
# Google credentials for a CI job: written to $RUNNER_TEMP, owner-only, and
# exported as GOOGLE_APPLICATION_CREDENTIALS for firebase-tools and
# firebase-admin (both read it through google-auth-library).
#
# Workload Identity Federation ONLY, with no stored key at all. The job's
# GitHub OIDC token is exchanged for a short-lived token as the deploy service
# account. The Google Cloud provider accepts only tokens from this
# repository's main branch (its attribute condition), so a branch, a fork or a
# leaked log gets nothing that works. It needs the repository variables
# GCP_WIF_PROVIDER and GCP_WIF_SERVICE_ACCOUNT and `permissions: id-token:
# write`, and a test exchange must succeed here before anything relies on it.
#
# There is no key fallback. The FIREBASE_SERVICE_ACCOUNT key secret served as
# one until federation was proved; on 2026-11-19 the secret and its key were
# deleted. Without federation the job fails, so a key added back later cannot
# quietly become the way in again.
#
# Env in: WIF_PROVIDER, WIF_SERVICE_ACCOUNT.
set -euo pipefail
umask 077
CRED="$RUNNER_TEMP/gcp-credentials.json"
say() { echo "$1"; [ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "$1" >> "$GITHUB_STEP_SUMMARY"; return 0; }

if [ -z "${WIF_PROVIDER:-}" ] || [ -z "${WIF_SERVICE_ACCOUNT:-}" ]; then
  echo "::error::No Google credentials: set the repository variables GCP_WIF_PROVIDER and GCP_WIF_SERVICE_ACCOUNT (Workload Identity Federation). There is no key fallback."
  exit 1
fi
if [ -z "${ACTIONS_ID_TOKEN_REQUEST_URL:-}" ]; then
  echo "::error::This job may not request an OIDC token: it needs permissions: id-token: write."
  exit 1
fi

AUD="//iam.googleapis.com/${WIF_PROVIDER}"
OIDC_URL="${ACTIONS_ID_TOKEN_REQUEST_URL}&audience=https://iam.googleapis.com/${WIF_PROVIDER}"

# Prove the exchange end to end before relying on it.
wif_ok=false
OIDC=$(curl -sSf -H "Authorization: bearer ${ACTIONS_ID_TOKEN_REQUEST_TOKEN}" "$OIDC_URL" | jq -r '.value // empty') || OIDC=""
FED=""; SAT=""
if [ -n "$OIDC" ]; then
  FED=$(jq -n --arg aud "$AUD" --arg tok "$OIDC" '{grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
          audience: $aud, scope: "https://www.googleapis.com/auth/cloud-platform",
          requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
          subjectTokenType: "urn:ietf:params:oauth:token-type:jwt", subjectToken: $tok}' \
        | curl -sSf -X POST https://sts.googleapis.com/v1/token -H 'Content-Type: application/json' -d @- \
        | jq -r '.access_token // empty') || FED=""
fi
if [ -n "$FED" ]; then
  SAT=$(curl -sSf -X POST "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${WIF_SERVICE_ACCOUNT}:generateAccessToken" \
          -H "Authorization: Bearer ${FED}" -H 'Content-Type: application/json' \
          -d '{"scope":["https://www.googleapis.com/auth/cloud-platform"]}' \
        | jq -r '.accessToken // empty') || SAT=""
fi
[ -n "$SAT" ] && wif_ok=true
unset OIDC FED SAT

if ! $wif_ok; then
  # Most often: the run is not on main (the provider's condition refuses any
  # other ref), the service account lost roles/iam.workloadIdentityUser for
  # this repository, or the provider was disabled.
  echo "::error::The Workload Identity Federation token exchange failed. Check that the run is on main and that the provider and its service-account binding still exist."
  exit 1
fi

# The same external_account file google-github-actions/auth writes: the
# library fetches a fresh OIDC token itself whenever it needs one.
jq -n --arg aud "$AUD" --arg sa "$WIF_SERVICE_ACCOUNT" --arg url "$OIDC_URL" \
      --arg bearer "Bearer ${ACTIONS_ID_TOKEN_REQUEST_TOKEN}" '{
  type: "external_account",
  audience: $aud,
  subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
  token_url: "https://sts.googleapis.com/v1/token",
  service_account_impersonation_url: ("https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/" + $sa + ":generateAccessToken"),
  credential_source: { url: $url, headers: { Authorization: $bearer },
                       format: { type: "json", subject_token_field_name: "value" } }
}' > "$CRED"
say "Google auth: Workload Identity Federation as ${WIF_SERVICE_ACCOUNT}"
echo "GOOGLE_APPLICATION_CREDENTIALS=$CRED" >> "$GITHUB_ENV"
