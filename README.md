# Hospital Management System

Hospital Management System is the universal hospital desk developed by [Aynam](https://aynam.in). It brings patient care, hospital operations, billing, and administration together in one application. The desk uses a local database by default, with optional integrations for messaging and a hospital website.

## Download and install on Windows (recommended)

The **Aynam - Hospital Management System Setup** `.exe` is the recommended option for hospital staff. The setup is intended to automate installation and starting the desk, rather than requiring users to run developer commands.

[**Download the Windows installer (.exe)**](https://github.com/AynamStudio/Aynam-Hospital-DBMS/releases/download/Aynam-Hospital-DBMS/Aynam-Hospital-Management-System-Setup.exe)

[View the release on GitHub](https://github.com/AynamStudio/Aynam-Hospital-DBMS/releases/tag/Aynam-Hospital-DBMS)

1. Download `Aynam-Hospital-Management-System-Setup.exe` using the link above.
2. Run the setup file and follow the prompts for hospital details, the logo, and the first admin account.
3. Start the desk and open [http://127.0.0.1:4332/desk](http://127.0.0.1:4332/desk). If prompted, create the core admin account.

## Features

- **Front desk:** Patient registration and records, appointments, queues, website enquiries, and follow-ups.
- **Clinical:** OPD consultations, prescriptions, laboratory orders, admissions, beds, and OT cases.
- **Pharmacy and inventory:** Medicine records, dispensing, batches, and stock movements.
- **Billing:** Invoices, payments, receipts, and reports.
- **Administration:** Staff accounts and roles, master data, hospital branding, audit records, and backups.
- **Communication:** Patient messages, optional WhatsApp and email integrations, and a public website link.

## Run from source (developers)

To work on the source code, you need Node.js 24 or later and npm. The current dependency versions include packages that require Node.js 24. An internet connection is needed to install dependencies and use online integrations. OpenSSL is optional; it generates the local HTTPS certificate, but the HTTP desk can run without it.

From the repository root:

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:4332/desk](http://127.0.0.1:4332/desk).

## First-time setup

On a new database, create the core admin account with your name, a username of at least three characters, and a password of at least eight characters. There are no default staff accounts.

After signing in:

1. Open **Administration → Hospital branding** and save the hospital name, address, phone, landline, and logo. Bills, receipts, and patient messages use the hospital details saved by the admin.
2. Add staff accounts and roles, then configure the wards, beds, and medicines your hospital needs. **Settings** shows the setup progress.
3. Open **Help** for the workflow guide and optional website connection.

The logo must be a PNG or JPEG, between 64 and 2048 pixels on each side, and under 2 MB. It appears in the sidebar and top bar.

> The desk listens on the computer's network interfaces, not just localhost. Restrict access to trusted devices and create the first admin promptly. Local HTTPS uses a self-signed certificate, so browsers may show a trust warning.

## Editing and deleting records

Available actions depend on the staff member's permissions.

- **Patients:** Edit or delete from the patient list or the patient record. A patient with a payment, dispensed medicine, or a current admission cannot be deleted. Deleting an eligible patient also removes associated records, including visits, bills, and documents.
- **OPD visits:** Edit or delete from the patient's **Encounters** tab or **Appointments**. A visit can be deleted if it has no payment and no medicine has been dispensed for it. Associated queue and visit records are also removed.
- **Medicines:** Update or delete under **Inventory → Medicines**. A medicine already on a prescription or bill, or issued from stock, cannot be deleted; deactivate it instead. Deleting an eligible medicine also removes its packages and unused stock.
- **Master data:** Edit or delete from **Administration → Master data** where allowed. Items already in use may need to be deactivated instead.

## Storage and backups

When running from source without `DATABASE_URL`, the desk uses a local PGlite database in `.pglite/` under the repository root by default. Set `DATABASE_URL` to use PostgreSQL instead. Database migrations are applied when the application opens the database.

Use **Administration → Backup** to create and verify backups. For source installations, backup files are stored in `data/backups/` by default. Restoring replaces the live hospital record and requires the `RESTORE HMS` confirmation; the desk first writes a safety backup. Installer storage locations may differ.

Database files, backups, and configuration may contain patient data or credentials. Restrict access, keep backup copies in a secure separate location, and do not commit `.pglite/`, `data/backups/`, `.env.local`, or tunnel credentials to version control.

## Configuration for source installations

All integrations are optional. For application settings when running from source, copy `.env.example` to `.env.local` and fill in only what you need. Installer users can check **Settings** and **Help** in the desk for available integrations.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string; leave empty for local PGlite. |
| `OPENWA_BASE_URL`, `OPENWA_API_KEY`, `OPENWA_SESSION_ID` | Optional OpenWA connection for WhatsApp messages. OpenWA can also be configured in Settings. |
| `RESEND_API_KEY`, `RESEND_FROM` | Optional Resend configuration for email. |
| `GMAIL_SMTP_USER`, `GMAIL_SMTP_APP_PASSWORD` | Optional Gmail SMTP fallback when Resend is unset or fails. |

The following runtime options can be set in the shell environment before starting the desk:

| Variable | Default | Purpose |
| --- | --- | --- |
| `DESK_PORT` | `4332` | HTTP desk port. |
| `DESK_HTTPS_PORT` | `4443` | Local HTTPS desk port. |
| `PUBLIC_GATEWAY_PORT` | `4477` | Local website gateway port. |
| `AIPF_DATA_DIR` | `.pglite` | Local database and website-link configuration directory. |
| `AIPF_BACKUP_DIR` | `data/backups` | Backup directory. |
| `CLOUDFLARED_PATH` | — | Path to an existing `cloudflared` executable. |

Next.js loads `.env.local` for the application, but the launcher and standalone scripts do not load it themselves. Set runtime options in the shell so all processes see them. In particular, set `DATABASE_URL` in the shell when running `npm run migrate`.

## Connect a hospital website

When the desk starts, it attempts to open a Cloudflare tunnel for a limited public website API. When running from source, if no `cloudflared` executable is configured, the desk attempts to download one into `.tools/`. The connection requires internet access; if it fails, the desk can still run locally. The current link and connection guide are in **Help**.

- **Without a domain:** The desk uses a temporary `trycloudflare.com` link, which can change when the system restarts.
- **With a domain:** Use **Settings → Website guide** or **Help** to connect a domain already active on Cloudflare. The API token needs Zone Read, DNS Edit, and Cloudflare Tunnel Edit permissions. A domain such as `hospital.com` becomes `https://api.hospital.com`.

A permanent address stays the same, but both permanent and temporary links are available only while the desk and tunnel are running.

The website gateway exposes these endpoints relative to the link shown in Help:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/doctors` | Return active doctor names as `data.items`, a list of `{ name }` objects. |
| `POST` | `/enquiries` | Submit `name`, `phone`, and `consent: true`, with an optional `question`, `email`, and `department`. |
| `POST` | `/contact` | Submit `name`, `phone`, `message`, and `consent: true`. |

Send POST requests as JSON with `Content-Type: application/json`. Both forms require a name of at least two characters and a valid 10-digit Indian mobile number, optionally prefixed with `91`. A contact message must contain at least eight characters. An enquiry is not an appointment: reception must contact the person and confirm the visit. The website gateway does not expose the staff desk, bills, or patient records.

## Source commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start the development desk and website-link supervisor. |
| `npm run build` | Build the production application and run the PostgreSQL migration script. |
| `npm start` | Start the production desk after building. |
| `npm run lint` | Run ESLint. |
| `npm run migrate` | Apply pending PostgreSQL migrations when `DATABASE_URL` is set; otherwise, this command does nothing. |

## Help and support

The desk's **Help** page contains training, the website connection guide, support, and About information. For assistance, visit [aynam.in](https://aynam.in); do not send patient records when requesting support.

The desk footer links to aynam.in: **Made with ❤️ by Aynam · Free for society.**
