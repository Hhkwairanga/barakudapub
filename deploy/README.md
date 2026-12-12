# Barakuda production runbook

Target: **barakuda.ng**, SSH host **nyscserver** (72.61.201.14).
The inspected server uses Ubuntu 24.04, Hestia-managed Nginx and PostgreSQL 16.
Use `/usr/bin/python3.12`; its default `python3` points to an older custom installation.
Docker is not needed. No live site, database or service is installed by committing this branch.

## Release gate

Register the domain, point its A record to 72.61.201.14, and remove any conflicting
AAAA record unless IPv6 is explicitly configured. `www` redirects to the apex when configured. It is optional and must be added
separately to DNS, the Hestia alias, certificate and `DJANGO_ALLOWED_HOSTS`.
Do not expose the app before HTTPS and the staff admin account are ready.

Run the Production checks GitHub workflow on the exact release commit. It tests using
PostgreSQL 16, checks Django's deployment settings, builds React, and audits Python/npm
dependencies. A passing local SQLite test alone does not verify database row locks.
No automatic production deployment is configured.

## First installation (administrator, once DNS is ready)

1. Confirm port 8010 is unused (`ss -ltn`), PostgreSQL is healthy, and take the server's
   normal backup. Other Hestia sites and services must not be reconfigured.
2. Create a dedicated OS service account and storage:

   ```sh
   sudo useradd --system --home /var/lib/barakuda --shell /usr/sbin/nologin barakuda
   sudo install -d -m 755 /opt/barakuda/releases
   sudo install -d -o barakuda -g barakuda -m 755 /var/lib/barakuda/media
   sudo /usr/bin/python3.12 -m venv /opt/barakuda/venv
   ```

3. Create a **non-superuser** database role and database. Enter a randomly generated
   database password at the prompt; never place it in command history:

   ```sh
   sudo -u postgres createuser --pwprompt --no-superuser --no-createdb --no-createrole barakuda
   sudo -u postgres createdb --owner=barakuda barakuda
   ```

4. Build the frontend locally or in CI with Node 22 and `npm ci --ignore-scripts`,
   `npm test -- --maxWorkers=2`, `npm run build` in `frontend/`.
   Copy the reviewed source commit plus `frontend/dist/` into a new immutable directory
   `/opt/barakuda/releases/<commit>/`. Do not upload `.local-test`, `.env`, SQLite files,
   `node_modules`, `tmp`, screenshots or customer data. Keep release code owned by root
   and readable by the service and Nginx. The frontend build normalizes public
   directory/file permissions to 755/644 before packaging. Point `/opt/barakuda/current` to the release.
5. Install the exact requirements:

   ```sh
   sudo /opt/barakuda/venv/bin/pip install -r /opt/barakuda/current/backend/requirements.txt
   sudo install -o root -g barakuda -m 640 /opt/barakuda/current/deploy/.env.example /etc/barakuda.env
   sudoedit /etc/barakuda.env
   ```

   Replace BOTH placeholders. Generate at least 50 random characters for the Django
   secret, e.g. with `python3 -c 'import secrets; print(secrets.token_urlsafe(64))'` in
   your private terminal. Do not commit secrets. PostgreSQL uses loopback only.
   Rate-limit counters use a shared PostgreSQL cache table (no Redis dependency).
6. Run initialization using the wrapper, which reads the environment without executing it:

   ```sh
   sudo /opt/barakuda/venv/bin/python /opt/barakuda/current/deploy/manage.py migrate --noinput
   sudo /opt/barakuda/venv/bin/python /opt/barakuda/current/deploy/manage.py createcachetable
   sudo /opt/barakuda/venv/bin/python /opt/barakuda/current/deploy/manage.py collectstatic --noinput
   sudo /opt/barakuda/venv/bin/python /opt/barakuda/current/deploy/manage.py check --deploy --fail-level WARNING
   sudo -u barakuda /opt/barakuda/venv/bin/python /opt/barakuda/current/deploy/manage.py seed_menu
   sudo -u barakuda /opt/barakuda/venv/bin/python /opt/barakuda/current/deploy/manage.py createsuperuser
   ```

   **Do not use `--with-inventory` in production**: it seeds fictitious stock counts.
   Enter actual inventory through the staff app. Local test users/orders are not migrated.
7. Install the isolated service and verify its internal HTTPS-aware health endpoint:

   ```sh
   sudo install -m 644 /opt/barakuda/current/deploy/barakuda.service /etc/systemd/system/barakuda.service
   sudo systemctl daemon-reload
   sudo systemctl enable --now barakuda
   curl --fail -H 'Host: barakuda.ng' -H 'X-Forwarded-Proto: https' http://127.0.0.1:8010/api/health/
   ```

