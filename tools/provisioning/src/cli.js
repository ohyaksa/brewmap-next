#!/usr/bin/env node
import { normalizeUserId, createVirtualEmailAlias, createProvisioningRequestId } from "./identity.js";

const args = new Set(process.argv.slice(2));

if (args.has("--execute")) {
  console.error("EXECUTION_DISABLED: live Firebase/Auth/Firestore provisioning is not enabled in this slice.");
  process.exitCode = 2;
} else if (!args.has("--plan")) {
  console.log("Usage: npm run plan -- --plan --user-id <ID>");
  console.log("Live execution is intentionally disabled.");
} else {
  const idIndex = process.argv.indexOf("--user-id");
  const rawUserId = idIndex >= 0 ? process.argv[idIndex + 1] : undefined;

  try {
    const normalizedUserId = normalizeUserId(rawUserId);
    const domain = process.env.BREWMAP_AUTH_ALIAS_DOMAIN;
    const alias = createVirtualEmailAlias(normalizedUserId, domain);
    console.log(JSON.stringify({
      mode: "PLAN_ONLY",
      requestId: createProvisioningRequestId(),
      normalizedUserId,
      virtualEmailAlias: alias,
      note: "No Firebase service was initialized. No account or Firestore data was changed."
    }, null, 2));
  } catch (error) {
    console.error("PLAN_REJECTED: " + error.message);
    process.exitCode = 1;
  }
}
