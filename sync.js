import { SUPABASE_CONFIG, isSupabaseConfigured } from "./sync-config.js";
import {
  applyOutbox,
  clearMembership,
  loadMembership,
  loadOutbox,
  queueChange,
  queueStatusDiff,
  removeQueuedChange,
  rowsToStatuses,
  saveMembership,
} from "./sync-core.js";

const SUPABASE_BROWSER_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
const BATCH_SIZE = 200;
let libraryPromise;

function loadSupabaseLibrary() {
  if (window.supabase?.createClient) return Promise.resolve(window.supabase);
  if (libraryPromise) return libraryPromise;
  libraryPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SUPABASE_BROWSER_URL;
    script.crossOrigin = "anonymous";
    script.onload = () => window.supabase?.createClient
      ? resolve(window.supabase)
      : reject(new Error("The live-sync library did not initialize."));
    script.onerror = () => reject(new Error("The live-sync library could not load."));
    document.head.append(script);
  });
  return libraryPromise;
}

function chunks(values, size = BATCH_SIZE) {
  const result = [];
  for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size));
  return result;
}

export class VaultSync {
  constructor({ storage, getStatuses, replaceStatuses, onState }) {
    this.storage = storage;
    this.getStatuses = getStatuses;
    this.replaceStatuses = replaceStatuses;
    this.onState = onState;
    this.configured = isSupabaseConfigured();
    this.client = null;
    this.channel = null;
    this.user = null;
    this.membership = loadMembership(storage);
    this.flushing = null;
    this.state = {
      configured: this.configured,
      mode: this.configured ? "loading" : "unconfigured",
      role: this.membership?.role || null,
      email: this.membership?.email || "",
      displayName: this.membership?.displayName || "",
      pending: Object.keys(loadOutbox(storage)).length,
      canEdit: !this.configured || this.membership?.role === "editor",
      message: "",
    };
  }

  emit(patch = {}) {
    this.state = { ...this.state, ...patch };
    this.onState({ ...this.state });
  }

