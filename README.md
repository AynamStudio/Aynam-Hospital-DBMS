# Hospital Management System

Hospital Management System is Aynam's hospital desk for patient care, pharmacy, billing, and hospital administration. It runs locally by default and is separate from AIPF DBMS and the AIPF website.

## Windows installation (recommended)

Use the Windows setup file for an automated installation and launch. The installer is the recommended option for hospital staff; the source-code instructions below are for developers.

[**Download Aynam Hospital Management System Setup (.exe)**](https://github.com/AynamStudio/Aynam-Hospital-DBMS/releases/download/Aynam-Hospital-DBMS/Aynam-Hospital-Management-System-Setup.exe)

[View the GitHub release](https://github.com/AynamStudio/Aynam-Hospital-DBMS/releases/tag/Aynam-Hospital-DBMS)

1. Download `Aynam-Hospital-Management-System-Setup.exe` from the release.
2. Run the setup file and follow the prompts for the hospital details, logo, and first admin account. Windows may request administrator approval.
3. Start the desk and open [http://127.0.0.1:4332/desk](http://127.0.0.1:4332/desk) if it does not open automatically.

An internet connection is needed for the download and online integrations. The Cloudflare website link and messaging services are optional.

## First-time setup and branding

On a new database, create the core admin account when prompted. Use an admin name, a username of at least three characters, and a password of at least eight characters. No default staff accounts are included.

After signing in:

1. Open **Administration → Hospital branding** to enter the hospital name, address, phone, landline, and logo. Bills, receipts, and patient messages use the saved hospital details.
2. Add staff accounts and roles, and configure the wards, beds, and medicines your hospital needs. **Settings** shows the setup progress.
3. Open **Help** for the workflow guide, support, and website connection instructions.

The logo must be a PNG or JPEG, between 64 and 2048 pixels on each side, and under 2 MB. It appears in the sidebar and top bar. On a Windows installation with the icon-refresh helper and configuration, the hospital logo is also used for the desktop shortcut, Start menu shortcut, and installed-app icon. Replacing the logo in **Hospital branding** requests a background refresh of those icons.

## Features

- **Front desk:** Patient registration and records, appointments, queues, website enquiries, and follow-ups.
- **Clinical:** OPD consultations, prescriptions, laboratory orders, admissions, beds, and OT cases.
- **Pharmacy and inventory:** Medicine records, dispensing, batches, and stock movements.
- **Billing:** Invoices, payments, receipts, and reports.
- **Administration:** Staff accounts and roles, master data, hospital branding, audit records, and backups.
- **Communication:** Patient messages, optional WhatsApp and email integrations, and a public website link.

## Editing and deleting records

Available actions depend on the staff member's permissions.

- **Patients:** Edit or delete from the patient list or patient record. A patient with a payment, dispensed medicine, or a current admission cannot be deleted. Deleting an eligible patient also removes associated records, including visits, bills, and documents.
- **OPD visits:** Edit or delete from the patient's **Encounters** tab or **Appointments**. A visit can be deleted if it has no payment and no medicine has been dispensed for it. Associated queue and visit records are also removed.
- **Medicines:** Update or delete under **Inventory → Medicines**. A medicine already on a prescription or bill, or issued from stock, cannot be deleted; deactivate it instead. Deleting an eligible medicine also removes its packages and unused stock.
- **Master data:** Edit or delete from **Administration → Master data** where allowed. Items already in use may need to be deactivated instead.

## Connect a hospital website

When the desk starts, it attempts to open a Cloudflare tunnel for a limited public website API. The current link and connection guide are in **Help**. An internet connection is required for the tunnel; if it fails, the desk can still run with the default local database.

- **Without a domain:** The temporary `trycloudflare.com` link can change when the system restarts.
- **With a domain:** Use **Settings → Website guide** or **Help** to connect a domain already active on Cloudflare. The API token needs Zone Read, DNS Edit, and Cloudflare Tunnel Edit permissions. A domain such as `hospital.com` becomes `https://api.hospital.com`.

A permanent address stays the same, but both types of link are available only while the desk and tunnel are running. The website gateway exposes these endpoints relative to the link shown in Help:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/doctors` | Return active doctor names as `data.items`, a list of `{ name }` objects. |
| `POST` | `/enquiries` | Submit `name`, `phone`, and `consent: true`, with an optional `question`, `email`, and `department`. |
| `POST` | `/contact` | Submit `name`, `phone`, `message`, and `consent: true`. |

Send POST requests as JSON with `Content-Type: application/json`. Both forms require a name of at least two characters and a valid 10-digit Indian mobile number, optionally prefixed with `91`. A contact message must contain at least eight characters. An enquiry is not an appointment: reception must contact the person and confirm the visit. The website gateway does not expose the staff desk, bills, or patient records.

## Data, backups, and network access

Use **Administration → Backup** to create and verify backups. Restoring replaces the live hospital record and requires the `RESTORE HMS` confirmation; the desk first writes a safety backup. Store backup copies securely in a separate location.

The desk listens on the computer's network interfaces, not just localhost. Restrict access to trusted devices and create the first admin promptly. Local HTTPS uses a self-signed certificate, so browsers may show a trust warning. Database files, backups, and configuration can contain patient data or credentials; do not commit them to version control or share them with support.

## Run from source (developers)

The source setup requires Node.js 24 or later and npm. The current dependencies include packages that require Node.js 24. Internet access is needed to install dependencies and use online integrations. OpenSSL is optional; it generates the local HTTPS certificate, but the HTTP desk can run without it.

From the repository root:

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:4332/desk](http://127.0.0.1:4332/desk). Without `DATABASE_URL`, the desk uses a local PGlite database in `.pglite/` under the repository root by default. Set `DATABASE_URL` to use PostgreSQL instead. Migrations are applied when the application opens the database.

For source installations, backups default to `data/backups/`. Installer storage locations may differ. The source launcher uses a configured `cloudflared` executable or attempts to download one into `.tools/` for the website link.

### Source commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start the development desk and website-link supervisor. |
| `npm run build` | Build the production application and run the PostgreSQL migration script. |
| `npm start` | Start the production desk after building. |
| `npm run lint` | Run ESLint. |
| `npm run migrate` | Apply pending PostgreSQL migrations when `DATABASE_URL` is set; otherwise, this command does nothing. |

### Optional configuration

For source installations, copy `.env.example` to `.env.local` and fill in only what you need. Installer users can check **Settings** and **Help** in the desk for available integrations.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string; leave empty for local PGlite. |
| `OPENWA_BASE_URL`, `OPENWA_API_KEY`, `OPENWA_SESSION_ID` | Optional OpenWA connection for WhatsApp messages. OpenWA can also be configured in Settings. |
| `RESEND_API_KEY`, `RESEND_FROM` | Optional Resend configuration for email. |
| `GMAIL_SMTP_USER`, `GMAIL_SMTP_APP_PASSWORD` | Optional Gmail SMTP fallback when Resend is unset or fails. |

These runtime options can be set in the shell environment before starting the source installation:

| Variable | Default | Purpose |
| --- | --- | --- |
| `DESK_PORT` | `4332` | HTTP desk port. |
| `DESK_HTTPS_PORT` | `4443` | Local HTTPS desk port. |
| `PUBLIC_GATEWAY_PORT` | `4477` | Local website gateway port. |
| `AIPF_DATA_DIR` | `.pglite` | Local database and website-link configuration directory. |
| `AIPF_BACKUP_DIR` | `data/backups` | Backup directory. |
| `CLOUDFLARED_PATH` | — | Path to an existing `cloudflared` executable. |

Next.js loads `.env.local` for the application, but the launcher and standalone scripts do not load it themselves. Set runtime options in the shell so all processes see them. In particular, set `DATABASE_URL` in the shell when running `npm run migrate`.

## Help and support

The desk's **Help** page contains training, the website connection guide, support, and About information. For assistance, visit [aynam.in](https://aynam.in); do not send patient records when requesting support.

The desk footer links to aynam.in: **Made with ❤️ by Aynam · Free for society.**
