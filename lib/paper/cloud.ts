import type { SupabaseClient } from "@supabase/supabase-js";
import { CLOUD_CONFIGURED, paperStore } from "./store";
import { createSupabaseRepo } from "./supabaseRepo";

// ---------------------------------------------------------------------------
// Sign-in (Supabase Auth, passwordless email) and wiring between the auth
// session and the paper-account store. Client-side only.
//
// The Supabase library is imported dynamically, so when cloud sync isn't
// configured (no env vars) none of it is downloaded.
// ---------------------------------------------------------------------------

let clientPromise: Promise<SupabaseClient> | null = null;

function getClient(): Promise<SupabaseClient> {
  clientPromise ??= import("@supabase/supabase-js").then(({ createClient }) =>
    // NEXT_PUBLIC_* must be referenced literally so Next can inline them.
    createClient(process.env.NEXT_PUBLIC_SUPABASE_URL as string, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string, {
      auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  );
  return clientPromise;
}

/** After a magic-link sign-in, remove the one-time auth params from the address bar. */
function stripAuthParams() {
  const { search, hash, pathname } = window.location;
  if (/[?&](code|error|error_code)=/.test(search) || /access_token=|error=/.test(hash)) {
    window.history.replaceState(null, "", pathname);
  }
}

let started = false;

/** Start listening for the auth session (idempotent). No-op when cloud sync isn't configured. */
export async function initCloud() {
  if (!CLOUD_CONFIGURED || started) return;
  started = true;
  const client = await getClient();
  client.auth.onAuthStateChange((_event, session) => {
    // Supabase warns against awaiting its own calls inside this callback (it can deadlock), so defer.
    setTimeout(() => {
      if (session?.user) {
        void paperStore.attachCloud(createSupabaseRepo(client, session.user.id), { id: session.user.id, email: session.user.email ?? null });
        stripAuthParams();
      } else {
        paperStore.detachCloud();
      }
    }, 0);
  });
}

/** Email the user a sign-in code/link. Returns an error message, or null on success. */
export async function requestEmailCode(email: string): Promise<string | null> {
  if (!CLOUD_CONFIGURED) return "Cloud sync is not configured.";
  const client = await getClient();
  const { error } = await client.auth.signInWithOtp({
    email: email.trim(),
    options: { emailRedirectTo: window.location.origin, shouldCreateUser: true },
  });
  return error ? error.message : null;
}

/** Finish sign-in with the code from the email (works even if the email is opened on another device). */
export async function verifyEmailCode(email: string, token: string): Promise<string | null> {
  const client = await getClient();
  const { error } = await client.auth.verifyOtp({ email: email.trim(), token: token.trim(), type: "email" });
  return error ? error.message : null;
}

export async function signOutCloud(): Promise<void> {
  await paperStore.flushCloud(); // don't lose changes that haven't been saved yet
  const client = await getClient();
  await client.auth.signOut();
  paperStore.detachCloud(); // in case the auth event is slow
}
