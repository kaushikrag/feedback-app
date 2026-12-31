# Deployment Guide: Feedback App on AWS EC2 with Jenkins CI/CD

## Architecture

```
 Developer ──git push──▶ GitHub ──webhook──▶ Jenkins EC2 (port 8080)
                                              │ 1. checkout
                                              │ 2. npm ci + syntax check (backend)
                                              │ 3. npm ci + vite build (frontend)
                                              │ 4. package release.tar.gz
                                              │ 5. scp + ssh deploy.sh
                                              ▼
                                   App EC2 (port 80)
                                   ├── Nginx      → serves React build, proxies /api
                                   ├── PM2 + Node → Express API on 127.0.0.1:5000
                                   └── PostgreSQL → localhost:5432 (not exposed)
```

On every push to `main`, GitHub calls the Jenkins webhook, Jenkins runs the `Jenkinsfile`, and the app server receives the new build. Nobody has to log in to the app server after the one-time setup.

Layout on the app server:

```
/opt/feedback/
├── shared/.env          # secrets, created once by you, never in git
├── releases/<build#>/   # one folder per Jenkins build (last 5 kept)
└── current -> releases/<build#>   # live release used by Nginx and PM2
```

---

## Step 1: Push the code to GitHub

1. Create an empty repository on GitHub, for example `feedback-app`. It can be public or private.
2. From this project folder:

   ```bash
   git init
   git add .
   git commit -m "Feedback app with Jenkins CI/CD"
   git branch -M main
   git remote add origin https://github.com/<your-user>/feedback-app.git
   git push -u origin main
   ```

`.gitignore` excludes `node_modules`, build output and `.env`. `.gitattributes` keeps `deploy.sh` with LF line endings so it runs on Linux even if you commit from Windows.

---

## Step 2: Create the AWS resources

### 2.1 Security groups (EC2 → Security Groups → Create)

Create the Jenkins group first, because the app group references it.

**`jenkins-sg`**

| Type       | Port | Source                    | Why                                     |
|------------|------|---------------------------|-----------------------------------------|
| SSH        | 22   | My IP                     | Your admin access                       |
| Custom TCP | 8080 | My IP                     | Jenkins UI                              |
| Custom TCP | 8080 | GitHub webhook IP ranges* | Lets GitHub deliver push webhooks       |

\* GitHub publishes its webhook source ranges under `"hooks"` at <https://api.github.com/meta>. For a quick lab setup you can use `0.0.0.0/0` on 8080 instead, but then a strong Jenkins admin password is your only protection.

**`app-sg`**

| Type | Port | Source               | Why                          |
|------|------|----------------------|------------------------------|
| HTTP | 80   | 0.0.0.0/0            | Public website               |
| SSH  | 22   | My IP                | Your admin access            |
| SSH  | 22   | `jenkins-sg` (SG id) | Jenkins deploys over SSH     |

Do **not** open 5432 (PostgreSQL) or 5000 (Node). Both are only reachable from inside the app server.

### 2.2 Launch the two instances (EC2 → Launch instance)

| Setting        | App server              | Jenkins server              |
|----------------|-------------------------|-----------------------------|
| Name           | `feedback-app`          | `feedback-jenkins`          |
| AMI            | Ubuntu Server 24.04 LTS | Ubuntu Server 24.04 LTS     |
| Instance type  | `t3.small` (2 GB)       | `t3.medium` (4 GB; Jenkins needs ≥2 GB) |
| Key pair       | your key pair           | your key pair               |
| Network        | same VPC (default VPC is fine) | same VPC             |
| Security group | `app-sg`                | `jenkins-sg`                |
| Storage        | 20 GB gp3               | 30 GB gp3                   |

Then:

- Allocate an **Elastic IP** for the Jenkins instance (EC2 → Elastic IPs → Allocate → Associate). Otherwise the public IP changes when the instance stops, and the GitHub webhook breaks.
- Write down the app server's **private IP** (for example `172.31.10.20`). Jenkins deploys over the private network.
- Write down the app server's **public IP**. You open the website at this address.

