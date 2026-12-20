#!/bin/bash
# FirstPR deploy script. The copy that runs is /opt/firstpr/deploy.sh on the EC2 instance;
# this file is the version-controlled original. Copy it over after changing it (deploy/README.md).
#
#   sudo /opt/firstpr/deploy.sh              # deploy the latest image
#   sudo /opt/firstpr/deploy.sh <git sha>    # deploy (or roll back to) one exact build
#
# Runs two containers from the same image: the API (node app.js) and the indexing worker
# (node worker.js, Day 15). Settings come from SSM Parameter Store, logs go to CloudWatch.
set -euo pipefail
REGION=ap-south-1
IMAGE="ghcr.io/tan-isha412/firstpr-api:${1:-latest}"
LOGS=(--log-driver=awslogs --log-opt awslogs-region=$REGION --log-opt awslogs-create-group=true)

# 1. Settings: every /firstpr/prod/NAME parameter becomes NAME=value (readable by root only)
umask 077
aws ssm get-parameters-by-path --region $REGION --path /firstpr/prod/ --with-decryption \
  --query 'Parameters[].[Name,Value]' --output text | sed -E 's#^/firstpr/prod/([^\t]+)\t#\1=#' > /opt/firstpr/prod.env

docker pull "$IMAGE"

# 2. API, reachable only through Nginx on 127.0.0.1:5000
docker rm -f firstpr-api 2>/dev/null || true
docker run "${LOGS[@]}" --log-opt awslogs-group=/firstpr/api -d --name firstpr-api --restart unless-stopped \
  -p 127.0.0.1:5000:5000 --env-file /opt/firstpr/prod.env -e PORT=5000 "$IMAGE"
for i in $(seq 1 30); do
  if curl -sf http://127.0.0.1:5000/health; then echo " -> API healthy"; break; fi
  if [ "$i" -eq 30 ]; then echo "API health check failed:"; docker logs --tail 50 firstpr-api; exit 1; fi
  sleep 2
done

# 3. Worker. docker stop sends SIGTERM and waits up to 60 s, so a job in progress goes back to the queue.
docker stop -t 60 firstpr-worker 2>/dev/null || true
docker rm -f firstpr-worker 2>/dev/null || true
docker run "${LOGS[@]}" --log-opt awslogs-group=/firstpr/worker -d --name firstpr-worker --restart unless-stopped \
  --memory 350m --env-file /opt/firstpr/prod.env "$IMAGE" node worker.js
sleep 5
if [ -z "$(docker ps -q --filter name=^firstpr-worker$ --filter status=running)" ]; then
  echo "Worker did not stay up:"; docker logs --tail 50 firstpr-worker; exit 1
fi
echo " -> worker running"

docker image prune -f
echo " -> deployed $IMAGE"
