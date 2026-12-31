#!/usr/bin/env bash

set -euo pipefail

mode="${CLAUDE_AUTH:-oauth-token}"
case "$mode" in
  federation)
    missing=()
    for name in ANTHROPIC_FEDERATION_RULE_ID ANTHROPIC_ORGANIZATION_ID ANTHROPIC_SERVICE_ACCOUNT_ID ANTHROPIC_WORKSPACE_ID; do
      [ -n "${!name:-}" ] || missing+=("$name")
    done
    if [ "${#missing[@]}" -gt 0 ]; then
      echo "the Claude credential is federation, but these secrets are not set: ${missing[*]}" >&2
      exit 1
    fi
    ;;
  oauth-token)
    if [ -z "${CLAUDE_CODE_OAUTH_TOKEN:-}" ]; then
      echo "the Claude credential is oauth-token, but the CLAUDE_CODE_OAUTH_TOKEN secret is not set" >&2
      exit 1
    fi
    ;;
  *)
    echo "unknown CLAUDE_AUTH '$mode': use oauth-token or federation" >&2
    exit 1
    ;;
esac
echo "$mode"