---

## Step 3: Set up the App server (one time)

SSH in: `ssh -i your-key.pem ubuntu@<APP_PUBLIC_IP>`

### 3.1 Install Node.js, PostgreSQL, Nginx and PM2

```bash
sudo apt update && sudo apt -y upgrade
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs postgresql nginx
sudo npm install -g pm2

node -v && npm -v && psql --version && pm2 -v
```

Make PM2 restart the API automatically after a reboot:

```bash
sudo env PATH=$PATH:/usr/bin pm2 startup systemd -u ubuntu --hp /home/ubuntu
```

### 3.2 Create the database and DB user

Run 3.2 and 3.3 in the **same shell session**, because 3.3 reuses `$DB_PASSWORD`.

```bash
DB_PASSWORD=$(openssl rand -hex 16)

sudo -u postgres psql -c "CREATE USER feedback_user WITH PASSWORD '$DB_PASSWORD';"
sudo -u postgres psql -c "CREATE DATABASE feedback_db OWNER feedback_user;"
```

PostgreSQL on Ubuntu listens on `localhost` only by default, which is what we want. You do not need to create tables. Every deploy runs `npm run migrate`, which applies `backend/db/schema.sql`, and that file is safe to re-run.

### 3.3 Create the app folders and the secrets file

```bash
sudo mkdir -p /opt/feedback/releases /opt/feedback/shared
sudo chown -R ubuntu:ubuntu /opt/feedback

cat > /opt/feedback/shared/.env <<EOF
PORT=5000
NODE_ENV=production
DATABASE_URL=postgres://feedback_user:${DB_PASSWORD}@localhost:5432/feedback_db
JWT_SECRET=$(openssl rand -hex 32)
EOF

chmod 600 /opt/feedback/shared/.env
cat /opt/feedback/shared/.env    # check that the password and secret were filled in
```

### 3.4 Configure Nginx

```bash
sudo nano /etc/nginx/sites-available/feedback
```

Paste the contents of [`deploy/nginx/feedback.conf`](deploy/nginx/feedback.conf), save, and then:

```bash
sudo ln -s /etc/nginx/sites-available/feedback /etc/nginx/sites-enabled/feedback
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

Until the first deploy, `http://<APP_PUBLIC_IP>` returns a 404 or 500 error. That is expected because `/opt/feedback/current` doesn't exist yet.

---

## Step 4: Set up the Jenkins server (one time)

SSH in: `ssh -i your-key.pem ubuntu@<JENKINS_PUBLIC_IP>`

### 4.1 Install Java 21, Jenkins and Node.js

