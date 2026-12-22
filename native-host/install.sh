#!/usr/bin/env bash
set -euo pipefail

HOST_NAME="zen_rp"
EXTENSION_ID="zen-rp@local"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOST_SCRIPT="$SCRIPT_DIR/zen-rp-host.js"
LAUNCHER_SCRIPT="$SCRIPT_DIR/zen-rp-launcher.sh"

# Locate absolute Node.js path (GUI browsers on macOS do not inherit Homebrew PATH)
NODE_BIN=""
for candidate in "$(command -v node 2>/dev/null || true)" \
  "/opt/homebrew/bin/node" \
  "/usr/local/bin/node" \
  "$HOME/.nvm/current/bin/node" \
  "$HOME/.volta/bin/node" \
  "/usr/bin/node"; do
  if [[ -n "$candidate" && -x "$candidate" ]]; then
    NODE_BIN="$candidate"
    break
  fi
done

if [[ -z "$NODE_BIN" ]]; then
  echo "Erreur : Node.js introuvable. Installez Node.js (>= 18) puis relancez ce script." >&2
  exit 1
fi

echo "Node.js détecté : $NODE_BIN ($("$NODE_BIN" -v))"

# Create executable launcher script with hardcoded Node path
cat > "$LAUNCHER_SCRIPT" <<EOF
#!/usr/bin/env bash
exec "$NODE_BIN" "$HOST_SCRIPT" "\$@"
EOF
chmod +x "$LAUNCHER_SCRIPT" "$HOST_SCRIPT"

# Determine target NativeMessagingHosts directories
TARGET_DIRS=()
OS_NAME="$(uname -s)"
if [[ "$OS_NAME" == "Darwin" ]]; then
  # Install in BOTH Mozilla and Zen folders (Zen on macOS often reads Mozilla's path)
  TARGET_DIRS+=(
    "$HOME/Library/Application Support/Mozilla/NativeMessagingHosts"
    "$HOME/Library/Application Support/zen/NativeMessagingHosts"
  )
elif [[ "$OS_NAME" == "Linux" ]]; then
  TARGET_DIRS+=(
    "$HOME/.mozilla/native-messaging-hosts"
    "$HOME/.zen/native-messaging-hosts"
  )
else
  echo "Système non pris en charge par install.sh ($OS_NAME). Sous Windows, utilisez install.ps1." >&2
  exit 1
fi

# Generate and write manifest JSON in each directory
for dir in "${TARGET_DIRS[@]}"; do
  mkdir -p "$dir"
  MANIFEST_FILE="$dir/${HOST_NAME}.json"
  "$NODE_BIN" -e '
    const fs = require("fs");
    const manifest = {
      name: process.argv[1],
      description: "Zen-RP Native Messaging Host for Discord Rich Presence",
      path: process.argv[2],
      type: "stdio",
      allowed_extensions: [process.argv[3]]
    };
    fs.writeFileSync(process.argv[4], JSON.stringify(manifest, null, 2) + "\n");
  ' "$HOST_NAME" "$LAUNCHER_SCRIPT" "$EXTENSION_ID" "$MANIFEST_FILE"
  echo "Manifest installé : $MANIFEST_FILE"
done

echo ""
echo "Installation de l'hôte natif Zen-RP terminée !"
echo "Prochaine étape :"
echo "  1. Ouvrez about:debugging#/runtime/this-firefox dans Zen / Firefox"
echo "  2. Cliquez sur « Charger un module complémentaire temporaire… »"
echo "  3. Sélectionnez : $SCRIPT_DIR/../extension/manifest.json"
