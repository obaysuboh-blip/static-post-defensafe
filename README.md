# Defensafe Site Command

Source for the separate static guard posts, inspections, and check-in app deployed at `sp.defensafe.com`. This is separate from the Defensafe CRM.

## Repository contents

This repository contains the application source, PHP API source, database schemas, and local build/test helpers. It intentionally excludes imported site and guard data, local backups, deployment archives, and live-upload scripts. Configure the app with your own environment values before deploying.

## Local preview

The frontend is plain HTML, CSS, and JavaScript. Serve this folder with a local static server and open `index.html` through that server. For the PHP backend, see [`php/SETUP.md`](php/SETUP.md) and use the sample config only as a template.