Current Jenkins LTS needs Java 21 or newer. The repository key is the 2026 key from the [official Jenkins Linux install docs](https://www.jenkins.io/doc/book/installing/linux/).

```bash
sudo apt update && sudo apt -y upgrade
sudo apt install -y fontconfig openjdk-21-jre
java -version

sudo wget -O /etc/apt/keyrings/jenkins-keyring.asc \
  https://pkg.jenkins.io/debian-stable/jenkins.io-2026.key
echo "deb [signed-by=/etc/apt/keyrings/jenkins-keyring.asc] https://pkg.jenkins.io/debian-stable binary/" \
  | sudo tee /etc/apt/sources.list.d/jenkins.list > /dev/null
sudo apt update
sudo apt install -y jenkins

# Node.js is needed on Jenkins to build the React frontend
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs

sudo systemctl enable --now jenkins
sudo systemctl status jenkins --no-pager
```

### 4.2 Unlock Jenkins

1. Open `http://<JENKINS_ELASTIC_IP>:8080`.
2. Get the unlock password: `sudo cat /var/lib/jenkins/secrets/initialAdminPassword`
3. Choose **Install suggested plugins**. This installs Git, GitHub and Pipeline.
4. Create your admin user with a strong password.
5. Keep the Jenkins URL as `http://<JENKINS_ELASTIC_IP>:8080/`.

### 4.3 Install the SSH Agent plugin

**Manage Jenkins → Plugins → Available plugins** → search **SSH Agent** → Install. Restart Jenkins if it asks.

---

## Step 5: Let Jenkins SSH into the App server

### 5.1 Create a deploy key (on the Jenkins server)

```bash
ssh-keygen -t ed25519 -C "jenkins-deploy" -f ~/jenkins_deploy_key -N ""
cat ~/jenkins_deploy_key.pub     # copy this line
```

### 5.2 Authorize the key (on the App server)

```bash
echo "<paste the .pub line here>" >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
```

### 5.3 Test the connection (on the Jenkins server)

```bash
ssh -i ~/jenkins_deploy_key ubuntu@<APP_PRIVATE_IP> "echo connected"
```

### 5.4 Store the private key in Jenkins

```bash
cat ~/jenkins_deploy_key        # copy everything, including the BEGIN/END lines
```

**Manage Jenkins → Credentials → System → Global credentials → Add Credentials**

| Field       | Value                                   |
|-------------|-----------------------------------------|
| Kind        | SSH Username with private key           |
| ID          | `app-server-ssh` (must match the Jenkinsfile) |
| Username    | `ubuntu`                                |
| Private key | Enter directly → paste the private key  |

Then delete the key files from the Jenkins server, because the key now lives only in Jenkins credentials:

```bash
rm ~/jenkins_deploy_key ~/jenkins_deploy_key.pub
```

### 5.5 Tell Jenkins where the App server is

**Manage Jenkins → System → Global properties** → tick **Environment variables** → Add:

| Name       | Value                          |
|------------|--------------------------------|
| `APP_HOST` | `<APP_PRIVATE_IP>` e.g. `172.31.10.20` |

Save.

---

## Step 6: Create the pipeline job

1. **Dashboard → New Item** → name `feedback-app` → **Pipeline** → OK.
2. **Triggers**: tick **GitHub hook trigger for GITScm polling**.
3. **Pipeline** section:
   - Definition: **Pipeline script from SCM**
   - SCM: **Git**
   - Repository URL: `https://github.com/<your-user>/feedback-app.git`
   - Credentials:
     - Public repo: none.
     - Private repo: Add → *Username with password*, where the username is your GitHub username and the password is a [fine-grained personal access token](https://github.com/settings/personal-access-tokens) with **Contents: Read-only** on this repo.
   - Branch Specifier: `*/main`
   - Script Path: `Jenkinsfile`
4. Save.
5. Click **Build Now** once. This first run deploys the app and also registers the `githubPush()` trigger from the Jenkinsfile.

The pipeline has these stages, all defined in [`Jenkinsfile`](Jenkinsfile):

| Stage                     | What happens                                                        |
|---------------------------|---------------------------------------------------------------------|
| Checkout                  | Clones the commit that triggered the build                          |
| Backend: install & check  | `npm ci`, then `node --check` on every backend file                 |
| Frontend: build           | `npm ci` and `npm run build` (Vite → `frontend/dist`)               |
| Package                   | Creates `release.tar.gz` with `backend/` (no node_modules) and `frontend/` (built files), and archives it in Jenkins |
| Deploy                    | Copies the archive to the app server and runs [`deploy/deploy.sh`](deploy/deploy.sh) there over SSH |

What `deploy.sh` does on the app server:

1. Extracts the archive to `/opt/feedback/releases/<build#>` and links in `shared/.env`.
2. Runs `npm ci --omit=dev`.
3. Runs `npm run migrate`. If this fails, the script stops and the old release keeps serving traffic.
4. Points `/opt/feedback/current` at the new release.
5. Restarts the API with PM2.
6. Polls `GET /api/health` for up to 30 seconds. If it never passes, the build is marked failed and the PM2 logs are printed.
7. Deletes old releases, keeping the last 5.

---

## Step 7: Add the GitHub webhook

GitHub repo → **Settings → Webhooks → Add webhook**

| Field        | Value                                          |
|--------------|------------------------------------------------|
| Payload URL  | `http://<JENKINS_ELASTIC_IP>:8080/github-webhook/` (keep the trailing `/`) |
| Content type | `application/json`                             |
| Events       | Just the push event                            |
| Active       | ✔                                              |

After saving, open the webhook → **Recent Deliveries**. The ping should show a green tick with response `200`. If it doesn't, port 8080 isn't reachable from GitHub (see Step 2.1).

---

## Step 8: Verify the deployment

1. Open `http://<APP_PUBLIC_IP>` in a browser.
2. Register a user, log in, and submit feedback.
3. On the app server you can check the pieces directly:

   ```bash
   curl http://localhost/api/health          # {"status":"ok"}
   pm2 status                                # feedback-api online
   pm2 logs feedback-api --lines 50
   ls -l /opt/feedback/current               # -> releases/<build#>
   sudo -u postgres psql feedback_db -c "SELECT id, name, email, created_at FROM users;"
   ```

## Step 9: Test automatic deployment

1. Make a visible change, for example the `<h1>Feedback</h1>` heading in `frontend/src/App.jsx`.
2. Commit and push to `main`:

   ```bash
   git commit -am "Change heading"
   git push
   ```

3. A new build starts in Jenkins within a few seconds, with no click needed. When it turns green, refresh the browser to see the change.

---

## Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| Push doesn't start a build | Check webhook *Recent Deliveries* in GitHub. Confirm 8080 is reachable from GitHub, the payload URL ends with `/github-webhook/`, and the job has **GitHub hook trigger** ticked. |
| `APP_HOST is not set` | Add the global env var (Step 5.5). |
| `Permission denied (publickey)` in Deploy | The public key is not in the app server's `~/.ssh/authorized_keys`, the credential username isn't `ubuntu`, or the credential ID isn't `app-server-ssh`. |
| Deploy hangs or times out on SSH | `app-sg` doesn't allow port 22 from `jenkins-sg`, or `APP_HOST` is the public IP instead of the private IP. |
| `npm: command not found` in Jenkins | Node.js wasn't installed on the Jenkins server (Step 4.1). |
| `shared/.env is missing` | Redo Step 3.3. |
| `Database migration failed: password authentication failed` | The password in `DATABASE_URL` doesn't match. Reset it with `sudo -u postgres psql -c "ALTER USER feedback_user WITH PASSWORD 'newpass';"` and update `.env`. |
| Health check fails | Run `pm2 logs feedback-api` on the app server. Usually it's a bad `.env` value. |
| 502 Bad Gateway in the browser | The API isn't running: `pm2 status`, `pm2 logs feedback-api`. |
| Jenkins is slow or killed during the build | The instance is too small. Use `t3.medium` or add swap. |

### Rolling back

The quickest way is to revert the bad commit and push. The pipeline deploys the reverted code:

```bash
git revert <bad-commit-sha> && git push
```

To switch back right away on the app server, without a build:

```bash
ls -1dt /opt/feedback/releases/*/                 # newest first
ln -sfn /opt/feedback/releases/<previous#> /opt/feedback/current
pm2 delete feedback-api && pm2 start /opt/feedback/current/backend/ecosystem.config.js && pm2 save
```

---

## Before going to production

This setup works as a learning or internal deployment. For real users, add these:

- **HTTPS**: point a domain at the app server and run `sudo apt install certbot python3-certbot-nginx && sudo certbot --nginx`. Also put Jenkins behind HTTPS, or restrict it to a VPN.
- **Login rate limiting**: for example, `express-rate-limit` on `/api/auth/*`.
- **Backups**: a daily `pg_dump` to S3, or move the database to RDS.
- **Tests**: add a `npm test` step to the "Backend: install & check" stage.
- **Token storage**: the JWT is stored in `localStorage` to keep things simple. An httpOnly cookie is safer against XSS.
