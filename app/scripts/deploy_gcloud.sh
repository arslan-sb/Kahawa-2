#!/usr/bin/env bash
# Deploy Kahawa (Field Voice) to Google Cloud Run as a hosted DEMO for judges/teammates.
# The real product runs offline on the cooperative laptop; this is a convenience copy.
#
# Prereqs (once): gcloud CLI installed, `gcloud auth login`, a project with billing enabled.
# Usage:  ./scripts/deploy_gcloud.sh <PROJECT_ID> [REGION]
set -euo pipefail
cd "$(dirname "$0")/.."

PROJECT=${1:?usage: ./scripts/deploy_gcloud.sh <PROJECT_ID> [REGION]}
REGION=${2:-europe-west3}          # Frankfurt
SERVICE=kahawa

command -v gcloud >/dev/null || { echo "gcloud not installed: https://cloud.google.com/sdk/docs/install"; exit 1; }
gcloud auth list --filter=status:ACTIVE --format='value(account)' | grep -q . || { echo "Run: gcloud auth login"; exit 1; }

echo "== project $PROJECT, region $REGION"
gcloud config set project "$PROJECT" >/dev/null
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

# Builds the Dockerfile with Cloud Build (Whisper baked in), then deploys.
# max-instances=1: the demo keeps its SQLite state in one instance (all viewers see the same data).
# min-instances=0: scales to zero when idle (cheap); the demo data resets on each cold start.
gcloud run deploy "$SERVICE" \
  --source . \
  --region "$REGION" \
  --allow-unauthenticated \
  --cpu 2 --memory 2Gi \
  --min-instances 0 --max-instances 1 \
  --concurrency 20 --timeout 120 \
  --set-env-vars HF_HUB_OFFLINE=1,RESET_DB=1,USE_LLM=0

URL=$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)')
echo "== deployed: $URL"
echo "   phone:   $URL/phone.html"
echo "   officer: $URL/officer.html"
echo "   demo:    $URL/demo.html"
echo "== smoke test against the deployed service"
B="$URL" ./scripts/smoke.sh
