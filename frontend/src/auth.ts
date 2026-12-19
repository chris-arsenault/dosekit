import { UserManager, WebStorageStateStore, type User } from "oidc-client-ts";
import { config } from "./config";

// Sign-in runs on the shared Ahara pool's managed login pages, so one sign-in
// (and its MFA) covers every Ahara app. The API's ALB rule validates the access
// token against the pool's issuer, JWKS, and `ahara_apps` claim.

let manager: UserManager | undefined;

const siteRoot = () => `${window.location.origin}/`;

const userManager = () => {
  if (!config.authIssuer || !config.authDomain || !config.cognitoClientId) {
    throw new Error("Missing sign-in configuration");
  }
  manager ??= new UserManager({
    authority: config.authIssuer,
    client_id: config.cognitoClientId,
    redirect_uri: siteRoot(),
    response_type: "code",
    scope: "openid email profile",
    userStore: new WebStorageStateStore({ store: window.localStorage }),
    automaticSilentRenew: true,
  });
  return manager;
};

const isSignInCallback = () => {
  const params = new URLSearchParams(window.location.search);
  return params.has("code") && params.has("state");
};

// Returns the stored user, renewing it through its refresh token when it has
// expired.
const currentUser = async (): Promise<User | null> => {
  const users = userManager();
  const user = await users.getUser();
  if (!user || !user.expired) return user;
  return users.signinSilent().catch(() => null);
};

// Finishes a redirect back from the sign-in page, then returns the signed-in
// user.
export const loadUser = async (): Promise<User | null> => {
  if (isSignInCallback()) {
    const user = await userManager().signinRedirectCallback();
    const returnTo =
      typeof user.state === "string" && user.state.startsWith("/") ? user.state : "/";
    window.history.replaceState(null, "", returnTo);
    return user;
  }
  return currentUser();
};

export const signIn = () =>
  userManager().signinRedirect({
    state: `${window.location.pathname}${window.location.search}`,
  });

export const signOut = async () => {
  await userManager().removeUser();
  const logout = new URL(`https://${config.authDomain}/logout`);
  logout.searchParams.set("client_id", config.cognitoClientId);
  logout.searchParams.set("logout_uri", siteRoot());
  window.location.assign(logout.toString());
};

export const onUserChanged = (listener: (user: User | null) => void) => {
  const users = userManager();
  const loaded = (user: User) => listener(user);
  const removed = () => listener(null);
  users.events.addUserLoaded(loaded);
  users.events.addUserUnloaded(removed);
  users.events.addSilentRenewError(removed);
  return () => {
    users.events.removeUserLoaded(loaded);
    users.events.removeUserUnloaded(removed);
    users.events.removeSilentRenewError(removed);
  };
};

// The API receives the access token so the ALB can verify `ahara_apps`.
export const getToken = async (): Promise<string | null> => {
  const user = await currentUser();
  return user?.access_token ?? null;
};