  async initialize() {
    this.emit();
    if (!this.configured) return;

    window.addEventListener("online", () => this.reconnect());
    try {
      const library = await loadSupabaseLibrary();
      this.client = library.createClient(SUPABASE_CONFIG.url.replace(/\/$/, ""), SUPABASE_CONFIG.publishableKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      });
      const { data, error } = await this.client.auth.getSession();
      if (error) throw error;
      if (data.session?.user) await this.connect(data.session.user);
      else this.emit({ mode: "signed-out", role: null, email: "", displayName: "", canEdit: false, message: "Sign in to open the shared collection." });
    } catch (error) {
      this.goOffline(error);
    }
  }

  async signIn(email, password) {
    if (!this.client) throw new Error("Live sync is not ready. Check the connection and reload.");
    this.emit({ mode: "connecting", canEdit: false, message: "Signing in…" });
    const { data, error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) {
      this.emit({ mode: "signed-out", role: null, canEdit: false, message: error.message });
      throw error;
    }
    try {
      await this.connect(data.user);
    } catch (connectError) {
      this.goOffline(connectError);
      throw connectError;
    }
  }

  async signOut() {
    if (this.client) await this.client.auth.signOut();
    this.unsubscribe();
    this.user = null;
    this.membership = null;
    clearMembership(this.storage);
    this.emit({ mode: "signed-out", role: null, email: "", displayName: "", canEdit: false, pending: 0, message: "Signed out. This device is no longer connected to the shared collection." });
  }

  async connect(user) {
    this.emit({ mode: "connecting", email: user.email || "", canEdit: false, message: "Opening the shared collection…" });
    const { data: membership, error: membershipError } = await this.client
      .from("vault_members")
      .select("role, display_name, active")
      .eq("user_id", user.id)
      .maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership?.active || !["editor", "viewer"].includes(membership.role)) {
      this.user = user;
      this.emit({ mode: "denied", role: null, email: user.email || "", displayName: "", canEdit: false, message: "This account has not been granted access to Dylan's collection." });
      return;
    }

    this.user = user;
    this.membership = saveMembership(this.storage, {
      role: membership.role,
      email: user.email || "",
      displayName: membership.display_name || "",
    });

    const { data: rows, error: rowsError } = await this.client
      .from("collection_statuses")
      .select("item_id, status, updated_at");
    if (rowsError) throw rowsError;

    const localStatuses = this.getStatuses();
    let remoteStatuses = rowsToStatuses(rows);
    const outbox = loadOutbox(this.storage);
    if (!rows.length && !Object.keys(outbox).length && Object.keys(localStatuses).length && membership.role === "editor") {
      queueStatusDiff(this.storage, {}, localStatuses);
      remoteStatuses = localStatuses;
    }
    this.replaceStatuses(applyOutbox(remoteStatuses, loadOutbox(this.storage)), "cloud");
    this.subscribe();
    this.emit({
      mode: "live",
      role: membership.role,
      email: user.email || "",
      displayName: membership.display_name || "",
      canEdit: membership.role === "editor",
      pending: Object.keys(loadOutbox(this.storage)).length,
      message: membership.role === "editor" ? "Live changes are shared with everyone who has access." : "Live view access. Changes are disabled for this account.",
    });
    await this.flush();
  }

  subscribe() {
    this.unsubscribe();
    this.channel = this.client
      .channel("dylans-skylander-vault-collection")
      .on("postgres_changes", { event: "*", schema: "public", table: "collection_statuses" }, (payload) => {
        const id = payload.new?.item_id || payload.old?.item_id;
        if (!id) return;
        const next = { ...this.getStatuses() };
        if (payload.eventType === "DELETE") delete next[id];
        else if (["owned", "wanted"].includes(payload.new?.status)) next[id] = payload.new.status;
        this.replaceStatuses(applyOutbox(next, loadOutbox(this.storage)), "realtime");
      })
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") this.goOffline(new Error("The live connection was interrupted."));
      });
  }

  unsubscribe() {
    if (this.channel && this.client) this.client.removeChannel(this.channel);
    this.channel = null;
  }

  recordChange(id, status) {
    if (!this.configured) return;
    if (this.state.role !== "editor") throw new Error("This account does not have edit access.");
    queueChange(this.storage, id, status === "missing" ? null : status);
    this.emit({ mode: navigator.onLine ? "syncing" : "offline", pending: Object.keys(loadOutbox(this.storage)).length, message: navigator.onLine ? "Saving the change for everyone…" : "Offline change saved. It will sync when this device reconnects." });
    this.flush();
  }

  recordStatusDiff(previous, next) {
    if (!this.configured) return;
    if (this.state.role !== "editor") throw new Error("This account does not have edit access.");
    queueStatusDiff(this.storage, previous, next);
    this.emit({ mode: navigator.onLine ? "syncing" : "offline", pending: Object.keys(loadOutbox(this.storage)).length, message: "Saving collection changes for everyone…" });
    this.flush();
  }

  async flush() {
    if (this.flushing) return this.flushing;
    if (!this.client || !this.user || this.state.role !== "editor" || !navigator.onLine) return;
    this.flushing = this.flushNow().finally(() => { this.flushing = null; });
    return this.flushing;
  }

  async flushNow() {
    try {
      const snapshot = loadOutbox(this.storage);
      const upserts = Object.entries(snapshot)
        .filter(([, operation]) => operation.status !== null)
        .map(([item_id, operation]) => ({ item_id, status: operation.status, updated_by: this.user.id }));
      const deletes = Object.entries(snapshot).filter(([, operation]) => operation.status === null);

      for (const batch of chunks(upserts)) {
        const { error } = await this.client.from("collection_statuses").upsert(batch, { onConflict: "item_id" });
        if (error) throw error;
        for (const row of batch) removeQueuedChange(this.storage, row.item_id, snapshot[row.item_id].changedAt);
      }
      for (const batch of chunks(deletes)) {
        const ids = batch.map(([id]) => id);
        const { error } = await this.client.from("collection_statuses").delete().in("item_id", ids);
        if (error) throw error;
        for (const [id, operation] of batch) removeQueuedChange(this.storage, id, operation.changedAt);
      }

      this.emit({ mode: "live", pending: Object.keys(loadOutbox(this.storage)).length, message: "Live changes are shared with everyone who has access." });
    } catch (error) {
      this.goOffline(error);
    }
  }

  async reconnect() {
    if (!this.configured) return;
    try {
      if (!this.client) await this.initialize();
      else if (this.user) {
        this.subscribe();
        await this.flush();
      } else {
        const { data, error } = await this.client.auth.getSession();
        if (error) throw error;
        if (data.session?.user) await this.connect(data.session.user);
      }
    } catch (error) {
      this.goOffline(error);
    }
  }

  goOffline(error) {
    const cached = loadMembership(this.storage);
    this.membership = cached;
    this.emit({
      mode: "offline",
      role: cached?.role || null,
      email: cached?.email || "",
      displayName: cached?.displayName || "",
      canEdit: cached?.role === "editor",
      pending: Object.keys(loadOutbox(this.storage)).length,
      message: cached
        ? "Offline mode. Saved changes will sync when the connection returns."
        : `Live sync is unavailable: ${error?.message || "connection error"}`,
    });
  }
}
