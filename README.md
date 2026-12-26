# Hospital Management System

Hospital Management System is the universal hospital desk developed by Aynam.

It is separate from AIPF DBMS and the AIPF website.

```bash
npm install
npm run dev
```

The desk opens at `http://127.0.0.1:4332/desk`. On the first start, create the core admin account, or install it with `Aynam - Hospital Management System` Setup.

Patients can be edited or deleted from the patient list and the patient record. An OPD visit can be edited or deleted from the Encounters tab and from Appointments. A medicine can be updated or deleted from Inventory, Medicines. A patient with a payment, a dispensed medicine, or a current admission cannot be deleted. An unpaid visit can be deleted. A medicine already on a prescription or bill can be deactivated, and it cannot be deleted. Master data already has Edit and Delete. Setup asks for the hospital name, address, phone, landline, logo, and the first admin account. The logo can be a PNG or JPEG between 64 and 2048 pixels on each side. The uploaded logo is used in the sidebar, the top bar, the desktop shortcut, the Start menu shortcut, and the installed-app icon. If the logo is replaced later from Hospital branding, those shortcuts update to the new logo.

Bills, receipts, and patient messages use the hospital name, address, and phone saved by the admin.

The desk footer says Made with ❤️ by Aynam · Free for society, and opens https://aynam.in. Help and support, and About, are on the Help page.

When the desk starts, it also starts a Cloudflare website link. That link returns doctor names and receives enquiry questions and contact details. It closes when the desk stops. If the hospital has a domain on Cloudflare, Setup or Help can connect that domain and create a permanent API address such as `https://api.hospital.com`. Without a domain, the system uses a temporary link. The connection guide is in Help.
