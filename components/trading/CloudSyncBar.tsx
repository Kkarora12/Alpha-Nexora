"use client";

import { useState } from "react";
import clsx from "clsx";
import { Cloud, CloudOff, Loader2 } from "lucide-react";
import { usePaper } from "@/lib/paper/usePaper";
import { requestEmailCode, verifyEmailCode, signOutCloud } from "@/lib/paper/cloud";

type Step = "idle" | "email" | "code";

const btn = "rounded-sm border border-line/40 px-2.5 py-1 text-[11.5px] text-dim hover:border-buy/40 hover:text-ink disabled:opacity-50";
const input = "rounded-sm border border-line/30 bg-panel2 px-3 py-1.5 font-mono text-[13px] text-ink outline-none focus:border-buy/50";

/** Sign-in + sync status for the paper account (passwordless email via Supabase). */
export default function CloudSyncBar() {
  const { cloud } = usePaper();
  const [step, setStep] = useState<Step>("idle");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!cloud.configured) {
    return <p className="mt-3 text-[11.5px] text-dim">Saved in this browser only. (Cloud sync isn&apos;t set up for this deployment.)</p>;
  }

  async function send() {
    setError(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Enter a valid email address.");
    setBusy(true);
    const err = await requestEmailCode(email);
    setBusy(false);
    if (err) return setError(err);
    setStep("code");
  }

  async function verify() {
    setError(null);
    if (code.trim().length < 6) return setError("Enter the code from the email.");
    setBusy(true);
    const err = await verifyEmailCode(email, code);
    setBusy(false);
    if (err) return setError(err);
    setStep("idle");
    setCode("");
  }

  async function signOut() {
    setBusy(true);
    await signOutCloud();
    setBusy(false);
  }

  if (cloud.email) {
    const loading = !cloud.ready;
    const label =
      cloud.status === "offline" ? "Offline — changes are kept on this device and will sync when you're back online"
      : cloud.status === "error" ? (cloud.message ?? "Sync problem")
      : loading ? "Loading your cloud account…"
      : cloud.status === "syncing" ? "Saving…"
      : "Synced across your devices";
    return (
      <div className="mt-3 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2.5 text-[12px]">
          <span className={clsx("inline-flex items-center gap-1.5", cloud.status === "offline" || cloud.status === "error" ? "text-watch" : "text-buy")}>
            {cloud.status === "offline" ? <CloudOff size={14} /> : cloud.status === "syncing" ? <Loader2 size={14} className="animate-spin" /> : <Cloud size={14} />}
            {label}
          </span>
          <span className="text-dim">· {cloud.email}</span>
          <button className={btn} onClick={signOut} disabled={busy}>Sign out</button>
        </div>
        {cloud.notice && <p className="text-[11.5px] text-dim">{cloud.notice}</p>}
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-2">
      {step === "idle" && (
        <div className="flex flex-wrap items-center gap-2.5 text-[12px] text-dim">
          <span className="inline-flex items-center gap-1.5"><CloudOff size={14} /> Saved on this device only.</span>
          <button className={clsx(btn, "border-buy/40 text-buy")} onClick={() => setStep("email")}>Sign in to sync across devices</button>
        </div>
      )}

      {step === "email" && (
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor="sync-email" className="font-mono text-[10.5px] uppercase tracking-widest text-dim">Email</label>
            <input
              id="sync-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && send()}
              placeholder="you@example.com"
              className={clsx(input, "mt-1 block w-64")}
            />
          </div>
          <button className={btn} onClick={send} disabled={busy}>{busy ? "Sending…" : "Email me a sign-in code"}</button>
          <button className={btn} onClick={() => { setStep("idle"); setError(null); }}>Cancel</button>
        </div>
      )}

      {step === "code" && (
        <div className="space-y-2">
          <p className="text-[12px] text-dim">
            We emailed <span className="text-ink">{email}</span>. Enter the code from the email, or open the link in it on this device.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="sync-code" className="font-mono text-[10.5px] uppercase tracking-widest text-dim">Code</label>
              <input
                id="sync-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\s/g, ""))}
                onKeyDown={(e) => e.key === "Enter" && verify()}
                maxLength={10}
                className={clsx(input, "mt-1 block w-40 tracking-[0.3em]")}
              />
            </div>
            <button className={btn} onClick={verify} disabled={busy}>{busy ? "Checking…" : "Sign in"}</button>
            <button className={btn} onClick={() => { setStep("email"); setCode(""); setError(null); }}>Use a different email</button>
          </div>
        </div>
      )}

      {error && <p role="alert" className="text-[12px] text-sell">{error}</p>}
    </div>
  );
}
