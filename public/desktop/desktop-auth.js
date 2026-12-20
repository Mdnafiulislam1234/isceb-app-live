/**
 * Desktop Web Portal Cryptographic Per-Admin Authentication & Role Filter Utilities.
 * Zero hardcoded or prefilled passwords; enforces separate PBKDF2-SHA256 credentials,
 * brute-force lockout, single-use second-admin invite codes, and student-only account switching.
 */

export const ADMIN_AMIRUL_ID = "admin-2";
export const ADMIN_NAFIUL_ID = "admin-1";
export const ORDERED_ADMIN_IDS = [ADMIN_AMIRUL_ID, ADMIN_NAFIUL_ID];
export const DESKTOP_AUTH_STORAGE_KEY = "isceb_desktop_admin_auth_otp_v2";
const LEGACY_DESKTOP_AUTH_KEYS = ["isceb_desktop_admin_auth_v1"];

const PBKDF2_ITERATIONS = 100000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 60 * 1000;
const INVITE_TTL_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // Strictly in-memory max session lifetime; cleared on app/tab exit

export function getStudentSwitcherUsers(users) {
  return (users || []).filter((u) => u && u.role === "STUDENT");
}

export function getOrderedAdmins(users) {
  const map = new Map((users || []).filter((u) => u && u.role === "ADMIN").map((u) => [u.id, u]));
  return ORDERED_ADMIN_IDS.map((id) => map.get(id)).filter(Boolean);
}

export function validateDesktopPasswordStrength(password, adminId) {
  const pw = String(password || "");
  if (pw.length < 8) return "Password must be at least 8 characters long.";
  if (pw.length > 128) return "Password must not exceed 128 characters.";

  const normalized = pw.trim().toLowerCase();
  const digitsOnly = normalized.replace(/[-\s]/g, "");
  const blocked = new Set([
    "scm2026",
    "admin",
    "admin123",
    "password",
    "password123",
    "12345678",
    "isceb",
    "isceb2026",
    "amirul",
    "nafiul",
    "nahin",
    "01715282905",
    "8801715282905",
    "+8801715282905",
    "01740415693",
    "8801740415693",
    "+8801740415693",
    "amirul.islam@isceb.org",
    "www.mdnafiulislam@gmail.com"
  ]);
  if (blocked.has(normalized) || blocked.has(digitsOnly)) {
    return "Choose a stronger private password — legacy passcodes, emails, names, and phone numbers are blocked.";
  }
  if (adminId === ADMIN_AMIRUL_ID && normalized.includes("amirul")) {
    return "Password cannot contain your own name.";
  }
  if (adminId === ADMIN_NAFIUL_ID && (normalized.includes("nafiul") || normalized.includes("nahin"))) {
    return "Password cannot contain your own name.";
  }
  if (!/[A-Z]/.test(pw) || !/[a-z]/.test(pw) || !/[0-9]/.test(pw) || !/[^A-Za-z0-9]/.test(pw)) {
    return "Include uppercase, lowercase, a number, and a special character (e.g. !@#$%).";
  }
  return null;
}

function getCryptoApi() {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw new Error("WebCrypto API (HTTPS or localhost) is required for admin authentication.");
  }
  return c;
}

