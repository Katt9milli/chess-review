#!/bin/bash
# Double-click this file to start Game Review on a Mac.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Download the LTS version from https://nodejs.org, install it, then try again."
  read -r -p "Press Enter to close."
  exit 1
fi
if [ ! -d node_modules/vite ]; then
  echo "Installing, this only happens the first time..."
  if ! npm install; then
    echo
    echo "The install failed. Please copy the messages above and send them for help."
    read -r -p "Press Enter to close."
    exit 1
  fi
fi
echo "Starting Game Review. Your browser will open at http://localhost:5173"
echo "Close this window to stop the app."
npm run dev
