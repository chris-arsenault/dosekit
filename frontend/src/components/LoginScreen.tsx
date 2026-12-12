import { useState } from "react";
import { signIn } from "../auth";
import styles from "../App.module.css";
import shared from "../styles/shared.module.css";

const errorMessageFor = (error: unknown) =>
  error instanceof Error && error.message ? error.message : "Sign in failed";

export default function LoginScreen() {
  const [errorMessage, setErrorMessage] = useState("");

  const handleSignIn = () => {
    setErrorMessage("");
    signIn().catch((error: unknown) => setErrorMessage(errorMessageFor(error)));
  };

  return (
    <div className={styles.splash}>
      <div className={styles.splashCard}>
        <div className={styles.splashTitle}>dosekit</div>
        <div className={styles.loginForm}>
          {errorMessage && <div className={styles.loginError}>{errorMessage}</div>}
          <button type="button" className={shared.btnPrimary} onClick={handleSignIn}>
            Sign in
          </button>
        </div>
      </div>
    </div>
  );
}
