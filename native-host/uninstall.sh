#!/usr/bin/env bash
set -euo pipefail

HOST_NAME="zen_rp"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

TARGETS=(
  "$HOME/Library/Application Support/Mozilla/NativeMessagingHosts/${HOST_NAME}.json"
  "$HOME/Library/Application Support/zen/NativeMessagingHosts/${HOST_NAME}.json"
  "$HOME/.mozilla/native-messaging-hosts/${HOST_NAME}.json"
  "$HOME/.zen/native-messaging-hosts/${HOST_NAME}.json"
)

for file in "${TARGETS[@]}"; do
  if [[ -f "$file" ]]; then
    rm -f "$file"
    echo "Supprimé : $file"
  fi
done

if [[ -f "$SCRIPT_DIR/zen-rp-launcher.sh" ]]; then
  rm -f "$SCRIPT_DIR/zen-rp-launcher.sh"
  echo "Supprimé : $SCRIPT_DIR/zen-rp-launcher.sh"
fi

echo "Désinstallation terminée."
