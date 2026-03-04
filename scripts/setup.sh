#!/usr/bin/env bash
# setup.sh — Generate .env from environment variables or prompt for them.
# Works in any environment: CI, Codespaces, Cloud Shell, local terminal.
#
# Usage:
#   # If ANTHROPIC_API_KEY is already set (e.g., from GitHub Secrets in CI):
#   ./scripts/setup.sh
#
#   # Or set it inline:
#   ANTHROPIC_API_KEY=sk-ant-... ./scripts/setup.sh
#
#   # Or the script will prompt you interactively.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
ENV_FILE="$PROJECT_DIR/.env"

echo "=== ClearView MLR — Environment Setup ==="

# Check if .env already exists
if [ -f "$ENV_FILE" ]; then
    echo "Found existing .env file."
    read -rp "Overwrite? (y/N): " overwrite
    if [[ ! "$overwrite" =~ ^[Yy]$ ]]; then
        echo "Keeping existing .env. Done."
        exit 0
    fi
fi

# Get API key from environment or prompt
if [ -n "${ANTHROPIC_API_KEY:-}" ]; then
    echo "Using ANTHROPIC_API_KEY from environment."
else
    echo ""
    echo "No ANTHROPIC_API_KEY found in environment."
    echo "Get your key at: https://console.anthropic.com/settings/keys"
    echo ""
    read -rsp "Paste your Anthropic API key: " ANTHROPIC_API_KEY
    echo ""

    if [ -z "$ANTHROPIC_API_KEY" ]; then
        echo "Error: API key cannot be empty."
        exit 1
    fi
fi

# Write .env
cat > "$ENV_FILE" <<EOF
ANTHROPIC_API_KEY=$ANTHROPIC_API_KEY
EOF

echo "Wrote $ENV_FILE"
echo ""
echo "Next steps:"
echo "  pip install -r requirements.txt"
echo "  python app.py"
echo "  Open http://localhost:5000"
