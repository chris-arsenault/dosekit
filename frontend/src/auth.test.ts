import { describe, expect, it } from "vitest";
import { buildTotpSetupUri } from "./auth";

describe("buildTotpSetupUri", () => {
  it("uses the Dosekit issuer and standard authenticator app defaults", () => {
    const uri = new URL(buildTotpSetupUri("alice@example.com", "ABCD EFGH"));

    expect(uri.protocol).toBe("otpauth:");
    expect(uri.hostname).toBe("totp");
    expect(decodeURIComponent(uri.pathname)).toBe("/Dosekit:alice@example.com");
    expect(uri.searchParams.get("secret")).toBe("ABCDEFGH");
    expect(uri.searchParams.get("issuer")).toBe("Dosekit");
    expect(uri.searchParams.get("algorithm")).toBe("SHA1");
    expect(uri.searchParams.get("digits")).toBe("6");
    expect(uri.searchParams.get("period")).toBe("30");
  });
});
