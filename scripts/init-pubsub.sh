#!/bin/sh
set -eu

HOST=${PUBSUB_EMULATOR_HOST:-pubsub:8681}
PROJECT=${GOOGLE_CLOUD_PROJECT_ID:-cloudlink-mqtt-gateway-dev}
API_ENDPOINT="http://${HOST}"

log() {
  printf "%s %s\n" "[pubsub-init]" "$1"
}

configure_environment() {
  export CLOUDSDK_AUTH_DISABLE_CREDENTIALS=true
  export CLOUDSDK_CORE_PROJECT="$PROJECT"
  export CLOUDSDK_API_ENDPOINT_OVERRIDES_PUBSUB="${API_ENDPOINT%/}/"
}

wait_for_emulator() {
  ATTEMPTS=0
  MAX_ATTEMPTS=30
  until gcloud pubsub topics list --project="$PROJECT" --quiet >/dev/null 2>&1; do
    ATTEMPTS=$((ATTEMPTS + 1))
    if [ "$ATTEMPTS" -ge "$MAX_ATTEMPTS" ]; then
      log "Pub/Sub emulator not reachable at ${HOST} after ${MAX_ATTEMPTS} attempts"
      exit 1
    fi
    log "Waiting for Pub/Sub emulator at ${HOST}..."
    sleep 1
  done
}

create_topic() {
  TOPIC=$1
  if gcloud pubsub topics describe "$TOPIC" --project="$PROJECT" --quiet >/dev/null 2>&1; then
    log "Topic ${TOPIC} already exists"
  else
    log "Creating topic ${TOPIC}"
    gcloud pubsub topics create "$TOPIC" --project="$PROJECT" --quiet
  fi
}

create_subscription() {
  SUBSCRIPTION=$1
  TOPIC=$2
  shift 2
  if gcloud pubsub subscriptions describe "$SUBSCRIPTION" --project="$PROJECT" --quiet >/dev/null 2>&1; then
    log "Subscription ${SUBSCRIPTION} already exists"
  else
    log "Creating subscription ${SUBSCRIPTION} for topic ${TOPIC}"
    gcloud pubsub subscriptions create "$SUBSCRIPTION" --topic="$TOPIC" --project="$PROJECT" "$@" --quiet
  fi
}

configure_environment
wait_for_emulator

create_topic mqtt-events
create_topic mqtt-telemetry
create_topic mqtt-command-responses
create_topic command

# Command distributor expects ordering enabled
create_subscription mqtt-command-distributor command --enable-message-ordering

log "Pub/Sub emulator initialization complete"
