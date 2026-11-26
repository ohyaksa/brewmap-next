# BrewMap Next — one-time Master account provisioning

This is a local, trusted-operator tool. It is not a browser feature and must never be deployed to Hosting.

## Safety boundaries

- Target project is hard-coded as `brewmap-next`.
- The script refuses to run if Firebase Authentication already contains any user.
- Password input is hidden and is never written to logs.
- A typed confirmation phrase is required.
- The script creates one Firebase Authentication identity only.
- It does NOT grant app-level Master authorization, set Custom Claims, create Firestore documents, or create IdentityCrosswalk.
- Never commit a service-account key, password, token, or credential file.

## Requirements

- Node.js 22 or later.
- A dedicated Google Cloud service account with the Firebase Authentication Admin role (`roles/firebaseauth.admin`) temporarily granted on project `brewmap-next`.
- Its JSON key stored outside this repository.

The predefined Firebase Authentication Admin role is broader than the single create-user operation. Use it only for the short provisioning window, then revoke the role and delete the downloaded key. Do not grant Owner or Editor.

## Run on Windows PowerShell

From the repository root:

```powershell
node --version
npm install --prefix tools/auth-provisioning
$env:GOOGLE_APPLICATION_CREDENTIALS="C:\Users\YOUR_USER\Downloads\brewmap-next-auth-provisioner.json"
npm --prefix tools/auth-provisioning run create-master
```

Enter the Master email and initial password in the prompts. Password characters are not echoed. Do not paste the password into a command.

After the script succeeds:
1. Record the returned Firebase UID in the approved secure project record (never in a public issue or source file).
2. Remove the temporary IAM role from the provisioning service account.
3. Delete the local service-account JSON key and revoke/delete that key in Google Cloud IAM.
4. Do not treat successful Firebase login as application Master authorization. Authorization and IdentityCrosswalk remain separate implementation work.

If the script stops because Authentication already contains a user, do not edit the guard or delete users to force it through. Inspect the existing account list through the authorized administrator process.
