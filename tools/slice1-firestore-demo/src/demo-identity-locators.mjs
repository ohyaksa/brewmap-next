/**
 * DEMO-ONLY IdentityCrosswalk / USER_ACCOUNT locators.
 * These names and paths are emulator fixtures, not approved Production mappings.
 */
import { collection, doc, query, where } from "firebase/firestore";

export function createDemoIdentityLocators() {
  return Object.freeze({
    crosswalkByAuthUidQuery: ({ db, authUid }) =>
      query(collection(db, "demoIdentityCrosswalk"), where("authUid", "==", authUid)),
    crosswalkByOwnerUserIdQuery: ({ db, ownerUserId }) =>
      query(collection(db, "demoIdentityCrosswalk"), where("ownerUserId", "==", ownerUserId)),
    userAccountByOwnerUserIdDocument: ({ db, ownerUserId }) =>
      doc(db, "demoUserAccounts", ownerUserId)
  });
}

export const demoIdentityMappers = Object.freeze({
  crosswalkFromDocument(snapshot) {
    return { authUid: snapshot.data().authUid, ownerUserId: snapshot.data().ownerUserId };
  },
  userAccountFromDocument(snapshot) {
    const data = snapshot.data();
    return { ownerUserId: data.ownerUserId, lifecycleStatus: data.lifecycleStatus };
  }
});
