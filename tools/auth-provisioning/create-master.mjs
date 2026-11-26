import { createInterface } from "node:readline";
import { stdin, stdout } from "node:process";
import { initializeApp, applicationDefault } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const PROJECT_ID = "brewmap-next";
const CONFIRMATION = "CREATE BREWMAP MASTER";

function ask(question) {
  const rl = createInterface({ input: stdin, output: stdout });
  return new Promise((resolve) => rl.question(question, (answer) => {
    rl.close();
    resolve(answer.trim());
  }));
}

function askHidden(question) {
  return new Promise((resolve, reject) => {
    if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
      reject(new Error("Hidden password input requires an interactive terminal."));
      return;
    }

    stdout.write(question);
    let value = "";
    const onData = (chunk) => {
      for (const char of chunk.toString("utf8")) {
        if (char === "\u0003") {
          cleanup();
          reject(new Error("Cancelled."));
          return;
        }
        if (char === "\r" || char === "\n") {
          cleanup();
          stdout.write("\n");
          resolve(value);
          return;
        }
        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
        } else if (char >= " ") {
          value += char;
        }
      }
    };
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
    };
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function main() {
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    throw new Error("GOOGLE_APPLICATION_CREDENTIALS is not set. Point it to a service-account JSON file stored outside this repository.");
  }

  const app = initializeApp({
    credential: applicationDefault(),
    projectId: PROJECT_ID
  });
  const auth = getAuth(app);

  const existing = await auth.listUsers(2);
  if (existing.users.length !== 0) {
    throw new Error(
      `Initial provisioning stopped: Authentication already contains ${existing.users.length} or more user(s). Do not create a second Master account with this one-time script.`
    );
  }

  stdout.write("BrewMap Next initial Master account provisioning\n");
  stdout.write(`Target Firebase project: ${PROJECT_ID}\n`);
  const email = await ask("Master administrator email: ");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("The email address format is invalid.");
  }

  const password = await askHidden("Initial password (input hidden): ");
  if (password.length < 6) {
    throw new Error("Password must contain at least 6 characters.");
  }
  const confirmation = await askHidden("Confirm initial password: ");
  if (password !== confirmation) {
    throw new Error("The two password entries do not match.");
  }

  const phrase = await ask(`Type exactly "${CONFIRMATION}" to create the account: `);
  if (phrase !== CONFIRMATION) {
    throw new Error("Confirmation phrase did not match. No account was created.");
  }

  const user = await auth.createUser({
    email,
    password,
    emailVerified: false,
    disabled: false,
    displayName: "BrewMap Master"
  });

  stdout.write("\nMaster Firebase Authentication account created.\n");
  stdout.write(`Project: ${PROJECT_ID}\nUID: ${user.uid}\nEmail: ${user.email}\n`);
  stdout.write("Important: this creates Authentication identity only. It does NOT grant application Master authorization or create IdentityCrosswalk/Firestore records.\n");
  stdout.write("After securely recording the UID, revoke the temporary service-account key and remove its IAM role.\n");
}

main().catch((error) => {
  console.error("\nProvisioning failed:", error.message);
  process.exitCode = 1;
});
