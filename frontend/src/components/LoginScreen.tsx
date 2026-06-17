import { useCallback, useState, type FormEvent, type ReactNode } from "react";
import type { CognitoUserSession } from "amazon-cognito-identity-js";
import { signIn, type AuthChallenge } from "../auth";
import { displayName } from "../data/helpers";
import styles from "../App.module.css";
import shared from "../styles/shared.module.css";

type LoginScreenProps = {
  onSignIn: (token: string, username: string) => void;
};

type CredentialsFormProps = {
  pending: boolean;
  errorMessage: string;
  onSubmit: (username: string, password: string) => Promise<void>;
};

type TotpCodeFormProps = {
  title: string;
  submitLabel: string;
  pending: boolean;
  errorMessage: string;
  children?: ReactNode;
  onSubmit: (code: string) => Promise<void>;
  onCancel: () => void;
};

const errorMessageFor = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const normalizeCode = (code: FormDataEntryValue | null) => String(code ?? "").replace(/\s+/g, "");

const formatSecretCode = (secretCode: string) =>
  secretCode
    .replace(/\s+/g, "")
    .replace(/(.{4})/g, "$1 ")
    .trim();

const finishSignIn = (
  session: CognitoUserSession,
  fallbackUsername: string,
  onSignIn: LoginScreenProps["onSignIn"]
) => {
  const payload = session.getIdToken().payload as Record<string, unknown>;
  onSignIn(session.getIdToken().getJwtToken(), displayName(payload) || fallbackUsername);
};

export default function LoginScreen({ onSignIn }: LoginScreenProps) {
  const [challenge, setChallenge] = useState<AuthChallenge | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [pending, setPending] = useState(false);

  const completeSignIn = useCallback(
    (session: CognitoUserSession, fallbackUsername: string) => {
      finishSignIn(session, fallbackUsername, onSignIn);
    },
    [onSignIn]
  );

  const handleCredentialsSubmit = useCallback(
    async (username: string, password: string) => {
      setPending(true);
      setErrorMessage("");
      try {
        const result = await signIn(username, password);
        if (result.status === "signedIn") {
          completeSignIn(result.session, username);
          return;
        }
        setChallenge(result);
      } catch (error) {
        setErrorMessage(errorMessageFor(error, "Sign in failed"));
      } finally {
        setPending(false);
      }
    },
    [completeSignIn]
  );

  const handleChallengeSubmit = useCallback(
    async (code: string) => {
      if (!challenge) return;
      setPending(true);
      setErrorMessage("");
      try {
        const session = await challenge.confirmCode(code);
        completeSignIn(session, challenge.username);
      } catch (error) {
        setErrorMessage(errorMessageFor(error, "Verification failed"));
      } finally {
        setPending(false);
      }
    },
    [challenge, completeSignIn]
  );

  const handleCancelChallenge = useCallback(() => {
    challenge?.cancel();
    setChallenge(null);
    setErrorMessage("");
  }, [challenge]);

  return (
    <div className={styles.splash}>
      <div className={styles.splashCard}>
        <div className={styles.splashTitle}>dosekit</div>
        {challenge ? (
          <ChallengeForm
            challenge={challenge}
            pending={pending}
            errorMessage={errorMessage}
            onSubmit={handleChallengeSubmit}
            onCancel={handleCancelChallenge}
          />
        ) : (
          <CredentialsForm
            pending={pending}
            errorMessage={errorMessage}
            onSubmit={handleCredentialsSubmit}
          />
        )}
      </div>
    </div>
  );
}

function CredentialsForm({ pending, errorMessage, onSubmit }: CredentialsFormProps) {
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    onSubmit(String(fd.get("username") ?? "").trim(), String(fd.get("password") ?? ""));
  };

  return (
    <form className={styles.loginForm} onSubmit={handleSubmit}>
      <input
        name="username"
        type="text"
        placeholder="Username"
        required
        autoComplete="username"
        disabled={pending}
      />
      <input
        name="password"
        type="password"
        placeholder="Password"
        required
        autoComplete="current-password"
        disabled={pending}
      />
      {errorMessage && <div className={styles.loginError}>{errorMessage}</div>}
      <button type="submit" className={shared.btnPrimary} disabled={pending}>
        {pending ? "Signing in" : "Sign in"}
      </button>
    </form>
  );
}

function ChallengeForm({
  challenge,
  pending,
  errorMessage,
  onSubmit,
  onCancel,
}: {
  challenge: AuthChallenge;
  pending: boolean;
  errorMessage: string;
  onSubmit: (code: string) => Promise<void>;
  onCancel: () => void;
}) {
  if (challenge.status === "mfaSetupRequired") {
    return (
      <TotpCodeForm
        title="Set up authenticator"
        submitLabel="Verify"
        pending={pending}
        errorMessage={errorMessage}
        onSubmit={onSubmit}
        onCancel={onCancel}
      >
        <a className={styles.setupLink} href={challenge.otpauthUri}>
          Open authenticator app
        </a>
        <div className={styles.secretBox}>
          <span>Manual setup key</span>
          <code>{formatSecretCode(challenge.secretCode)}</code>
        </div>
      </TotpCodeForm>
    );
  }

  return (
    <TotpCodeForm
      title="Authenticator code"
      submitLabel="Continue"
      pending={pending}
      errorMessage={errorMessage}
      onSubmit={onSubmit}
      onCancel={onCancel}
    />
  );
}

function TotpCodeForm({
  title,
  submitLabel,
  pending,
  errorMessage,
  children,
  onSubmit,
  onCancel,
}: TotpCodeFormProps) {
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = normalizeCode(new FormData(event.currentTarget).get("code"));
    onSubmit(code);
  };

  return (
    <form className={styles.loginForm} onSubmit={handleSubmit}>
      <div className={styles.challengeHeader}>{title}</div>
      {children}
      <label className={styles.loginLabel}>
        <span>6-digit code</span>
        <input
          name="code"
          type="text"
          inputMode="numeric"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          autoComplete="one-time-code"
          disabled={pending}
        />
      </label>
      {errorMessage && <div className={styles.loginError}>{errorMessage}</div>}
      <div className={styles.loginActions}>
        <button type="button" className={styles.btnSecondary} onClick={onCancel} disabled={pending}>
          Back
        </button>
        <button type="submit" className={shared.btnPrimary} disabled={pending}>
          {pending ? "Checking" : submitLabel}
        </button>
      </div>
    </form>
  );
}
