#!/bin/sh
# Runs a command with a minimal environment (Wine aborts with some inherited variables).
exec env -i HOME="$HOME" PATH="$PATH" LANG=C.UTF-8 WINEDEBUG=-all \
  HTTPS_PROXY="$HTTPS_PROXY" HTTP_PROXY="$HTTP_PROXY" https_proxy="$HTTPS_PROXY" NO_PROXY="$NO_PROXY" \
  NODE_EXTRA_CA_CERTS="$NODE_EXTRA_CA_CERTS" SSL_CERT_FILE="$SSL_CERT_FILE" npm_config_cafile="$npm_config_cafile" \
  npm_config_registry="$npm_config_registry" ELECTRON_GET_USE_PROXY=1 "$@"