8. Install the two custom Hestia proxy templates from this folder to
   `/usr/local/hestia/data/templates/web/nginx/`. Use Hestia's commands, not edits to
   generated per-domain configuration. Check whether the domain already exists first.

   ```sh
   sudo /usr/local/hestia/bin/v-add-web-domain sahab barakuda.ng 72.61.201.14 yes none
   sudo /usr/local/hestia/bin/v-change-web-domain-proxy-tpl sahab barakuda.ng barakuda yes
   sudo /usr/local/hestia/bin/v-add-letsencrypt-domain sahab barakuda.ng
   sudo nginx -t
   sudo systemctl reload nginx
   ```

   Hestia manages certificate renewal. The HTTP template redirects to HTTPS and retains
   ACME challenge support. The HTTPS template serves the built SPA, admin static files,
   media, and forwards only `/api/` and `/admin/` to Gunicorn. Forwarded client headers
   are overwritten; do not expose port 8010 or trust arbitrary external proxies.

## Acceptance checks before customer use

- `https://barakuda.ng/api/health/` returns `{"status":"ok"}`; HTTP redirects to HTTPS.
- SPA routes `/staff/login` and `/menu` load on a direct visit and refresh.
- A menu thumbnail and `/static/admin/css/base.css` return successfully.
- Login, cashier permissions, a clearly labelled test order/payment, the 80 mm receipt,
  kitchen issue/return and cancellation operate correctly. Test using designated test
  stock and record the reversal; do not silently delete accounting history.
- Confirm 7.5% VAT, business contact details, actual stock and prices with the owner.
- Confirm host mismatch is rejected and no .env/source files are served.
- Confirm Hestia certificate renewal, backup restoration and service restart work.

## Updates and rollback

Before each release run `sudo /opt/barakuda/current/deploy/backup.sh`. This briefly
stops the app to capture consistent DB/media backups and restarts it even on failure.
Upload a new versioned release, stop `barakuda`, repoint `current`, install its locked
requirements, migrate, collectstatic, and run deployment checks. Start the service,
verify health and the acceptance checks, then retain the previous release and backup.
Do not overwrite the running release directory.

For a code-only rollback with a compatible schema, stop the service, repoint `current`
to the recorded previous release, reinstall its requirements and restart. **Do not
blindly reverse migrations.** For a schema rollback, restore the matching database
and media backup in a maintenance window; this discards writes since that backup.

Restore rehearsal: create a separate database, run `pg_restore --no-owner --role=<test-role>
--dbname=<test-db> database.dump`, extract `media.tar.gz` to a separate directory and
verify counts and files with an isolated app instance. Never rehearse against production.

Schedule backups during a quiet period. Copies contain customer information: keep
permissions restrictive, encrypt off-server copies, and agree retention with the owner.
The provided script creates local backups only; off-server scheduling is an operational
launch requirement. Monitor `/api/health/`, disk space, certificate expiry, backup success
and `journalctl -u barakuda`. A shared DB throttle limits routine abuse; use an edge/WAF
rate limiter if the public app experiences deliberate high-volume traffic.

Staff API tokens expire after 12 hours; login rotates a token and password changes revoke
it. Stock history is protected through the app/admin, not against privileged DB operators.
Store secrets separately from backups of release source. Keep security dependency updates
and the Production checks workflow part of every release.

## SEO and sharing

The build includes canonical/Open Graph/Twitter metadata, restaurant JSON-LD, a
1200×630 sharing image, `robots.txt` and `sitemap.xml`. Only the public homepage is
listed in the sitemap. Staff and tracking routes serve `private.html` with `noindex`
in the initial HTML; API/admin responses also carry `X-Robots-Tag`. Unknown routes
return a real 404. The sharing-card source is `frontend/scripts/social-card.html`;
render its top-left 1200×630 region to regenerate `frontend/public/social-preview.png`.
The build verifies the generated metadata and image dimensions automatically.

After launch, verify site ownership in Google Search Console and submit
`https://barakuda.ng/sitemap.xml`. Use the Meta Sharing Debugger to refresh cached
link previews if needed. Search indexing and individual sharing-app previews are
controlled by those services, not guaranteed by tags. No fabricated opening hours,
ratings, coordinates or Search Console verification tokens are included.

## Automatic browser updates

Each production build embeds a release ID and emits `version.json`. Open tabs poll
it every 30 seconds and on focus/reconnection, then reload when it changes. Reload
waits for API writes and open dialogs to finish so it does not interrupt payment
confirmation. A banner explains a pending update. The cart persists in local storage.
Page HTML and the version file must revalidate; hashed assets keep their long cache.
Deploy both the source/build and the updated Hestia proxy template together.
Users running versions before this watcher was introduced need one manual refresh;
server responses cannot execute new reload code in an already-loaded old browser tab.
