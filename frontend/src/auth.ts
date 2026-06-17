import {
  CognitoUserPool,
  CognitoUser,
  AuthenticationDetails,
  CognitoUserSession,
  type IAuthenticationCallback,
} from "amazon-cognito-identity-js";
import { config } from "./config";

const TOTP_ISSUER = "Dosekit";
const TOTP_DEVICE_NAME = "Dosekit authenticator";

type ChallengeBase = {
  username: string;
  cancel: () => void;
};

export type SoftwareTokenMfaChallenge = ChallengeBase & {
  status: "softwareTokenMfaRequired";
  confirmCode: (code: string) => Promise<CognitoUserSession>;
};

export type MfaSetupChallenge = ChallengeBase & {
  status: "mfaSetupRequired";
  secretCode: string;
  otpauthUri: string;
  confirmCode: (code: string) => Promise<CognitoUserSession>;
};

export type AuthChallenge = SoftwareTokenMfaChallenge | MfaSetupChallenge;

export type SignInResult = { status: "signedIn"; session: CognitoUserSession } | AuthChallenge;

const getUserPool = () => {
  if (!config.cognitoUserPoolId || !config.cognitoClientId) {
    throw new Error("Missing Cognito configuration");
  }
  return new CognitoUserPool({
    UserPoolId: config.cognitoUserPoolId,
    ClientId: config.cognitoClientId,
  });
};

const getCurrentUser = () => {
  try {
    return getUserPool().getCurrentUser();
  } catch {
    return null;
  }
};

export const buildTotpSetupUri = (username: string, secretCode: string) => {
  const accountName = username.trim() || "user";
  const label = `${encodeURIComponent(TOTP_ISSUER)}:${encodeURIComponent(accountName)}`;
  const params = new URLSearchParams({
    secret: secretCode.replace(/\s+/g, ""),
    issuer: TOTP_ISSUER,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });
  return `otpauth://totp/${label}?${params.toString()}`;
};

const unsupportedChallenge = (challengeName: string) =>
  new Error(`${challengeName} is not supported by Dosekit sign-in.`);

const confirmSoftwareTokenMfa = (user: CognitoUser, code: string): Promise<CognitoUserSession> =>
  new Promise((resolve, reject) => {
    user.sendMFACode(
      code,
      {
        onSuccess: (session) => resolve(session),
        onFailure: (error) => reject(error),
      },
      "SOFTWARE_TOKEN_MFA"
    );
  });

const confirmSoftwareTokenSetup = (user: CognitoUser, code: string): Promise<CognitoUserSession> =>
  new Promise((resolve, reject) => {
    user.verifySoftwareToken(code, TOTP_DEVICE_NAME, {
      onSuccess: (session) => resolve(session),
      onFailure: (error) => reject(error),
    });
  });

const associateSoftwareToken = (user: CognitoUser, username: string): Promise<MfaSetupChallenge> =>
  new Promise((resolve, reject) => {
    user.associateSoftwareToken({
      associateSecretCode: (secretCode) =>
        resolve({
          status: "mfaSetupRequired",
          username,
          secretCode,
          otpauthUri: buildTotpSetupUri(username, secretCode),
          confirmCode: (code) => confirmSoftwareTokenSetup(user, code),
          cancel: () => user.signOut(),
        }),
      onFailure: (error) => reject(error),
    });
  });

export const signIn = (username: string, password: string): Promise<SignInResult> => {
  const authenticationDetails = new AuthenticationDetails({
    Username: username,
    Password: password,
  });

  const user = new CognitoUser({
    Username: username,
    Pool: getUserPool(),
  });

  return new Promise((resolve, reject) => {
    const callbacks: IAuthenticationCallback = {
      onSuccess: (session) => resolve({ status: "signedIn", session }),
      onFailure: (error) => reject(error),
      totpRequired: () =>
        resolve({
          status: "softwareTokenMfaRequired",
          username,
          confirmCode: (code) => confirmSoftwareTokenMfa(user, code),
          cancel: () => user.signOut(),
        }),
      mfaSetup: () => {
        associateSoftwareToken(user, username).then(resolve).catch(reject);
      },
      selectMFAType: () => {
        user.sendMFASelectionAnswer("SOFTWARE_TOKEN_MFA", callbacks);
      },
      mfaRequired: (challengeName) => reject(unsupportedChallenge(challengeName)),
      customChallenge: () => reject(unsupportedChallenge("CUSTOM_CHALLENGE")),
      newPasswordRequired: () => reject(unsupportedChallenge("NEW_PASSWORD_REQUIRED")),
    };

    user.authenticateUser(authenticationDetails, {
      ...callbacks,
    });
  });
};

export const signOut = () => {
  const user = getCurrentUser();
  user?.signOut();
};

export const getSession = (): Promise<CognitoUserSession | null> => {
  const user = getCurrentUser();
  if (!user) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    user.getSession((error: Error | null, session: CognitoUserSession | null) => {
      if (error || !session) {
        resolve(null);
        return;
      }
      resolve(session);
    });
  });
};

export const getToken = async (): Promise<string | null> => {
  const session = await getSession();
  return session?.getIdToken().getJwtToken() ?? null;
};