function randomHex(byteCount) {
  const bytes = new Uint8Array(byteCount);
  getCryptoApi().getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function randomHumanToken(length = 12) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(length);
  getCryptoApi().getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i++) {
    if (i > 0 && i % 4 === 0) out += "-";
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function constantTimeEqualHex(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function pbkdf2Hex(secret, saltHex) {
  const cryptoApi = getCryptoApi();
  const enc = new TextEncoder();
  const saltBytes = new Uint8Array(saltHex.match(/.{1,2}/g).map((h) => parseInt(h, 16)));
  const keyMaterial = await cryptoApi.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const derivedBits = await cryptoApi.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256"
    },
    keyMaterial,
    256
  );
  return Array.from(new Uint8Array(derivedBits), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacSha256Hex(secretHex, payloadText) {
  const cryptoApi = getCryptoApi();
  const keyBytes = new Uint8Array(secretHex.match(/.{1,2}/g).map((h) => parseInt(h, 16)));
  const key = await cryptoApi.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await cryptoApi.subtle.sign("HMAC", key, new TextEncoder().encode(payloadText));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

function adminDisplayName(adminId) {
  if (adminId === ADMIN_AMIRUL_ID) return "Md. Amirul Islam";
  if (adminId === ADMIN_NAFIUL_ID) return "Md. Nafiul Islam Nahin";
  return "Administrator";
}

export function officialAdminEmail(adminId) {
  if (adminId === ADMIN_AMIRUL_ID) return "amirul.islam@isceb.org";
  if (adminId === ADMIN_NAFIUL_ID) return "www.mdnafiulislam@gmail.com";
  return "";
}

export function officialAdminPhoneDisplay(adminId) {
  if (adminId === ADMIN_AMIRUL_ID) return "01715-282905";
  if (adminId === ADMIN_NAFIUL_ID) return "01740-415693";
  return "";
}

export function officialAdminPhoneE164(adminId) {
  if (adminId === ADMIN_AMIRUL_ID) return "+8801715282905";
  if (adminId === ADMIN_NAFIUL_ID) return "+8801740415693";
  return "";
}

export function officialAdminPhoneMaskedHint(adminId) {
  if (adminId === ADMIN_AMIRUL_ID) return "017**-***905";
  if (adminId === ADMIN_NAFIUL_ID) return "017**-***693";
  return "";
}

export function normalizePhoneToE164(rawPhone) {
  const cleaned = String(rawPhone || "").trim().replace(/[\s\-()]/g, "");
  if (!cleaned) return "";
  if (cleaned.startsWith("+880") && cleaned.length === 14) return cleaned;
  if (cleaned.startsWith("880") && cleaned.length === 13) return `+${cleaned}`;
  if (cleaned.startsWith("01") && cleaned.length === 11) return `+88${cleaned}`;
  return cleaned;
}

export function createDesktopAdminAuthStore({ storage = globalThis.localStorage, nowFn = () => Date.now() } = {}) {
  // Purge legacy pre-OTP stored passwords so every admin (including Developer) must onboard via Phone OTP
  try {
    for (const legacyKey of LEGACY_DESKTOP_AUTH_KEYS) {
      if (typeof storage?.removeItem === "function") {
        storage.removeItem(legacyKey);
      } else if (storage?.getItem?.(legacyKey)) {
        storage?.setItem?.(legacyKey, "");
      }
    }
  } catch (_) {}

  // Ephemeral in-memory admin session — never persisted to localStorage so closing/reopening always logs out.
  let inMemorySession = null;

  function readStore() {
    try {
      const raw = storage?.getItem?.(DESKTOP_AUTH_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          return {
            pepper: parsed.pepper || "",
            admins: parsed.admins && typeof parsed.admins === "object" ? parsed.admins : {},
            session: null
          };
        }
      }
    } catch (_) {}
    return { pepper: "", admins: {}, session: null };
  }

  function writeStore(data) {
    try {
      const sanitized = {
        pepper: data?.pepper || "",
        admins: data?.admins && typeof data.admins === "object" ? data.admins : {},
        session: null
      };
      storage?.setItem?.(DESKTOP_AUTH_STORAGE_KEY, JSON.stringify(sanitized));
    } catch (_) {}
  }

  // Immediately purge any previously persisted session left over from older versions.
  try {
    const rawCurrent = storage?.getItem?.(DESKTOP_AUTH_STORAGE_KEY);
    if (rawCurrent) {
      const parsed = JSON.parse(rawCurrent);
      if (parsed && parsed.session) {
        writeStore(parsed);
      }
    }
  } catch (_) {}

  function ensureAdminRecord(store, adminId) {
    if (!store.admins[adminId]) {
      store.admins[adminId] = {
        saltHex: "",
        hashHex: "",
        recoverySaltHex: "",
        recoveryHashHex: "",
        inviteSaltHex: "",
        inviteHashHex: "",
        inviteExpiresAt: 0,
        failedAttempts: 0,
        lockoutUntil: 0,
        version: 0,
        updatedAtMs: 0,
        cloudClaimed: false
      };
    }
    return store.admins[adminId];
  }

  const cloudClaimedRuntime = new Map();

  function setCloudClaimedStatus(adminId, isClaimed) {
    if (!ORDERED_ADMIN_IDS.includes(adminId)) return;
    cloudClaimedRuntime.set(adminId, Boolean(isClaimed));
    if (isClaimed) {
      const store = readStore();
      const rec = ensureAdminRecord(store, adminId);
      rec.cloudClaimed = true;
      writeStore(store);
    }
  }

  function getCloudClaimedStatus(adminId) {
    if (cloudClaimedRuntime.has(adminId)) return cloudClaimedRuntime.get(adminId);
    const store = readStore();
    return store.admins?.[adminId]?.cloudClaimed ? true : null;
  }

  function getCredentialVersion(adminId) {
    const store = readStore();
    return Number(store.admins?.[adminId]?.version || 0);
  }

  function exportCloudCredentialPayload(adminId) {
    if (!ORDERED_ADMIN_IDS.includes(adminId) || !isAdminConfigured(adminId)) return null;
    const store = readStore();
    const rec = store.admins?.[adminId];
    if (!rec || !rec.saltHex || rec.saltHex.length < 16 || !rec.hashHex || rec.hashHex.length < 32) {
      return null;
    }
    return {
      adminId,
      saltHex: rec.saltHex,
      hashHex: rec.hashHex,
      recoverySaltHex: rec.recoverySaltHex || "",
      recoveryHashHex: rec.recoveryHashHex || "",
      isClaimed: true,
      version: Math.max(1, Number(rec.version || 1)),
      updatedAtMs: Math.max(1, Number(rec.updatedAtMs || nowFn()))
    };
  }

  function importCloudCredentials(cred) {
    if (!cred || !ORDERED_ADMIN_IDS.includes(cred.adminId)) return false;
    if (!cred.saltHex || cred.saltHex.length < 16 || !cred.hashHex || cred.hashHex.length < 32) return false;
    const store = readStore();
    const rec = ensureAdminRecord(store, cred.adminId);
    const localVersion = Number(rec.version || 0);
    const incomingVersion = Math.max(1, Number(cred.version || 1));
    cloudClaimedRuntime.set(cred.adminId, true);
    rec.cloudClaimed = true;
    if (incomingVersion < localVersion && rec.hashHex) {
      writeStore(store);
      return false;
    }
    const hashChanged = rec.hashHex !== cred.hashHex;
    rec.saltHex = cred.saltHex;
    rec.hashHex = cred.hashHex;
    rec.recoverySaltHex = cred.recoverySaltHex || "";
    rec.recoveryHashHex = cred.recoveryHashHex || "";
    rec.version = incomingVersion;
    rec.updatedAtMs = Number(cred.updatedAtMs || nowFn());
    rec.inviteSaltHex = "";
    rec.inviteHashHex = "";
    rec.inviteExpiresAt = 0;
    rec.failedAttempts = 0;
    rec.lockoutUntil = 0;
    writeStore(store);
    if (hashChanged && inMemorySession?.adminId === cred.adminId) {
      clearSession();
    }
    return true;
  }

  function isAdminConfigured(adminId) {
    const store = readStore();
    const rec = store.admins?.[adminId];
    return Boolean(rec && rec.saltHex && rec.hashHex);
  }

  function isAnyAdminConfigured() {
    return ORDERED_ADMIN_IDS.some((id) => isAdminConfigured(id) || getCloudClaimedStatus(id) === true);
  }

  function hasActiveInviteFor(adminId) {
    const store = readStore();
    const rec = store.admins?.[adminId];
    return Boolean(rec && rec.inviteHashHex && rec.inviteSaltHex && Number(rec.inviteExpiresAt || 0) > nowFn());
  }

  function getSummaries() {
    const store = readStore();
    const now = nowFn();
    return ORDERED_ADMIN_IDS.map((id) => {
      const rec = store.admins?.[id] || {};
      const lockUntil = Number(rec.lockoutUntil || 0);
      const localConfigured = Boolean(rec.saltHex && rec.hashHex);
      const cloudClaimed = getCloudClaimedStatus(id);
      return {
        adminId: id,
        fullName: adminDisplayName(id),
        designation: id === ADMIN_AMIRUL_ID ? "Founder of ISCEB" : "Developer of ISCEB App",
        subRole: id === ADMIN_AMIRUL_ID ? "Lead Trainer of ISCEB • Head of SCM at BRB Group" : officialAdminEmail(id),
        mobileNumber: officialAdminPhoneDisplay(id),
        e164Phone: officialAdminPhoneE164(id),
        configured: localConfigured,
        isCloudClaimed: cloudClaimed,
        lockedAccount: localConfigured || cloudClaimed === true,
        credentialVersion: Number(rec.version || 0),
        hasActiveInvite: Boolean(rec.inviteHashHex && Number(rec.inviteExpiresAt || 0) > now),
        lockoutRemainingSeconds: lockUntil > now ? Math.ceil((lockUntil - now) / 1000) : 0
      };
    });
  }

  async function issueSession(store, adminId) {
    if (!store.pepper) store.pepper = randomHex(32);
    const token = randomHex(32);
    const expiresAt = nowFn() + SESSION_TTL_MS;
    const macHex = await hmacSha256Hex(store.pepper, `${adminId}|${token}|${expiresAt}`);
    inMemorySession = { adminId, token, expiresAt, macHex };
    store.session = null;
    writeStore(store);
  }

  async function getValidatedSessionAdminId() {
    const store = readStore();
    const s = inMemorySession;
    if (!s || !s.adminId || !s.token || !s.macHex || !store.pepper) return null;
    if (!ORDERED_ADMIN_IDS.includes(s.adminId) || !isAdminConfigured(s.adminId)) return null;
    if (Number(s.expiresAt || 0) <= nowFn()) {
      clearSession();
      return null;
    }
    const expected = await hmacSha256Hex(store.pepper, `${s.adminId}|${s.token}|${s.expiresAt}`);
    return constantTimeEqualHex(expected, s.macHex) ? s.adminId : null;
  }

  function clearSession() {
    inMemorySession = null;
    const store = readStore();
    store.session = null;
    writeStore(store);
  }

  async function setupInitialPassword(
    adminId,
    newPassword,
    confirmPassword,
    inviteToken = "",
    verifiedPhoneNumber = "",
    verifiedGoogleEmail = ""
  ) {
    if (!ORDERED_ADMIN_IDS.includes(adminId)) {
      return { ok: false, error: "Unknown administrator account." };
    }
    if (isAdminConfigured(adminId) || getCloudClaimedStatus(adminId) === true) {
      return {
        ok: false,
        error: "This administrator account is already locked with a password. Enter your existing password to sign in."
      };
    }
    const store = readStore();
    const rec = ensureAdminRecord(store, adminId);

    const expectedE164 = officialAdminPhoneE164(adminId);
    const expectedEmail = officialAdminEmail(adminId);
    const phoneProvided = Boolean(String(verifiedPhoneNumber || "").trim());
    const phoneVerified = phoneProvided && normalizePhoneToE164(verifiedPhoneNumber) === expectedE164;
    if (phoneProvided && !phoneVerified) {
      return {
        ok: false,
        error: `SMS OTP phone mismatch: only ${officialAdminPhoneDisplay(adminId)} is authorized for ${adminDisplayName(adminId)}.`
      };
    }
    const googleVerified =
      Boolean(String(verifiedGoogleEmail || "").trim()) &&
      Boolean(expectedEmail) &&
      String(verifiedGoogleEmail).trim().toLowerCase() === expectedEmail.toLowerCase();

    // FAIL-CLOSED: ALWAYS require verified Google, verified SMS OTP, or a valid single-use invite token.
    if (!phoneVerified && !googleVerified) {
      const trimmedInvite = String(inviteToken || "").trim();
      if (!trimmedInvite) {
        return {
          ok: false,
          error: `Identity verification required: verify with Google (${expectedEmail}), SMS OTP (${officialAdminPhoneDisplay(adminId)}), or a valid single-use setup invite code.`
        };
      }
      if (!rec.inviteHashHex || !rec.inviteSaltHex || Number(rec.inviteExpiresAt || 0) <= nowFn()) {
        rec.inviteHashHex = "";
        rec.inviteSaltHex = "";
        rec.inviteExpiresAt = 0;
        writeStore(store);
        return { ok: false, error: `Setup invite token is missing or expired. Verify via Google (${expectedEmail}) or SMS OTP.` };
      }
      const computedInvite = await pbkdf2Hex(trimmedInvite, rec.inviteSaltHex);
      if (!constantTimeEqualHex(computedInvite, rec.inviteHashHex)) {
        return { ok: false, error: "Invalid single-use setup invite code." };
      }
    }

    if (newPassword !== confirmPassword) {
      return { ok: false, error: "Passwords do not match." };
    }
    const policyErr = validateDesktopPasswordStrength(newPassword, adminId);
    if (policyErr) return { ok: false, error: policyErr };

    const recoveryCode = randomHumanToken(12);
    rec.saltHex = randomHex(16);
    rec.hashHex = await pbkdf2Hex(newPassword, rec.saltHex);
    rec.recoverySaltHex = randomHex(16);
    rec.recoveryHashHex = await pbkdf2Hex(recoveryCode, rec.recoverySaltHex);
    rec.version = Number(rec.version || 0) + 1;
    rec.updatedAtMs = nowFn();
    rec.inviteSaltHex = "";
    rec.inviteHashHex = "";
    rec.inviteExpiresAt = 0;
    rec.failedAttempts = 0;
    rec.lockoutUntil = 0;

    await issueSession(store, adminId);
    return {
      ok: true,
      adminId,
      fullName: adminDisplayName(adminId),
      recoveryCode,
      message: `Password configured for ${adminDisplayName(adminId)}. Save your one-time recovery key.`
    };
  }

  async function authenticate(adminId, password) {
    if (!ORDERED_ADMIN_IDS.includes(adminId)) {
      return { ok: false, error: "Invalid administrator selection." };
    }
    const store = readStore();
    const rec = ensureAdminRecord(store, adminId);
    const now = nowFn();
    if (Number(rec.lockoutUntil || 0) > now) {
      const secs = Math.ceil((rec.lockoutUntil - now) / 1000);
      return { ok: false, error: `Too many failed attempts. Try again in ${secs}s.` };
    }
    if (!rec.saltHex || !rec.hashHex) {
      const expectedEmail = officialAdminEmail(adminId);
      return {
        ok: false,
        error:
          getCloudClaimedStatus(adminId) === true
            ? `This account is already locked with a password on another device. Verify with Google (${expectedEmail}) once on this device to sync your existing password.`
            : `Verify with your official Google account (${expectedEmail}) once on this device to check and sync your existing password.`
      };
    }
    if (!password) {
      return { ok: false, error: "Enter your administrator password." };
    }
    const computed = await pbkdf2Hex(password, rec.saltHex);
    if (constantTimeEqualHex(computed, rec.hashHex)) {
      rec.failedAttempts = 0;
      rec.lockoutUntil = 0;
      await issueSession(store, adminId);
      return { ok: true, adminId, fullName: adminDisplayName(adminId), message: `Signed in as ${adminDisplayName(adminId)}.` };
    }
    rec.failedAttempts = Number(rec.failedAttempts || 0) + 1;
    if (rec.failedAttempts >= MAX_FAILED_ATTEMPTS) {
      rec.failedAttempts = 0;
      rec.lockoutUntil = now + LOCKOUT_MS;
      writeStore(store);
      return { ok: false, error: `Account locked for 60s after ${MAX_FAILED_ATTEMPTS} failed login attempts.` };
    }
    writeStore(store);
    return { ok: false, error: `Incorrect password. ${MAX_FAILED_ATTEMPTS - rec.failedAttempts} attempt(s) remaining.` };
  }

  async function generateSecondAdminInvite(targetAdminId, options = {}) {
    const activeAdminId = await getValidatedSessionAdminId();
    if (!activeAdminId) return { ok: false, error: "Active verified admin session required." };
    if (!ORDERED_ADMIN_IDS.includes(targetAdminId) || targetAdminId === activeAdminId) {
      return { ok: false, error: "Select the co-admin account." };
    }
    const allowReset = Boolean(options?.allowReset);
    if (!allowReset && isAdminConfigured(targetAdminId)) {
      return { ok: false, error: `${adminDisplayName(targetAdminId)} already has a password configured.` };
    }
    const store = readStore();
    const rec = ensureAdminRecord(store, targetAdminId);
    const token = randomHumanToken(12);
    const issuedAtMs = nowFn();
    const expiresAtMs = issuedAtMs + INVITE_TTL_MS;
    const saltHex = randomHex(16);
    const hashHex = await pbkdf2Hex(token, saltHex);
    rec.inviteSaltHex = saltHex;
    rec.inviteHashHex = hashHex;
    rec.inviteExpiresAt = expiresAtMs;
    rec.inviteIssuedAt = issuedAtMs;
    writeStore(store);
    return {
      ok: true,
      targetAdminId,
      targetAdminName: adminDisplayName(targetAdminId),
      setupToken: token,
      cloudPayload: {
        targetAdminId,
        saltHex,
        hashHex,
        used: false,
        usedAtMs: 0,
        issuedAtMs,
        expiresAtMs
      }
    };
  }

  function importCloudOneTimeCode(doc) {
    if (!doc || !ORDERED_ADMIN_IDS.includes(doc.targetAdminId)) return false;
    const store = readStore();
    const rec = ensureAdminRecord(store, doc.targetAdminId);
    if (doc.used === true || Number(doc.expiresAtMs || 0) <= nowFn()) {
      rec.inviteSaltHex = "";
      rec.inviteHashHex = "";
      rec.inviteExpiresAt = 0;
      rec.inviteIssuedAt = 0;
      writeStore(store);
      return false;
    }
    if (!doc.saltHex || doc.saltHex.length < 16 || !doc.hashHex || doc.hashHex.length < 32) return false;
    rec.inviteSaltHex = doc.saltHex;
    rec.inviteHashHex = doc.hashHex;
    rec.inviteExpiresAt = Number(doc.expiresAtMs || 0);
    rec.inviteIssuedAt = Number(doc.issuedAtMs || 0);
    writeStore(store);
    return true;
  }

  async function verifyDeveloperOneTimeCode(targetAdminId, candidateCode) {
    if (!ORDERED_ADMIN_IDS.includes(targetAdminId)) {
      return { ok: false, error: "Invalid administrator account." };
    }
    const clean = String(candidateCode || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!clean) {
      return { ok: false, error: "Enter the One-Time Code provided by Developer." };
    }
    const store = readStore();
    const rec = ensureAdminRecord(store, targetAdminId);
    if (!rec.inviteSaltHex || !rec.inviteHashHex || Number(rec.inviteExpiresAt || 0) <= nowFn()) {
      return {
        ok: false,
        error: "No active One-Time Code found (or code expired). Ask Developer (Md. Nafiul Islam Nahin) to generate a new code and ensure Google Cloud Sync is connected."
      };
    }
    const computed = await pbkdf2Hex(clean, rec.inviteSaltHex);
    if (!constantTimeEqualHex(computed, rec.inviteHashHex)) {
      return { ok: false, error: "Incorrect One-Time Code. Check the exact code shared by Developer." };
    }
    return { ok: true, targetAdminId, message: "One-Time Code verified! Set your new private password below." };
  }

  async function changeOwnPassword(adminId, currentPassword, newPassword, confirmPassword) {
    const activeAdminId = await getValidatedSessionAdminId();
    if (!activeAdminId || activeAdminId !== adminId) {
      return { ok: false, error: "Only the currently signed-in admin can change their password." };
    }
    const store = readStore();
    const rec = ensureAdminRecord(store, adminId);
    const computedCurrent = await pbkdf2Hex(currentPassword || "", rec.saltHex || "00");
    if (!rec.hashHex || !constantTimeEqualHex(computedCurrent, rec.hashHex)) {
      return { ok: false, error: "Current password is incorrect." };
    }
    if (newPassword === currentPassword) {
      return { ok: false, error: "New password must differ from current password." };
    }
    if (newPassword !== confirmPassword) {
      return { ok: false, error: "New passwords do not match." };
    }
    const policyErr = validateDesktopPasswordStrength(newPassword, adminId);
    if (policyErr) return { ok: false, error: policyErr };

    const nextRecovery = randomHumanToken(12);
    rec.saltHex = randomHex(16);
    rec.hashHex = await pbkdf2Hex(newPassword, rec.saltHex);
    rec.recoverySaltHex = randomHex(16);
    rec.recoveryHashHex = await pbkdf2Hex(nextRecovery, rec.recoverySaltHex);
    rec.version = Number(rec.version || 0) + 1;
    rec.updatedAtMs = nowFn();
    await issueSession(store, adminId);
    return { ok: true, recoveryCode: nextRecovery, message: `Password updated for ${adminDisplayName(adminId)}.` };
  }

  async function resetPasswordWithRecoveryOrGoogle(
    adminId,
    verifiedGoogleEmail,
    recoveryCode,
    newPassword,
    confirmPassword,
    verifiedPhoneNumber = "",
    developerOneTimeCodeVerified = false
  ) {
    if (!isAdminConfigured(adminId) && getCloudClaimedStatus(adminId) !== true && !developerOneTimeCodeVerified) {
      return { ok: false, error: "Verify with your official Google account or Developer One-Time Code first." };
    }
    const store = readStore();
    const rec = ensureAdminRecord(store, adminId);
    const expectedEmail = officialAdminEmail(adminId);
    const expectedE164 = officialAdminPhoneE164(adminId);
    const phoneProvided = Boolean(String(verifiedPhoneNumber || "").trim());
    const phoneOk = phoneProvided && normalizePhoneToE164(verifiedPhoneNumber) === expectedE164;
    if (phoneProvided && !phoneOk) {
      return {
        ok: false,
        error: `SMS OTP phone mismatch: only ${officialAdminPhoneDisplay(adminId)} can reset ${adminDisplayName(adminId)}'s password.`
      };
    }

    const googleOk = Boolean(verifiedGoogleEmail && expectedEmail && verifiedGoogleEmail.trim().toLowerCase() === expectedEmail.toLowerCase());
    let recoveryOk = false;
    let inviteUsed = false;
    const cleanCode = String(recoveryCode || "").trim().toUpperCase().replace(/\s+/g, "");
    if (cleanCode && rec.recoverySaltHex && rec.recoveryHashHex) {
      const compRec = await pbkdf2Hex(cleanCode, rec.recoverySaltHex);
      recoveryOk = constantTimeEqualHex(compRec, rec.recoveryHashHex);
    }
    if (!recoveryOk && cleanCode && rec.inviteSaltHex && rec.inviteHashHex && Number(rec.inviteExpiresAt || 0) > nowFn()) {
      const compInvite = await pbkdf2Hex(cleanCode, rec.inviteSaltHex);
      if (constantTimeEqualHex(compInvite, rec.inviteHashHex)) {
        recoveryOk = true;
        inviteUsed = true;
      }
    }
    if (developerOneTimeCodeVerified) {
      inviteUsed = true;
    }
    if (!phoneOk && !googleOk && !recoveryOk && !developerOneTimeCodeVerified) {
      return {
        ok: false,
        error: `Verification required: sign in with Google (${expectedEmail}) or enter a valid One-Time Code from Developer (Md. Nafiul Islam Nahin).`
      };
    }
    if (newPassword !== confirmPassword) {
      return { ok: false, error: "New passwords do not match." };
    }
    const policyErr = validateDesktopPasswordStrength(newPassword, adminId);
    if (policyErr) return { ok: false, error: policyErr };

    const rotatedRecovery = randomHumanToken(12);
    rec.saltHex = randomHex(16);
    rec.hashHex = await pbkdf2Hex(newPassword, rec.saltHex);
    rec.recoverySaltHex = randomHex(16);
    rec.recoveryHashHex = await pbkdf2Hex(rotatedRecovery, rec.recoverySaltHex);
    rec.version = Number(rec.version || 0) + 1;
    rec.updatedAtMs = nowFn();
    rec.failedAttempts = 0;
    rec.lockoutUntil = 0;
    if (inviteUsed) {
      rec.inviteSaltHex = "";
      rec.inviteHashHex = "";
      rec.inviteExpiresAt = 0;
      rec.inviteIssuedAt = 0;
    }
    await issueSession(store, adminId);
    return {
      ok: true,
      adminId,
      fullName: adminDisplayName(adminId),
      recoveryCode: rotatedRecovery,
      consumedOneTimeCode: inviteUsed,
      message: "Password set & verified! You can now sign in with your new private password."
    };
  }

  return {
    isAdminConfigured,
    isAnyAdminConfigured,
    hasActiveInviteFor,
    setCloudClaimedStatus,
    getCloudClaimedStatus,
    getCredentialVersion,
    exportCloudCredentialPayload,
    importCloudCredentials,
    importCloudOneTimeCode,
    verifyDeveloperOneTimeCode,
    getSummaries,
    getValidatedSessionAdminId,
    clearSession,
    setupInitialPassword,
    authenticate,
    generateSecondAdminInvite,
    changeOwnPassword,
    resetPasswordWithRecoveryOrGoogle
  };
}
