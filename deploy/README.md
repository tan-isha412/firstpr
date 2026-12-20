# Deploying FirstPR

The API and the indexing worker run as two Docker containers on one EC2 instance (`ap-south-1`),
behind Nginx with HTTPS. The frontend is on Vercel, which forwards `/api/*` to the instance.

## Manual deploy

In the EC2 console: **Connect → Session Manager**, then:

```bash
sudo /opt/firstpr/deploy.sh            # latest image
sudo /opt/firstpr/deploy.sh <git-sha>  # one exact build (also how to roll back)
```

## After changing `deploy/deploy.sh`

The instance runs its own copy. Update it once from a Session Manager shell:

```bash
sudo cp /opt/firstpr/deploy.sh /opt/firstpr/deploy.sh.bak
sudo curl -fsSL https://raw.githubusercontent.com/tan-isha412/firstpr/main/deploy/deploy.sh -o /opt/firstpr/deploy.sh
sudo chmod 700 /opt/firstpr/deploy.sh
sudo /opt/firstpr/deploy.sh
```

## Auto-deploy from GitHub Actions (one-time setup)

Every push to `main` that passes the tests is deployed by the `deploy` job in `.github/workflows/ci.yml`.
It uses GitHub OIDC (no AWS keys stored in GitHub) and SSM Run Command (no SSH).

1. **IAM → Identity providers → Add provider**: OpenID Connect, URL `https://token.actions.githubusercontent.com`, audience `sts.amazonaws.com`.
2. **IAM → Roles → Create role → Custom trust policy**: paste `aws/github-oidc-trust.json` with your account ID in place of `ACCOUNT_ID`. It only lets the `main` branch of this repository use the role.
3. Add an inline policy from `aws/github-deploy-policy.json` with your account ID and instance ID filled in. The role can run commands on that one instance and nothing else. Name the role `firstpr-github-deploy`.
4. **GitHub → Settings → Secrets and variables → Actions → Variables**: add `AWS_DEPLOY_ROLE_ARN` (the role's ARN) and `EC2_INSTANCE_ID`. These are not secrets; until both are set, the deploy job is skipped.

The instance's own role already has `AmazonSSMManagedInstanceCore` (Session Manager uses it), which Run Command needs too.

## Optional: Atlas search (Day 20)

```bash
sudo docker exec firstpr-api node scripts/createSearchIndexes.js            # dry run
sudo docker exec firstpr-api node scripts/createSearchIndexes.js --create
```

Then add the SSM parameters `/firstpr/prod/ATLAS_SEARCH` = `on`, and (only if `scripts/evalSearch.js`
showed it helps) `/firstpr/prod/SEARCH_MODE` = `hybrid`, and deploy again.
