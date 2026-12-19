import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const users = vi.hoisted(() => ({
  signinRedirectCallback: vi.fn(),
  signinRedirect: vi.fn(),
  signinSilent: vi.fn(),
  getUser: vi.fn(),
  removeUser: vi.fn(),
}));

vi.mock("oidc-client-ts", () => ({
  UserManager: class {
    constructor() {
      return users;
    }
  },
  WebStorageStateStore: class {},
}));

vi.mock("./config", () => ({
  config: {
    authIssuer: "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_example",
    authDomain: "auth.example.com",
    cognitoClientId: "client-id",
  },
}));

import { getToken, loadUser, signIn, signOut } from "./auth";

const browserAt = (pathAndQuery: string) => {
  const url = new URL(pathAndQuery, "https://dosekit.example.com");
  const location = {
    origin: url.origin,
    pathname: url.pathname,
    search: url.search,
    assign: vi.fn(),
  };
  const history = { replaceState: vi.fn() };
  vi.stubGlobal("window", { location, history, localStorage: {} });
  return { location, history };
};

describe("managed login", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("finishes the sign-in redirect and returns to the saved path", async () => {
    const { history } = browserAt("/?code=abc&state=xyz");
    const user = { state: "/history?day=2", access_token: "access-token" };
    users.signinRedirectCallback.mockResolvedValue(user);

    await expect(loadUser()).resolves.toBe(user);

    expect(history.replaceState).toHaveBeenCalledWith(null, "", "/history?day=2");
  });

  it("returns to the site root when the saved path leaves the site", async () => {
    const { history } = browserAt("/?code=abc&state=xyz");
    users.signinRedirectCallback.mockResolvedValue({ state: "https://elsewhere.example" });

    await loadUser();

    expect(history.replaceState).toHaveBeenCalledWith(null, "", "/");
  });

  it("renews an expired session through its refresh token", async () => {
    browserAt("/");
    users.getUser.mockResolvedValue({ expired: true, access_token: "old" });
    users.signinSilent.mockResolvedValue({ expired: false, access_token: "renewed" });

    await expect(getToken()).resolves.toBe("renewed");
  });

  it("has no token once renewal fails", async () => {
    browserAt("/");
    users.getUser.mockResolvedValue({ expired: true, access_token: "old" });
    users.signinSilent.mockRejectedValue(new Error("invalid_grant"));

    await expect(getToken()).resolves.toBeNull();
  });

  it("keeps the current path in the sign-in state", async () => {
    browserAt("/setup?tab=brands");

    await signIn();

    expect(users.signinRedirect).toHaveBeenCalledWith({ state: "/setup?tab=brands" });
  });

  it("signs out of the managed login session", async () => {
    const { location } = browserAt("/history");

    await signOut();

    expect(users.removeUser).toHaveBeenCalled();
    const logout = new URL(location.assign.mock.calls[0][0] as string);
    expect(logout.origin).toBe("https://auth.example.com");
    expect(logout.pathname).toBe("/logout");
    expect(logout.searchParams.get("client_id")).toBe("client-id");
    expect(logout.searchParams.get("logout_uri")).toBe("https://dosekit.example.com/");
  });
});
