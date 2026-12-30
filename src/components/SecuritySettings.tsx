import React, { useEffect, useState } from "react";
import { Fingerprint, Plus, Trash2 } from "lucide-react";
import FieldLabel, { fieldProps, NoteOrError } from "./FieldLabel";
import Reveal from "./Reveal";
import { SettingsGroup, SettingsRow } from "./SettingsGroup";
import { confirmForPasskey, signedInRecently, signOutEverywhere, usesPassword } from "../services/account";
import { addPasskey, listPasskeys, passkeysSupported, removePasskey, type Passkey } from "../services/passkeys";

const day = (ms: number) =>
  new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");

interface Props {
  // Back from the Google sign-in that adding a passkey asked for.
  confirmed?: boolean;
}

// Settings > Security: passkeys, and signing out every device.
const SecuritySettings: React.FC<Props> = ({ confirmed = false }) => {
  const supported = passkeysSupported();
  // Null until the list has loaded.
  const [passkeys, setPasskeys] = useState<Passkey[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ in: "passkeys" | "devices"; text: string } | null>(null);
  const [askPassword, setAskPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const [askSignOut, setAskSignOut] = useState(false);

  useEffect(() => {
    let gone = false;
    listPasskeys()
      .then((list) => !gone && setPasskeys(list))
      .catch((e: unknown) => {
        if (gone) return;
        setPasskeys([]);
        setError({ in: "passkeys", text: messageOf(e) });
      });
    return () => {
      gone = true;
    };
  }, []);

  const run = async (what: string, job: () => Promise<void>) => {
    if (busy) return;
    setBusy(what);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError({ in: what === "signout" ? "devices" : "passkeys", text: messageOf(e) });
    } finally {
      setBusy(null);
    }
  };

  const add = () => {
    if (askPassword && !password) {
      setError({ in: "passkeys", text: "Enter your password" });
      document.getElementById("passkey-password")?.focus();
      return;
    }
    return run("add", async () => {
      if (usesPassword() && !askPassword && !(await signedInRecently())) {
        setAskPassword(true);
        return;
      }
      if ((await confirmForPasskey(password)) === "redirecting") return;
      setAskPassword(false);
      setPassword("");
      const added = await addPasskey();
      if (added) setPasskeys((list) => [...(list ?? []), added]);
    });
  };

  const remove = (id: string) =>
    run(id, async () => {
      await removePasskey(id);
      setPasskeys((list) => (list ?? []).filter((p) => p.id !== id));
      setRemoving(null);
    });

  const errorIn = (section: "passkeys" | "devices") => (error?.in === section ? error.text : undefined);
  const passwordError = askPassword ? errorIn("passkeys") : undefined;

  return (
    <>
      <SettingsGroup
        title="Passkeys"
        note={
          <NoteOrError error={askPassword ? null : errorIn("passkeys")}>
            {!supported ? (
              "This browser doesn't support passkeys."
            ) : confirmed ? (
              "Thanks, that's confirmed. You can add the passkey now."
            ) : (
              <>
                Sign in with your fingerprint, face or device PIN. It stays on your device; OPlanner never receives it.
                {!usesPassword() && " Google may ask you to sign in again first."}
              </>
            )}
          </NoteOrError>
        }
      >
        {passkeys?.map((p) => (
          <SettingsRow
            key={p.id}
            icon={<Fingerprint size={20} className="stg-row-icon" aria-hidden />}
            title={p.name}
            sub={p.lastUsedAt ? `Last used ${day(p.lastUsedAt)}` : `Added ${day(p.createdAt)}`}
          >
            {removing === p.id ? (
              <span className="stg-actions">
                <button type="button" className="stg-btn" onClick={() => setRemoving(null)} disabled={!!busy}>
                  Cancel
                </button>
                <button type="button" className="stg-btn is-danger" onClick={() => void remove(p.id)} disabled={!!busy}>
                  {busy === p.id ? "Removing…" : "Remove"}
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="stg-icon-btn"
                onClick={() => setRemoving(p.id)}
                aria-label={`Remove the ${p.name} passkey added ${day(p.createdAt)}`}
                title="Remove"
              >
                <Trash2 size={15} />
              </button>
            )}
          </SettingsRow>
        ))}
        <Reveal show={askPassword}>
          <div className="stg-password">
            <FieldLabel htmlFor="passkey-password" error={passwordError}>Password</FieldLabel>
            <input
              {...fieldProps("passkey-password", passwordError)}
              type="password"
              autoComplete="current-password"
              placeholder="To confirm it's you"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") void add();
              }}
            />
          </div>
        </Reveal>
        <button
          type="button"
          className="stg-row stg-row-btn"
          onClick={() => void add()}
          disabled={!supported || !!busy || !passkeys}
        >
          <Plus size={17} strokeWidth={2.4} aria-hidden />
          {busy === "add" ? "Waiting for your device…" : "Add a passkey"}
        </button>
      </SettingsGroup>

      <SettingsGroup
        title="Signed-in devices"
        note={
          <NoteOrError error={errorIn("devices")}>
            Other devices can take up to an hour. If you lost one, remove its passkey too. A device that hasn't opened
            OPlanner for 90 days signs out by itself.
          </NoteOrError>
        }
      >
        <SettingsRow title="Sign out everywhere" sub={askSignOut ? "You'll need to sign in again here" : "Every device, including this one"}>
          {askSignOut ? (
            <span className="stg-actions">
              <button type="button" className="stg-btn" onClick={() => setAskSignOut(false)} disabled={!!busy}>
                Cancel
              </button>
              <button
                type="button"
                className="stg-btn is-danger"
                onClick={() => void run("signout", signOutEverywhere)}
                disabled={!!busy}
              >
                {busy === "signout" ? "Signing out…" : "Sign out"}
              </button>
            </span>
          ) : (
            <button type="button" className="stg-btn" onClick={() => setAskSignOut(true)} disabled={!!busy}>
              Sign out…
            </button>
          )}
        </SettingsRow>
      </SettingsGroup>
    </>
  );
};

export default SecuritySettings;
