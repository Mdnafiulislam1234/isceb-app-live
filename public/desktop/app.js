import {
  AVAILABLE_USERS,
  DEFAULT_ABOUT_ISCEB,
  DEFAULT_ABOUT_ISCEB_VERSION,
  DEFAULT_DEVELOPER,
  DEFAULT_DISCUSSIONS,
  DEFAULT_FOUNDER,
  DEFAULT_MEMBERS,
  DEFAULT_MEMBERS_ROSTER_VERSION,
  DEFAULT_NOTICES,
  FIREBASE_CONFIG,
  INITIAL_ASSIGNMENTS,
  INITIAL_CLASSES,
  INITIAL_EXAMS,
  INITIAL_MODULES,
  MAX_CLOUD_FILE_BYTES,
  buildFirestoreCatalogPayload,
  buildFirestoreDiscussionReplyPayload,
  buildFirestoreDiscussionThreadPayload,
  buildFirestoreExamAttemptPayload,
  buildFirestoreManifestPayload,
  buildFirestoreStudentProgressPayload,
  buildFirestoreUserAccountPayload,
  evaluateCertificateEligibility,
  isCloudSyncedMedia,
  normalizeAboutIsceb,
  normalizeDiscussions,
  normalizeNotices,
  parseMcqQuestionsFromText,
  splitBytesIntoLessonFileChunks
} from "./curriculum-data.js";
import {
  ADMIN_AMIRUL_ID,
  ADMIN_NAFIUL_ID,
  createDesktopAdminAuthStore,
  getStudentSwitcherUsers,
  normalizePhoneToE164,
  officialAdminEmail,
  officialAdminPhoneDisplay,
  officialAdminPhoneE164,
  officialAdminPhoneMaskedHint
} from "./desktop-auth.js";

const STORAGE_KEY = "isceb_desktop_workspace_v15";
const desktopAdminAuth = createDesktopAdminAuthStore();

const FIREBASE_WEB_OPTIONS = {
  apiKey: ["AIzaSyB5tKS", "VArJtQsCmre6pTYL3m2IOhUUTHE"].join("-"),
  authDomain: FIREBASE_CONFIG.authDomain,
  projectId: FIREBASE_CONFIG.projectId,
  storageBucket: "gen-lang-client-0901479759.firebasestorage.app",
  messagingSenderId: "716564070468",
  appId: "1:716564070468:android:3261c62c73ca52a383bc11"
};

const GUEST_USER = {
  id: "guest-unauthenticated",
  studentId: "",
  fullName: "Guest Preview",
  email: "",
  mobileNumber: "",
  organization: "ISCEB PGD Program",
  designation: "Sign in on Profile",
  enrolledProgram: "Post Graduate Diploma (PGD) in Supply Chain Management (SCM)",
  role: "GUEST"
};

function resolveHostingUrl(relativePath) {
  const clean = String(relativePath || "").replace(/^\/+/, "");
  try {
    const { origin, pathname } = window.location;
    if (/^https?:/i.test(origin)) {
      if (/\/desktop(\/.*)?$/i.test(pathname)) {
        const rootPath = pathname.replace(/\/desktop(\/.*)?$/i, "/");
        return `${origin}${rootPath}${clean}`;
      }
      const dirPath = pathname.endsWith("/") ? pathname : pathname.replace(/\/[^/]*$/, "/");
      return `${origin}${dirPath}${clean}`;
    }
  } catch (_) {}
  const fallbackBase = FIREBASE_CONFIG.versionJsonUrl.replace(/\/version\.json$/i, "");
  return `${fallbackBase}/${clean}`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatSeconds(totalSeconds) {
  const sec = Math.max(0, Number(totalSeconds || 0));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m ${sec % 60}s`;
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return "—";
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

function normalizeSettings(raw) {
  const s = {
    passingPercentage: 60,
    requiredModulesCompleted: 12,
    certificatesEnabled: true,
    demoCertificateEnabled: true,
    leftSignerName: "Hasina Akter Khan",
    leftSignerTitle: "Chairman & CEO",
    authorizedSignerName: "Md. Amirul Islam",
    authorizedSignerTitle: "Founder of ISCEB",
    ...(raw || {})
  };
  if (typeof s.certificatesEnabled !== "boolean") s.certificatesEnabled = true;
  if (typeof s.demoCertificateEnabled !== "boolean") s.demoCertificateEnabled = true;
  if (!s.leftSignerName || /nafiul|amirul/i.test(s.leftSignerName) || /^hasina khan$/i.test(s.leftSignerName.trim())) {
    s.leftSignerName = "Hasina Akter Khan";
  }
  if (!s.leftSignerTitle || /developer/i.test(s.leftSignerTitle)) {
    s.leftSignerTitle = "Chairman & CEO";
  }
  if (!s.authorizedSignerName || /nafiul|hasina/i.test(s.authorizedSignerName) || /^amirul islam$/i.test(s.authorizedSignerName.trim())) {
    s.authorizedSignerName = "Md. Amirul Islam";
  }
  if (!s.authorizedSignerTitle || /developer|academic directorate/i.test(s.authorizedSignerTitle)) {
    s.authorizedSignerTitle = "Founder of ISCEB";
  }
  return s;
}

function sanitizeDeveloperProfile(raw, forceUpgrade = false) {
  const defaults = structuredClone(DEFAULT_DEVELOPER);
  const dev = { ...defaults, ...(raw || {}) };
  if (dev.biography) {
    dev.biography = dev.biography.replaceAll(
      "International Supply Chain Education Board",
      "Institute of Supply Chain Excellence Bangladesh"
    );
  }
  const hasLegacyBio =
    !raw ||
    !raw.biography ||
    raw.biography.startsWith("App Developer for ISCEB") ||
    !raw.headline ||
    !raw.personalPhilosophy;
  if (forceUpgrade || hasLegacyBio) {
    return {
      ...defaults,
      contactEmail: dev.contactEmail || defaults.contactEmail,
      location: dev.location || defaults.location
    };
  }
  return dev;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const savedRosterVer = Number(parsed.membersRosterVersion || 1);
      const parsedMembers = Array.isArray(parsed.members) && parsed.members.length ? parsed.members : [];
      let effectiveMembers;
      if (!parsedMembers.length || savedRosterVer < DEFAULT_MEMBERS_ROSTER_VERSION) {
        const official = structuredClone(DEFAULT_MEMBERS);
        const officialIds = new Set(official.map((m) => m.id));
        const extras = parsedMembers
          .filter((m) => !officialIds.has(m.id))
          .map((m, idx) => ({ ...m, displayOrder: official.length + idx + 1 }));
        effectiveMembers = [...official, ...extras];
      } else {
        effectiveMembers = parsedMembers;
      }
      const parsedFounder = parsed.founderProfile || structuredClone(DEFAULT_FOUNDER);
      const effectiveFounder =
        savedRosterVer < DEFAULT_MEMBERS_ROSTER_VERSION && !parsedFounder.educationBackground
          ? { ...structuredClone(DEFAULT_FOUNDER), ...parsedFounder, biography: DEFAULT_FOUNDER.biography, educationBackground: DEFAULT_FOUNDER.educationBackground }
          : parsedFounder;

      const customStudents = Array.isArray(parsed.customStudents) ? parsed.customStudents : [];
      const allStudents = [...customStudents, ...getStudentSwitcherUsers(AVAILABLE_USERS)];
      const savedActiveId = parsed.activeUserId;
      const validActiveId =
        savedActiveId === GUEST_USER.id || allStudents.some((u) => u.id === savedActiveId)
          ? savedActiveId
          : GUEST_USER.id;

      return {
        currentView: parsed.currentView || "dashboard",
        // Never restore admin role from plain localStorage; verified async via HMAC session
        activeUserId: validActiveId,
        customStudents,
        selectedClassId: parsed.selectedClassId || "class-1",
        partFilter: parsed.partFilter || "ALL",
        searchQuery: parsed.searchQuery || "",
        modules: Array.isArray(parsed.modules) && parsed.modules.length ? parsed.modules : structuredClone(INITIAL_MODULES),
        classes: Array.isArray(parsed.classes) && parsed.classes.length ? parsed.classes : structuredClone(INITIAL_CLASSES),
        exams: Array.isArray(parsed.exams) && parsed.exams.length ? parsed.exams : structuredClone(INITIAL_EXAMS),
        assignments: Array.isArray(parsed.assignments) && parsed.assignments.length ? parsed.assignments : structuredClone(INITIAL_ASSIGNMENTS),
        members: effectiveMembers,
        membersRosterVersion: DEFAULT_MEMBERS_ROSTER_VERSION,
        founderProfile: effectiveFounder,
        developerProfile: sanitizeDeveloperProfile(
          parsed.developerProfile,
          savedRosterVer < DEFAULT_MEMBERS_ROSTER_VERSION
        ),
        aboutIsceb: normalizeAboutIsceb(parsed.aboutIsceb),
        notices: parsed.notices !== undefined ? normalizeNotices(parsed.notices) : structuredClone(DEFAULT_NOTICES),
        discussions: parsed.discussions !== undefined ? normalizeDiscussions(parsed.discussions) : structuredClone(DEFAULT_DISCUSSIONS),
        progressByUser: parsed.progressByUser || {},
        examAttemptsByUser: parsed.examAttemptsByUser || {},
        assignmentSubmissionsByUser: parsed.assignmentSubmissionsByUser || {},
        certificatesByUser: parsed.certificatesByUser || {},
        manifest: parsed.manifest
          ? {
              ...parsed.manifest,
              versionTag:
                !parsed.manifest.versionTag || parsed.manifest.versionTag === "v1.5.0"
                  ? "v1.6.0"
                  : parsed.manifest.versionTag,
              versionCode: Math.max(Number(parsed.manifest.versionCode || 106), 106),
              latestApkVersionCode: Math.max(Number(parsed.manifest.latestApkVersionCode || 7), 7),
              latestApkVersionName:
                !parsed.manifest.latestApkVersionName || parsed.manifest.latestApkVersionName === "1.5"
                  ? "1.6"
                  : parsed.manifest.latestApkVersionName
            }
          : {
              versionCode: 106,
              versionTag: "v1.6.0",
              publishedTimestamp: Date.now(),
              publishedBy: "Md. Nafiul Islam Nahin (Developer of ISCEB App)",
              releaseNotes: "ISCEB v1.6: Live auto-updating PWA, 18 MB cloud media sync, and verified certificate workflow.",
              announcement: "PGD Supply Chain Classes Live • Fridays 9:00 PM",
              latestApkVersionCode: 7,
              latestApkVersionName: "1.6",
              apkDownloadUrl: FIREBASE_CONFIG.apkDownloadUrl
            },
        settings: normalizeSettings(parsed.settings)
      };
    }
  } catch (_) {}

  return {
    currentView: "dashboard",
    activeUserId: GUEST_USER.id,
    customStudents: [],
    selectedClassId: "class-1",
    partFilter: "ALL",
    searchQuery: "",
    modules: structuredClone(INITIAL_MODULES),
    classes: structuredClone(INITIAL_CLASSES),
    exams: structuredClone(INITIAL_EXAMS),
    assignments: structuredClone(INITIAL_ASSIGNMENTS),
    members: structuredClone(DEFAULT_MEMBERS),
    membersRosterVersion: DEFAULT_MEMBERS_ROSTER_VERSION,
    founderProfile: structuredClone(DEFAULT_FOUNDER),
    developerProfile: structuredClone(DEFAULT_DEVELOPER),
    aboutIsceb: structuredClone(DEFAULT_ABOUT_ISCEB),
    notices: structuredClone(DEFAULT_NOTICES),
    discussions: structuredClone(DEFAULT_DISCUSSIONS),
    progressByUser: {},
    examAttemptsByUser: {},
    assignmentSubmissionsByUser: {},
    certificatesByUser: {},
    manifest: {
      versionCode: 106,
      versionTag: "v1.6.0",
      publishedTimestamp: Date.now(),
      publishedBy: "Md. Nafiul Islam Nahin (Developer of ISCEB App)",
      releaseNotes: "ISCEB v1.6: Live auto-updating PWA, 18 MB cloud media sync, and verified certificate workflow.",
      announcement: "PGD Supply Chain Classes Live • Fridays 9:00 PM",
      latestApkVersionCode: 7,
      latestApkVersionName: "1.6",
      apkDownloadUrl: FIREBASE_CONFIG.apkDownloadUrl
    },
    settings: normalizeSettings()
  };
}

let state = loadState();
let remoteVersionInfo = null;
let pwaBuildInfo = null;
let cloudUser = null;
let cloudRegisteredUsers = [];
let cloudUsersLoadedAt = 0;
let cloudUsersAccessNote = "";
let cloudCertificatesList = [];
let cloudCertificatesLoadedAt = 0;
let adminStudentSearch = "";
let firebaseModules = null;
let firebaseInitPromise = null;
let liveCloudUnsubscribers = [];
let lastAutoResumeSyncMs = 0;
let isSyncingPendingMedia = false;
let isUploadingAdminMedia = false;
let adminSessionRehydratePromise = null;
let deferredInstallPrompt = null;
let activeTimerInterval = null;
let examCountdownInterval = null;
let examModalSession = null;
let demoCertificateActive = false;
let courseDetailOpen = false;
let lastRenderedViewKey = "";
let appInstallStats = (() => {
  try {
    const raw = localStorage.getItem("isceb_app_install_stats_v1");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.totalInstalls === "number") return parsed;
    }
  } catch (_) {}
  return null;
})();
if (typeof window !== "undefined" && window.history && "scrollRestoration" in window.history) {
  try { window.history.scrollRestoration = "manual"; } catch (_) {}
}

function resetViewportScrollTop() {
  try {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  } catch (_) {
    try { window.scrollTo(0, 0); } catch (__) {}
  }
  if (document.documentElement) document.documentElement.scrollTop = 0;
  if (document.body) document.body.scrollTop = 0;
  const mainArea = document.querySelector(".main-area");
  if (mainArea && mainArea.scrollTop) mainArea.scrollTop = 0;
  const mainContent = document.getElementById("mainContent");
  if (mainContent && mainContent.scrollTop) mainContent.scrollTop = 0;
}

function getOrCreateInstallId() {
  const key = "isceb_install_id_v1";
  try {
    const existing = localStorage.getItem(key);
    if (existing && /^[a-zA-Z0-9_-]{8,100}$/.test(existing)) return existing;
    const rand = (typeof crypto !== "undefined" && crypto.randomUUID)
      ? crypto.randomUUID().replace(/-/g, "")
      : `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    const id = `web_${rand}`;
    localStorage.setItem(key, id);
    return id;
  } catch (_) {
    return `web_${Date.now()}`;
  }
}

function isInstalledPwaMode() {
  try {
    if (localStorage.getItem("isceb_pwa_installed") === "1") return true;
  } catch (_) {}
  try {
    if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return true;
  } catch (_) {}
  return Boolean(window.navigator && window.navigator.standalone === true);
}

async function recordAppInstallToFirestore() {
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) return;
  try {
    const { doc, getDoc, setDoc, updateDoc, serverTimestamp } = fb.fsMod;
    const installId = getOrCreateInstallId();
    const standalone = isInstalledPwaMode();
    const platform = standalone ? "WEB_PWA" : "WEB_BROWSER";
    const appVersion = String(pwaBuildInfo?.buildId || state.manifest?.versionTag || "PWA").slice(0, 60);
    const nowMs = Date.now();
    const ref = doc(fb.db, "app_installs", installId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        installId,
        ownerUid: cloudUser.uid,
        platform,
        appVersion,
        isStandalone: standalone,
        firstSeenMs: nowMs,
        lastSeenMs: nowMs,
        updatedAt: serverTimestamp()
      });
    } else {
      const existing = snap.data() || {};
      const nextLastMs = Math.max(nowMs, Number(existing.lastSeenMs || 0));
      await updateDoc(ref, {
        installId: existing.installId || installId,
        ownerUid: existing.ownerUid || cloudUser.uid,
        platform,
        appVersion,
        isStandalone: standalone,
        firstSeenMs: Number(existing.firstSeenMs || nowMs),
        lastSeenMs: nextLastMs,
        updatedAt: serverTimestamp()
      });
    }
  } catch (_) {}
}

async function fetchAppInstallStatsFromFirestore(showFeedback = false) {
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) {
    if (showFeedback) showToast("Sign in with Google to sync live install count.", true);
    return appInstallStats;
  }
  const { doc, getDoc, setDoc, collection, getDocs, serverTimestamp } = fb.fsMod;
  const isPrivilegedAdmin = isAdminUser() || isAuthorizedCloudAdminEmail(cloudUser.email);
  try {
    if (isPrivilegedAdmin) {
      const snap = await getDocs(collection(fb.db, "app_installs"));
      let androidInstalls = 0;
      let pwaInstalls = 0;
      let webInstalls = 0;
      snap.forEach((docSnap) => {
        const d = docSnap.data() || {};
        if (d.platform === "ANDROID_APK") androidInstalls += 1;
        else if (d.platform === "WEB_PWA") pwaInstalls += 1;
        else webInstalls += 1;
      });
      const stats = {
        totalInstalls: androidInstalls + pwaInstalls + webInstalls,
        androidInstalls,
        pwaInstalls,
        webInstalls,
        updatedAtMs: Date.now()
      };
      appInstallStats = stats;
      try { localStorage.setItem("isceb_app_install_stats_v1", JSON.stringify(stats)); } catch (_) {}
      try {
        await setDoc(doc(fb.db, "app_stats", "installs"), {
          ...stats,
          updatedAt: serverTimestamp()
        });
      } catch (_) {}
      if (showFeedback) {
        showToast(`Synced live installs: ${stats.totalInstalls} total (Android: ${stats.androidInstalls}, PWA: ${stats.pwaInstalls}, Web: ${stats.webInstalls}).`);
      }
      render();
      return stats;
    } else {
      const snap = await getDoc(doc(fb.db, "app_stats", "installs"));
      if (snap.exists()) {
        const d = snap.data() || {};
        const stats = {
          totalInstalls: Number(d.totalInstalls || 0),
          androidInstalls: Number(d.androidInstalls || 0),
          pwaInstalls: Number(d.pwaInstalls || 0),
          webInstalls: Number(d.webInstalls || 0),
          updatedAtMs: Number(d.updatedAtMs || Date.now())
        };
        appInstallStats = stats;
        try { localStorage.setItem("isceb_app_install_stats_v1", JSON.stringify(stats)); } catch (_) {}
        if (showFeedback) showToast(`Live installs: ${stats.totalInstalls}`);
        render();
        return stats;
      }
    }
  } catch (_) {}
  return appInstallStats;
}
let pendingMediaAfterSignIn = null;
let selectedLoginAdminId = ADMIN_AMIRUL_ID;
let desktopAdminAuthMode = "login"; // login | setup | reset
let lastIssuedSecretNotice = "";
let verifiedAdminSessionId = null;
let adminOtpState = {
  targetAdminId: "",
  officialDisplay: "",
  officialE164: "",
  enteredPhone: "",
  confirmationResult: null,
  verifiedPhoneE164: "",
  isSending: false,
  isVerifying: false,
  cooldownSeconds: 0,
  statusMessage: "",
  errorMessage: "",
  allowSetupFallback: false,
  showBackupReset: false
};
let adminOtpCooldownTimer = null;
let adminOtpRecaptchaVerifier = null;
let pendingStudentPhotoDataUrl = "";
let pendingEditStudentPhotoDataUrl = "";
let pendingEditStudentPhotoCleared = false;
let pendingMemberPhotoDataUrl = "";
let pendingMemberPhotoCleared = false;
let noticeCategoryFilter = "ALL";
let noticeComposerPickedFile = null;
let noticeComposerRemoveAttachment = false;
let discussionStatusFilter = "ALL";
let discussionSearchQuery = "";
let cloudDiscussionThreadsCache = [];
let cloudDiscussionRepliesCache = [];
const localAttachmentUrls = new Map();
const localAttachmentBlobs = new Map();
const cachedMediaIdbKeys = new Set();
const recentlyUploadedMediaIds = new Map();
const recentlyDeletedMediaIds = new Map();
let adminUploadStatusBanner = null;
const IDLE_THRESHOLD_MS = 45_000;
const MAX_EXTERNAL_PDF_TAB_MS = 30 * 60 * 1000;
let lastUserInteractionMs = Date.now();
let activeMediaEngagementTimer = null;
let activeMediaEngagementClassId = "";
let activeMediaEngagementFlags = {};
let activeMediaEngagementFlushFn = null;
let activeMediaIsPlaying = false;
let activeNewTabMediaSession = null;
let lastProgressCloudSyncMap = new Map();
let cloudProgressByStudentUid = new Map();
let cloudExamAttemptsByStudentUid = new Map();

const MEDIA_IDB_NAME = "isceb_media_blobs";
const MEDIA_IDB_STORE = "blobs";

function openMediaIdb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(MEDIA_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MEDIA_IDB_STORE)) {
        db.createObjectStore(MEDIA_IDB_STORE, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open error"));
  });
}

async function saveMediaBlobToIdb(key, blob, meta = {}) {
  if (!key || !blob) return;
  localAttachmentBlobs.set(key, blob);
  cachedMediaIdbKeys.add(key);
  try {
    const db = await openMediaIdb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(MEDIA_IDB_STORE, "readwrite");
      tx.objectStore(MEDIA_IDB_STORE).put({
        key,
        blob,
        mimeType: blob.type || meta.mimeType || "application/octet-stream",
        fileName: meta.fileName || "",
        savedAt: Date.now()
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (_) {}
}

async function loadMediaBlobFromIdb(key) {
  if (!key) return null;
  if (localAttachmentBlobs.has(key)) return localAttachmentBlobs.get(key);
  try {
    const db = await openMediaIdb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(MEDIA_IDB_STORE, "readonly");
      const req = tx.objectStore(MEDIA_IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (record?.blob) {
      localAttachmentBlobs.set(key, record.blob);
      return record.blob;
    }
  } catch (_) {}
  return null;
}

async function findMediaBlobForAttachmentInIdb(media) {
  if (!media) return null;
  const byId = await loadMediaBlobFromIdb(media.id);
  if (byId) return byId;
  if (media.cloudFileId) {
    const byCloudId = await loadMediaBlobFromIdb(media.cloudFileId);
    if (byCloudId) return byCloudId;
  }
  const targetName = String(media.fileName || "").trim();
  const targetSize = Number(media.fileSizeBytes || 0);
  if (!targetName) return null;
  try {
    const db = await openMediaIdb();
    const allRecords = await new Promise((resolve, reject) => {
      const tx = db.transaction(MEDIA_IDB_STORE, "readonly");
      const req = tx.objectStore(MEDIA_IDB_STORE).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
    const matched = allRecords.find(
      (rec) =>
        rec?.blob &&
        String(rec.fileName || "").trim() === targetName &&
        (!targetSize || Math.abs(Number(rec.blob.size || 0) - targetSize) <= 64)
    );
    if (matched?.blob) {
      if (media.id) localAttachmentBlobs.set(media.id, matched.blob);
      return matched.blob;
    }
  } catch (_) {}
  return null;
}

async function warmMediaIdbKeysCache() {
  try {
    const db = await openMediaIdb();
    const keys = await new Promise((resolve, reject) => {
      const tx = db.transaction(MEDIA_IDB_STORE, "readonly");
      const req = tx.objectStore(MEDIA_IDB_STORE).getAllKeys();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
    keys.forEach((k) => cachedMediaIdbKeys.add(String(k)));
  } catch (_) {}
}

function saveState() {
  try {
    const persisted = {
      ...state,
      activeUserId: isAdminUser() ? GUEST_USER.id : state.activeUserId
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
  } catch (_) {}
}

function isRunningStandalone() {
  try {
    return (
      window.matchMedia?.("(display-mode: standalone)")?.matches === true ||
      window.navigator?.standalone === true
    );
  } catch (_) {
    return false;
  }
}

async function triggerPwaInstall() {
  if (deferredInstallPrompt) {
    try {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      const btn = document.getElementById("installPwaBtn");
      if (btn) btn.style.display = "none";
      if (choice?.outcome === "accepted") {
        showToast("Installing ISCEB standalone app (no Chrome badge)...");
      }
      render();
      return;
    } catch (_) {}
  }

  openModal(
    "Install ISCEB App (No Chrome Badge)",
    `<div style="display: grid; gap: 10px; font-size: 13.5px; color: var(--text);">
      <div style="background: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 10px; padding: 12px; color: #1E3A8A;">
        <strong>Why shortcuts sometimes show a Chrome logo:</strong><br/>
        Chrome has two different options under <strong>Add to Home screen</strong>: <em>Install</em> creates a standalone ISCEB app icon (no Chrome badge), while <em>Create shortcut</em> always adds a Chrome badge.
      </div>
      <ol style="margin: 0; padding-left: 18px; display: grid; gap: 6px;">
        <li>Open this exact link in <strong>Google Chrome</strong>: <code>https://mdnafiulislam1234.github.io/isceb-app-live/desktop/</code></li>
        <li>If an old Chrome-badged ISCEB shortcut exists on your Home Screen, delete it first.</li>
        <li>Tap Chrome menu <strong>&#8942;</strong> (top-right) &rarr; <strong>Add to Home screen</strong> &rarr; tap <strong>Install</strong> (NOT <em>Create shortcut</em>).</li>
      </ol>
      <div style="font-size: 12.5px; color: var(--muted);">
        Once installed this way, ISCEB opens full-screen without the Chrome bar and updates automatically whenever you push changes to GitHub.
      </div>
    </div>`
  );
}

function renderPwaInstallBanner() {
  if (isRunningStandalone()) return "";
  const promptReady = Boolean(deferredInstallPrompt);
  return `
    <div class="card" style="background: linear-gradient(135deg, #FFFDF5 0%, #FEF6DA 100%); border: 1.5px solid var(--gold); padding: 14px 16px;">
      <div class="profile-action-row">
        <div style="display: flex; align-items: center; gap: 12px; flex: 1 1 220px; min-width: 0;">
          <img src="./isceb-icon-192.png" alt="ISCEB App Icon" style="width: 44px; height: 44px; border-radius: 12px; border: 1px solid var(--gold); background: #fff; flex-shrink: 0;" />
          <div style="min-width: 0;">
            <div style="font-weight: 800; color: var(--navy); font-size: 14px;">
              ${promptReady ? "Install ISCEB Standalone App (No Chrome Badge)" : "Add ISCEB as Full-Screen App (Auto-Updates)"}
            </div>
            <div style="font-size: 12px; color: #5C4710; line-height: 1.4; margin-top: 2px;">
              ${
                promptReady
                  ? "One tap installs the clean ISCEB app icon directly on your Home Screen and auto-updates after every GitHub push."
                  : "In Chrome <strong>&#8942; &rarr; Add to Home screen</strong>, tap <strong>Install</strong> (never <em>Create shortcut</em>) for a clean icon with zero Chrome badge."
              }
            </div>
          </div>
        </div>
        <button type="button" class="btn ${promptReady ? "btn-gold" : "btn-primary"} btn-sm" data-action="trigger-pwa-install" style="white-space: nowrap;">
          ${promptReady ? "Install ISCEB App" : "How to Install"}
        </button>
      </div>
    </div>
  `;
}

function getAllSelectableStudents() {
  const custom = Array.isArray(state.customStudents) ? state.customStudents : [];
  const baseStudents = getStudentSwitcherUsers(AVAILABLE_USERS);
  const byId = new Map();
  for (const s of [...custom, ...baseStudents]) {
    if (s && s.id && !byId.has(s.id)) byId.set(s.id, s);
  }
  return Array.from(byId.values());
}

function getActiveUser() {
  if (verifiedAdminSessionId) {
    const admin = AVAILABLE_USERS.find((u) => u.id === verifiedAdminSessionId && u.role === "ADMIN");
    if (admin) return admin;
  }
  if (state.activeUserId === GUEST_USER.id) {
    return GUEST_USER;
  }
  const allStudents = getAllSelectableStudents();
  return allStudents.find((u) => u.id === state.activeUserId) || GUEST_USER;
}

function isAdminUser() {
  return Boolean(verifiedAdminSessionId && getActiveUser().role === "ADMIN");
}

function isGuestUser(user = getActiveUser()) {
  return !isAdminUser() && (!user || user.id === GUEST_USER.id || user.role === "GUEST");
}

function isApprovedStudentUser(user = getActiveUser()) {
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  if (user.role === "GUEST" || user.id === GUEST_USER.id) return false;
  if (user.role === "TEACHER") return String(user.accountStatus || "ACTIVE").toUpperCase() === "ACTIVE";
  return (
    user.role === "STUDENT" &&
    String(user.accountStatus || "PENDING_VERIFICATION").toUpperCase() === "ACTIVE" &&
    Boolean(user.isVerified)
  );
}

function isPendingStudentApproval(user = getActiveUser()) {
  if (!user || user.role === "ADMIN" || user.role === "GUEST" || user.id === GUEST_USER.id) return false;
  return user.role === "STUDENT" && !isApprovedStudentUser(user);
}

function canActiveUserRecordActivity(user = getActiveUser()) {
  if (isAdminUser()) return true;
  return isApprovedStudentUser(user);
}

function getActivityBlockedMessage(actionLabel = "this action") {
  const user = getActiveUser();
  if (isGuestUser(user)) {
    return `Register as an ISCEB student and get Admin Panel approval before using ${actionLabel}.`;
  }
  const isSuspended = String(user?.accountStatus || "").toUpperCase() === "SUSPENDED";
  return isSuspended
    ? `Your ISCEB registration is inactive/not approved. Contact Admin before using ${actionLabel}.`
    : `Pending ISCEB Admin approval: You can view classes now, but ${actionLabel} unlocks only after Admin approves your account.`;
}

const GUEST_DEMO_CLASS_LIMIT = 3;

function sortClassesGlobally(classes = state.classes, modules = state.modules) {
  const modNumById = new Map((modules || []).map((m) => [m.id, Number(m.number) || 999]));
  return (classes || []).slice().sort((a, b) => {
    const ma = modNumById.get(a.moduleId) ?? 999;
    const mb = modNumById.get(b.moduleId) ?? 999;
    if (ma !== mb) return ma - mb;
    if ((a.orderIndex || 0) !== (b.orderIndex || 0)) return (a.orderIndex || 0) - (b.orderIndex || 0);
    return (parseInt(a.lectureCode, 10) || 999) - (parseInt(b.lectureCode, 10) || 999);
  });
}

function getGuestUnlockedClassIds(classes = state.classes, modules = state.modules, limit = GUEST_DEMO_CLASS_LIMIT) {
  return new Set(
    sortClassesGlobally(
      (classes || []).filter((c) => c.isPublished !== false),
      modules
    )
      .slice(0, limit)
      .map((c) => c.id)
  );
}

function isClassLockedForGuest(classId, user = getActiveUser()) {
  if (!isGuestUser(user)) return false;
  return !getGuestUnlockedClassIds().has(classId);
}

function renderGuestPreviewBanner(contextLabel = "this workspace") {
  if (!isGuestUser()) return "";
  return `
    <div class="guest-demo-banner" id="guestPreviewBanner">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap;">
        <div style="min-width: 0; flex: 1 1 260px;">
          <span class="badge badge-demo-free">🔒 GUEST PREVIEW • 3 FREE DEMO CLASSES</span>
          <h3 style="margin: 6px 0 4px; color: var(--navy); font-size: 15px;">
            Only the first 3 classes are unlocked for Guest Preview
          </h3>
          <p style="margin: 0; font-size: 12.8px; color: #475569; line-height: 1.5;">
            In ${escapeHtml(contextLabel)}, you can preview Lectures 01–03 as free demo classes. All remaining classes stay locked until you sign in or register on your Profile.
          </p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" data-nav="profile">Sign In / Register</button>
      </div>
    </div>
  `;
}

function renderPendingApprovalBanner(contextLabel = "this workspace") {
  if (!isPendingStudentApproval()) return "";
  const user = getActiveUser();
  const isSuspended = String(user?.accountStatus || "").toUpperCase() === "SUSPENDED";
  return `
    <div class="card" id="pendingApprovalBanner" style="margin-bottom: 14px; background: ${isSuspended ? "#FEF2F2" : "#FFFBEB"}; border: 1.5px solid ${isSuspended ? "#FCA5A5" : "#F59E0B"};">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap;">
        <div style="min-width: 0; flex: 1 1 260px;">
          <span class="badge ${isSuspended ? "badge-err" : "badge-warn"}">${isSuspended ? "NOT APPROVED • INACTIVE" : "PENDING ISCEB ADMIN APPROVAL"}</span>
          <h3 style="margin: 6px 0 4px; color: var(--navy); font-size: 15.5px;">
            ${isSuspended ? "Your ISCEB student account is not currently approved" : "Waiting for ISCEB Admin Panel approval"}
          </h3>
          <p style="margin: 0; font-size: 13px; color: #334155; line-height: 1.5;">
            Until an ISCEB Administrator approves your registration from the Admin Panel, you are not enrolled as an official ISCEB student. You can still browse and view classes in ${escapeHtml(contextLabel)}, but progress, tasks, exams, Discussion Box posting, and certificate generation remain locked.
          </p>
        </div>
        <button type="button" class="btn btn-outline btn-sm" data-nav="profile">Approval Status</button>
      </div>
    </div>
  `;
}

function registerOrSignInCustomStudent({ fullName, email, mobileNumber, organization, enrolledProgram, photoUrl }) {
  const cleanName = String(fullName || "").trim();
  const cleanEmail = String(email || "").trim();
  if (!cleanName) {
    showToast("Please enter your full name for your ISCEB student profile.", true);
    return false;
  }
  if (!cleanEmail || !cleanEmail.includes("@")) {
    showToast("Please enter a valid registered email address.", true);
    return false;
  }
  const normalizedEmail = cleanEmail.toLowerCase();
  const existingCustom = (state.customStudents || []).find(
    (s) => String(s.email || "").trim().toLowerCase() === normalizedEmail
  );
  let activeStudent = null;
  if (existingCustom) {
    existingCustom.fullName = cleanName;
    if (mobileNumber) existingCustom.mobileNumber = mobileNumber.trim();
    if (organization) existingCustom.organization = organization.trim();
    if (enrolledProgram) existingCustom.enrolledProgram = enrolledProgram.trim();
    if (photoUrl) existingCustom.photoUrl = photoUrl;
    if (!existingCustom.accountStatus) existingCustom.accountStatus = "PENDING_VERIFICATION";
    if (typeof existingCustom.isVerified !== "boolean") existingCustom.isVerified = false;
    state.activeUserId = existingCustom.id;
    activeStudent = existingCustom;
  } else {
    const serialNum = String(1000 + Math.floor(Math.random() * 8999));
    const newStudent = {
      id: `student-custom-${Date.now()}`,
      studentId: `ISCEB-2026-${serialNum}`,
      fullName: cleanName,
      email: cleanEmail,
      mobileNumber: String(mobileNumber || "").trim(),
      organization: String(organization || "").trim() || "ISCEB Registered Applicant",
      designation: "PGD Candidate",
      enrolledProgram: String(enrolledProgram || "").trim() || GUEST_USER.enrolledProgram,
      photoUrl: photoUrl || "",
      role: "STUDENT",
      accountStatus: "PENDING_VERIFICATION",
      isVerified: false
    };
    state.customStudents = [newStudent, ...(state.customStudents || [])];
    state.activeUserId = newStudent.id;
    activeStudent = newStudent;
  }
  pendingStudentPhotoDataUrl = "";
  saveState();
  syncAccountSwitcherOptions();
  render();
  if (activeStudent && isApprovedStudentUser(activeStudent)) {
    showToast(`Signed in as ${cleanName} (Approved ISCEB Student)`);
  } else if (!cloudUser) {
    showToast(`Saved on this device only! Tap 'Continue with Google Account Sync' so ${cleanName}'s registration appears on the Admin PC for approval.`, true);
  } else {
    showToast(`Registered as ${cleanName} — Pending ISCEB Admin approval before progress & certificates unlock.`);
  }
  if (activeStudent && cloudUser) {
    const authEmail = String(cloudUser.email || "").trim().toLowerCase();
    const stuEmail = String(activeStudent.email || "").trim().toLowerCase();
    const isAdminAuthEmail = authEmail === "www.mdnafiulislam@gmail.com" || authEmail === "amirul.islam@isceb.org";
    const isStuAdminEmail = stuEmail === "www.mdnafiulislam@gmail.com" || stuEmail === "amirul.islam@isceb.org";
    if (isAdminAuthEmail && !isStuAdminEmail) {
      pushLocalStudentToFirestoreByAdmin(activeStudent, { silent: false });
    } else if (!isAdminAuthEmail) {
      syncStudentAccountToFirestore(activeStudent);
    }
  }
  return true;
}

function syncAccountSwitcherOptions() {
  const select = document.getElementById("accountSwitcher");
  if (!select) return;
  const students = getAllSelectableStudents();
  select.innerHTML = [
    `<option value="${escapeHtml(GUEST_USER.id)}">Guest Preview — Sign in on Profile</option>`,
    ...students.map(
      (u) => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.fullName)} — ${escapeHtml(u.studentId || u.designation || "PGD Candidate")}</option>`
    )
  ].join("");
  syncAccountSwitcherUi();
}

function syncAccountSwitcherUi() {
  const select = document.getElementById("accountSwitcher");
  if (!select) return;
  const targetId = isAdminUser() ? GUEST_USER.id : state.activeUserId;
  if (Array.from(select.options).some((opt) => opt.value === targetId)) {
    select.value = targetId;
  }
}

async function rehydrateVerifiedAdminSession() {
  if (verifiedAdminSessionId) return verifiedAdminSessionId;
  if (adminSessionRehydratePromise) return adminSessionRehydratePromise;
  adminSessionRehydratePromise = (async () => {
    try {
      const verifiedId = await desktopAdminAuth.getValidatedSessionAdminId();
      verifiedAdminSessionId = verifiedId || null;
      if (verifiedAdminSessionId) {
        render();
      }
      return verifiedAdminSessionId;
    } catch (_) {
      verifiedAdminSessionId = null;
      return null;
    } finally {
      adminSessionRehydratePromise = null;
    }
  })();
  return adminSessionRehydratePromise;
}

const ADMIN_BACKGROUND_AUTO_LOGOUT_MS = 60 * 1000;
let adminHiddenAtMs = 0;

function clearSensitiveAdminNotices() {
  lastIssuedSecretNotice = "";
  lastIssuedOneTimeCodeValue = "";
}

function autoLogoutAdminOnExit(toastMessage = "") {
  adminHiddenAtMs = 0;
  const hadActiveAdmin = Boolean(verifiedAdminSessionId);
  desktopAdminAuth.clearSession();
  verifiedAdminSessionId = null;
  clearSensitiveAdminNotices();
  if (hadActiveAdmin) {
    desktopAdminAuthMode = "login";
    resetDesktopAdminOtpState(selectedLoginAdminId);
    render();
    if (toastMessage) {
      showToast(toastMessage);
    }
  }
}

function inferMediaMimeType(media) {
  if (media?.mimeType) return media.mimeType;
  const name = String(media?.fileName || "").toLowerCase();
  if (media?.type === "PDF" || name.endsWith(".pdf")) return "application/pdf";
  if (media?.type === "IMAGE") {
    if (name.endsWith(".png")) return "image/png";
    if (name.endsWith(".webp")) return "image/webp";
    return "image/jpeg";
  }
  if (media?.type === "AUDIO") {
    if (name.endsWith(".m4a")) return "audio/mp4";
    if (name.endsWith(".wav")) return "audio/wav";
    return "audio/mpeg";
  }
  if (media?.type === "VIDEO") {
    if (name.endsWith(".webm")) return "video/webm";
    return "video/mp4";
  }
  if (name.endsWith(".txt")) return "text/plain";
  if (name.endsWith(".csv")) return "text/csv";
  return "application/octet-stream";
}

let pdfJsLibPromise = null;

async function getPdfJsLib() {
  if (pdfJsLibPromise) return pdfJsLibPromise;
  pdfJsLibPromise = (async () => {
    const pdfjsLib = await import("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.8.69/pdf.min.mjs");
    if (pdfjsLib?.GlobalWorkerOptions) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.8.69/pdf.worker.min.mjs";
    }
    return pdfjsLib;
  })();
  return pdfJsLibPromise;
}

async function extractOrderedTextFromPdfBytes(bytes, onProgress = null) {
  const pdfjsLib = await getPdfJsLib();
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  const maxPages = Math.min(pdf.numPages, 60);
  const pageTexts = [];

  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    if (typeof onProgress === "function") onProgress(pageNum, maxPages);
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const rows = [];

    for (const item of content.items || []) {
      const str = String(item?.str || "");
      if (!str.trim()) continue;
      const tr = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
      const x = Number(tr[4] || 0);
      const y = Number(tr[5] || 0);
      const h = Math.max(8, Math.abs(Number(tr[3] || item.height || 10)));
      const w = Math.max(0, Number(item.width || 0));

      let targetRow = rows.find((r) => Math.abs(r.y - y) <= Math.max(3.5, h * 0.45));
      if (!targetRow) {
        targetRow = { y, spans: [] };
        rows.push(targetRow);
      }
      targetRow.spans.push({ x, w, str });
    }

    rows.sort((a, b) => b.y - a.y);
    const lineStrings = rows.map((row) => {
      row.spans.sort((a, b) => a.x - b.x);
      let line = "";
      let prevEnd = null;
      for (const sp of row.spans) {
        if (prevEnd !== null) {
          const gap = sp.x - prevEnd;
          if (gap > 12) line += "  ";
          else if (gap > 1.5 && !line.endsWith(" ") && !sp.str.startsWith(" ")) line += " ";
        }
        line += sp.str;
        prevEnd = sp.x + sp.w;
      }
      return line.trim();
    }).filter(Boolean);

    if (lineStrings.length) {
      pageTexts.push(lineStrings.join("\n"));
    }
  }

  return {
    text: pageTexts.join("\n\n"),
    numPages: pdf.numPages
  };
}

function renderPdfPageToCanvasCrisp(page, canvas, targetWidthCssPx, zoomRatio = 1) {
  const unscaled = page.getViewport({ scale: 1 });
  const baseScale = targetWidthCssPx / Math.max(unscaled.width, 1);
  const dpr = Math.min(3, Math.max(window.devicePixelRatio || 1, 1.5));
  const rawPixelScale = baseScale * dpr * Math.max(1, zoomRatio);
  // Keep total pixels safely within mobile browser canvas limits while staying ultra-sharp
  const maxDim = 4096;
  const maxScaleW = maxDim / Math.max(unscaled.width, 1);
  const maxScaleH = maxDim / Math.max(unscaled.height, 1);
  const renderScale = Math.max(1.8, Math.min(rawPixelScale, maxScaleW, maxScaleH));
  const viewport = page.getViewport({ scale: renderScale });
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext("2d");
  return page.render({ canvasContext: ctx, viewport }).promise;
}

async function renderPdfInlineIntoHost(hostEl, resolvedUrl, blob, zoomControls = null, tracking = null) {
  if (!hostEl) return;
  try {
    const pdfjsLib = await getPdfJsLib();
    const bytes = blob
      ? new Uint8Array(await blob.arrayBuffer())
      : new Uint8Array(await (await fetch(resolvedUrl)).arrayBuffer());
    const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
    const stage = document.createElement("div");
    stage.className = "pdf-canvas-stage";
    hostEl.innerHTML = `<div style="font-size: 12px; font-weight: 700; color: var(--navy); padding: 2px 4px 8px;">PDF Document • ${pdf.numPages} Page(s) • Pinch or tap + to zoom</div>`;
    hostEl.appendChild(stage);

    const maxPages = Math.min(pdf.numPages, 250);
    if (tracking && typeof tracking.onTotalPages === "function") {
      tracking.onTotalPages(pdf.numPages, maxPages);
    }
    if (typeof requestAnimationFrame === "function") {
      await new Promise((r) => requestAnimationFrame(r));
    }
    const baseCssWidth = Math.max(hostEl.clientWidth - 10, 320);
    const pageRecords = [];
    let renderChain = Promise.resolve();

    let pageObserver = null;
    if (tracking && typeof tracking.onPageViewed === "function" && typeof IntersectionObserver !== "undefined") {
      pageObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              const pNum = Number(entry.target.dataset.pageNum || 0);
              if (pNum > 0) tracking.onPageViewed(pNum, pdf.numPages, maxPages);
            }
          }
        },
        { root: hostEl, threshold: 0.35 }
      );
    }

    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const canvas = document.createElement("canvas");
      canvas.dataset.pageNum = String(pageNum);
      stage.appendChild(canvas);
      pageRecords.push({ page, canvas });
      await renderPdfPageToCanvasCrisp(page, canvas, baseCssWidth, 1.35);
      if (pageObserver) pageObserver.observe(canvas);
      if (pageNum === 1 && tracking && typeof tracking.onPageViewed === "function") {
        tracking.onPageViewed(1, pdf.numPages, maxPages);
      }
      if (pageNum % 6 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    if (zoomControls) {
      let currentZoom = 100;
      const applyZoom = (nextZoom) => {
        currentZoom = Math.max(100, Math.min(500, nextZoom));
        stage.style.width = `${currentZoom}%`;
        if (zoomControls.labelEl) zoomControls.labelEl.textContent = `${currentZoom}%`;
        const zoomFactor = currentZoom / 100;
        renderChain = renderChain.then(async () => {
          for (const rec of pageRecords) {
            if (!document.body.contains(rec.canvas)) return;
            await renderPdfPageToCanvasCrisp(rec.page, rec.canvas, baseCssWidth, Math.max(1.35, zoomFactor));
          }
        }).catch(() => {});
      };
      zoomControls.onZoomChange = applyZoom;
      applyZoom(100);
    }

    if (pdf.numPages > maxPages) {
      const note = document.createElement("div");
      note.style.cssText = "font-size: 12px; color: var(--muted); text-align: center; padding: 6px;";
      note.textContent = `Showing ${maxPages} of ${pdf.numPages} pages in in-app reader.`;
      hostEl.appendChild(note);
    }
  } catch (_) {
    if (tracking && typeof tracking.onFallbackOpened === "function") {
      tracking.onFallbackOpened();
    }
    const iframeUrl = `${resolvedUrl}${String(resolvedUrl).includes("#") ? "&" : "#"}toolbar=0&navpanes=0&scrollbar=1`;
    hostEl.innerHTML = `
      <iframe src="${escapeHtml(iframeUrl)}" title="PDF Preview" style="width: 100%; height: 62vh; border: 1px solid var(--border); border-radius: 8px; background: #fff;"></iframe>
      <div style="font-size: 12px; color: var(--muted); text-align: center; padding: 6px 4px;">
        Viewing inside in-app reader (downloads disabled for class materials).
      </div>
    `;
  }
}

function presentMediaPreviewModal(media, resolvedUrl, blob = null, options = {}) {
  const { classId = "", allowDownload = false } = options || {};
  const canDownload = Boolean(allowDownload) || isAdminUser();
  const title = media.title || media.fileName || "Study Material";
  const fileName = media.fileName || "study-material";
  const upperType = String(media.type || "").toUpperCase();
  const safeUrl = escapeHtml(resolvedUrl);
  const safeName = escapeHtml(fileName);
  const lowerName = fileName.toLowerCase();
  const isPdf = upperType === "PDF" || lowerName.endsWith(".pdf");
  const isVideo = upperType === "VIDEO" || /\.(mp4|webm|mov|mkv|3gp)$/i.test(lowerName);
  const isAudio = upperType === "AUDIO" || /\.(mp3|m4a|wav|aac|ogg|flac)$/i.test(lowerName);
  const isImage = upperType === "IMAGE" || /\.(png|jpe?g|webp|gif|bmp)$/i.test(lowerName);

  const trackEngagement = Boolean(classId && !isAdminUser() && canActiveUserRecordActivity());
  const engagementBarHtml = trackEngagement
    ? `<div id="mediaEngagementTrackerBar" style="background: #F4F7FC; border: 1px solid #C7D7EE; border-radius: 10px; padding: 6px 10px; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 11.5px; font-weight: 700; color: var(--navy); flex-shrink: 0;">
         <span id="mediaEngagementProgressLabel">Active Study Verification: Tracking...</span>
         <span id="mediaEngagementStateBadge" class="badge badge-ok">Active</span>
       </div>`
    : classId && !isAdminUser()
    ? `<div id="mediaEngagementTrackerBar" style="background: #FFFBEB; border: 1px solid #F59E0B; border-radius: 10px; padding: 6px 10px; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 11.5px; font-weight: 700; color: #92400E; flex-shrink: 0;">
         <span>Class View Only — Pending ISCEB Admin Approval (Progress Not Recorded)</span>
         <span class="badge badge-warn">Locked</span>
       </div>`
    : "";

  const zoomToolbarHtml = (isPdf || isImage)
    ? `
      <div class="media-zoom-toolbar" style="margin-bottom: 6px; padding: 6px 8px; flex-shrink: 0;">
        <span style="font-size: 11.5px; font-weight: 700; color: var(--navy);">Zoom (500%)</span>
        <div class="media-zoom-controls">
          <button type="button" class="btn btn-outline btn-sm" id="mediaZoomOutBtn" aria-label="Zoom out">−</button>
          <span id="mediaZoomLabel" style="min-width: 44px; text-align: center; font-size: 12px; font-weight: 800; color: var(--navy);">100%</span>
          <button type="button" class="btn btn-outline btn-sm" id="mediaZoomInBtn" aria-label="Zoom in">+</button>
          <button type="button" class="btn btn-outline btn-sm" id="mediaZoomResetBtn">Fit</button>
          <button type="button" class="btn btn-outline btn-sm" id="mediaFullscreenToggleBtn" aria-label="Toggle full screen">Full</button>
        </div>
      </div>
    `
    : "";

  const videoAttrs = canDownload
    ? `controls autoplay playsinline`
    : `controls controlsList="nodownload noplaybackrate" disablePictureInPicture oncontextmenu="return false;" autoplay playsinline`;
  const audioAttrs = canDownload
    ? `controls autoplay`
    : `controls controlsList="nodownload" oncontextmenu="return false;" autoplay`;
  const noDownloadSurfaceAttr = canDownload
    ? ""
    : ` oncontextmenu="return false;"`;
  const noDownloadClass = canDownload ? "" : " no-download-media-surface";

  let previewBody = "";
  if (isVideo) {
    previewBody = `<div class="${noDownloadClass.trim()}"${noDownloadSurfaceAttr}><video id="activeModalMediaPlayer" ${videoAttrs} src="${safeUrl}" style="width: 100%; max-height: 62vh; border-radius: 10px; background: #000;"></video></div>`;
  } else if (isAudio) {
    previewBody = `
      <div class="${noDownloadClass.trim()}"${noDownloadSurfaceAttr} style="background: var(--navy); color: #fff; border-radius: 12px; padding: 18px; margin-bottom: 12px;">
        <div style="font-weight: 800; color: var(--gold-soft); margin-bottom: 10px;">Audio Lecture: ${escapeHtml(title)}</div>
        <audio id="activeModalMediaPlayer" ${audioAttrs} src="${safeUrl}" style="width: 100%;"></audio>
      </div>
    `;
  } else if (isImage) {
    previewBody = `
      ${zoomToolbarHtml}
      <div class="pdf-canvas-pages${noDownloadClass}"${noDownloadSurfaceAttr}>
        <div id="imageZoomStage" class="pdf-canvas-stage">
          <img src="${safeUrl}" alt="${escapeHtml(title)}" draggable="false" style="width: 100%; height: auto; display: block; border-radius: 8px;" />
        </div>
      </div>
    `;
  } else if (isPdf) {
    previewBody = `
      ${zoomToolbarHtml}
      <div id="pdfCanvasHost" class="pdf-canvas-pages${noDownloadClass}"${noDownloadSurfaceAttr}>
        <div style="text-align: center; padding: 24px 12px; font-size: 13px; font-weight: 700; color: var(--navy);">
          Rendering Crisp Vector PDF...
        </div>
      </div>
    `;
  } else {
    previewBody = `
      <div class="${noDownloadClass.trim()}"${noDownloadSurfaceAttr} style="background: var(--surface-muted); border: 1px solid var(--border); border-radius: 12px; padding: 18px; text-align: center;">
        <div style="font-weight: 800; color: var(--navy); font-size: 15px; margin-bottom: 6px;">${escapeHtml(title)}</div>
        <div style="font-size: 12.5px; color: var(--muted); margin-bottom: 10px;">${safeName} • ${escapeHtml(media.fileSizeFormatted || formatBytes(media.fileSizeBytes))}</div>
        <p style="font-size: 12.5px; color: #334155; margin: 0;">${
          canDownload
            ? "Download this document to open it with your installed Word, Excel, or PowerPoint app, or open it in a new tab."
            : "In-app view-only mode: downloading class materials is disabled for students."
        }</p>
      </div>
    `;
  }

  const footerActionsHtml = canDownload
    ? `
        <a id="mediaOpenNewTabBtn" class="btn btn-outline btn-sm" href="${safeUrl}" target="_blank" rel="noopener">Open in New Tab</a>
        <a class="btn btn-gold btn-sm" href="${safeUrl}" download="${safeName}">Download File</a>
      `
    : `<span class="badge badge-navy" id="mediaInAppOnlyBadge">In-App View &amp; Study Only • Download Disabled</span>`;

  openModal(
    title,
    `
      ${engagementBarHtml}
      ${previewBody}
      <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; align-items: center; margin-top: 8px; flex-shrink: 0;">
        ${footerActionsHtml}
      </div>
      <div id="textPreviewContainer"${noDownloadSurfaceAttr}></div>
    `,
    { fullscreenReader: isPdf || isImage }
  );

  if (trackEngagement) {
    startActiveMediaEngagementSession(classId, { isPdf, isVideo, isAudio, isDocument: !isPdf && !isVideo && !isAudio });
  }

  const openNewTabBtn = document.getElementById("mediaOpenNewTabBtn");
  if (openNewTabBtn && trackEngagement && (isPdf || (!isVideo && !isAudio))) {
    openNewTabBtn.addEventListener("click", () => {
      noteStudentInteraction();
      activeNewTabMediaSession = {
        classId,
        startedAtMs: Date.now(),
        isPdf: Boolean(isPdf)
      };
      refreshModalEngagementLabel(classId, activeMediaEngagementFlags);
      showToast("Reading in New Tab — study time stays Active while you read!");
    });
  }

  const fullscreenToggleBtn = document.getElementById("mediaFullscreenToggleBtn");
  if (fullscreenToggleBtn) {
    const syncFullBtnLabel = () => {
      const isFull = document.getElementById("modalBackdrop")?.classList.contains("modal-fullscreen-reader");
      fullscreenToggleBtn.textContent = isFull ? "Normal" : "Full";
    };
    syncFullBtnLabel();
    fullscreenToggleBtn.addEventListener("click", () => {
      document.getElementById("modalBackdrop")?.classList.toggle("modal-fullscreen-reader");
      syncFullBtnLabel();
    });
  }

  const zoomOutBtn = document.getElementById("mediaZoomOutBtn");
  const zoomInBtn = document.getElementById("mediaZoomInBtn");
  const zoomResetBtn = document.getElementById("mediaZoomResetBtn");
  const zoomLabelEl = document.getElementById("mediaZoomLabel");

  if (isPdf) {
    const host = document.getElementById("pdfCanvasHost");
    if (host) {
      host.addEventListener("scroll", noteStudentInteraction, { passive: true });
    }
    const zoomController = { labelEl: zoomLabelEl, onZoomChange: null };
    let currentZoom = 100;
    const setPdfZoom = (next) => {
      currentZoom = Math.max(100, Math.min(500, next));
      if (zoomController.onZoomChange) zoomController.onZoomChange(currentZoom);
    };
    if (zoomInBtn) zoomInBtn.addEventListener("click", () => setPdfZoom(currentZoom + 75));
    if (zoomOutBtn) zoomOutBtn.addEventListener("click", () => setPdfZoom(currentZoom - 75));
    if (zoomResetBtn) zoomResetBtn.addEventListener("click", () => setPdfZoom(100));

    const pdfTracking = trackEngagement
      ? {
          onTotalPages: (total, renderedLimit) => {
            const cur = getClassProgress(classId);
            updateClassProgress(classId, { totalPdfPages: Math.max(Number(cur.totalPdfPages || 0), total) });
            refreshModalEngagementLabel(classId, { isPdf: true, renderedLimit });
          },
          onPageViewed: (pageNum, total, renderedLimit) => {
            noteStudentInteraction();
            const cur = getClassProgress(classId);
            const prevVisited = Array.isArray(cur.visitedPdfPages) ? cur.visitedPdfPages : [];
            const nextSet = new Set(prevVisited);
            nextSet.add(pageNum);
            const visited = Array.from(nextSet).sort((a, b) => a - b);
            const requiredPages = Math.min(total || renderedLimit || 1, 40);
            const allViewed = visited.length >= requiredPages;
            updateClassProgress(classId, {
              totalPdfPages: Math.max(Number(cur.totalPdfPages || 0), total || 0),
              visitedPdfPages: visited,
              isPdfConfirmed: Boolean(cur.isPdfConfirmed || allViewed)
            });
            refreshModalEngagementLabel(classId, { isPdf: true, renderedLimit });
          },
          onFallbackOpened: () => {
            const cur = getClassProgress(classId);
            if (!cur.isPdfConfirmed) {
              updateClassProgress(classId, { isPdfConfirmed: true });
            }
          }
        }
      : null;

    renderPdfInlineIntoHost(host, resolvedUrl, blob, zoomController, pdfTracking);
  } else if (isImage) {
    const imgStage = document.getElementById("imageZoomStage");
    let currentZoom = 100;
    const setImgZoom = (next) => {
      currentZoom = Math.max(100, Math.min(500, next));
      if (imgStage) imgStage.style.width = `${currentZoom}%`;
      if (zoomLabelEl) zoomLabelEl.textContent = `${currentZoom}%`;
    };
    if (zoomInBtn) zoomInBtn.addEventListener("click", () => setImgZoom(currentZoom + 75));
    if (zoomOutBtn) zoomOutBtn.addEventListener("click", () => setImgZoom(currentZoom - 75));
    if (zoomResetBtn) zoomResetBtn.addEventListener("click", () => setImgZoom(100));
    if (trackEngagement) {
      updateClassProgress(classId, { isPdfConfirmed: true });
      refreshModalEngagementLabel(classId, { isDocument: true });
    }
  } else if (isVideo || isAudio) {
    const player = document.getElementById("activeModalMediaPlayer");
    if (player && trackEngagement) {
      let maxSequentialSec = 0;
      let lastTime = 0;
      const syncPlaybackProgress = (forceComplete = false) => {
        const dur = Number(player.duration || 0);
        const nowPos = Number(player.currentTime || 0);
        if (nowPos - lastTime <= 12 && nowPos > maxSequentialSec) {
          maxSequentialSec = nowPos;
        }
        lastTime = nowPos;
        if (dur > 0 && Number.isFinite(dur)) {
          const pct = forceComplete
            ? Math.max(100, Math.round((maxSequentialSec / dur) * 100))
            : Math.min(100, Math.round((maxSequentialSec / dur) * 100));
          const cur = getClassProgress(classId);
          const nextMax = Math.max(Number(cur.maxPlaybackPercent || 0), pct);
          if (nextMax > Number(cur.maxPlaybackPercent || 0)) {
            updateClassProgress(classId, {
              maxPlaybackPercent: nextMax,
              lastPlaybackPositionMs: Math.round(nowPos * 1000)
            });
          }
          refreshModalEngagementLabel(classId, { isVideo, isAudio });
        }
      };
      player.addEventListener("play", () => {
        activeMediaIsPlaying = true;
        noteStudentInteraction();
        refreshModalEngagementLabel(classId, { isVideo, isAudio });
      });
      player.addEventListener("pause", () => {
        activeMediaIsPlaying = false;
        refreshModalEngagementLabel(classId, { isVideo, isAudio });
      });
      player.addEventListener("timeupdate", () => syncPlaybackProgress(false));
      player.addEventListener("ended", () => {
        activeMediaIsPlaying = false;
        syncPlaybackProgress(true);
      });
    }
  } else if (trackEngagement) {
    updateClassProgress(classId, { isPdfConfirmed: true });
    refreshModalEngagementLabel(classId, { isDocument: true });
  }

  if (blob && /\.(txt|csv|md|json|log)$/i.test(lowerName)) {
    blob.text().then((txt) => {
      const target = document.getElementById("textPreviewContainer");
      if (target) {
        target.innerHTML = `<pre style="margin-top: 12px; max-height: 45vh; overflow: auto; background: #0f172a; color: #f8fafc; padding: 12px; border-radius: 10px; font-size: 12px; white-space: pre-wrap;">${escapeHtml(txt.slice(0, 20000))}</pre>`;
      }
    }).catch(() => {});
  }
}

function isAuthorizedCloudAdminEmail(email) {
  const e = String(email || "").trim().toLowerCase();
  return e === "www.mdnafiulislam@gmail.com" || e === "amirul.islam@isceb.org";
}

async function writeChunkWithTimeout(chunkRef, payload, timeoutMs = 25_000, setDocFn) {
  let timer = null;
  try {
    await Promise.race([
      setDocFn(chunkRef, payload),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Chunk upload timed out (slow network). Retrying...")), timeoutMs);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function uploadChunksWithRetry(fb, fileId, rawBytes, label = "file", onProgress = null) {
  const { doc, setDoc, serverTimestamp } = fb.fsMod;
  const chunks = splitBytesIntoLessonFileChunks({
    fileId,
    bytes: rawBytes,
    authorUid: cloudUser.uid,
    serverTimestampToken: serverTimestamp()
  });
  let completedChunks = 0;
  const batchSize = 3;
  for (let start = 0; start < chunks.length; start += batchSize) {
    const end = Math.min(chunks.length, start + batchSize);
    const batch = [];
    for (let cIdx = start; cIdx < end; cIdx++) {
      const chunk = chunks[cIdx];
      batch.push(
        (async () => {
          let lastErr = null;
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              await writeChunkWithTimeout(doc(fb.db, "lesson_files", chunk.chunkId), chunk.payload, 25_000, setDoc);
              completedChunks += 1;
              if (typeof onProgress === "function") {
                onProgress(completedChunks, chunks.length);
              }
              return;
            } catch (err) {
              lastErr = err;
              const msg = String(err?.code || err?.message || "").toLowerCase();
              if (msg.includes("permission") || msg.includes("insufficient")) break;
              await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
            }
          }
          throw lastErr;
        })()
      );
    }
    await Promise.all(batch);
  }
  return chunks.length;
}

async function downloadChunksInParallelWithRetry(fb, cloudFileId, chunkCount) {
  const { doc, getDoc } = fb.fsMod;
  const total = Number(chunkCount || 0);
  const results = new Array(total);
  const batchSize = 4;
  for (let start = 0; start < total; start += batchSize) {
    const end = Math.min(total, start + batchSize);
    const batchPromises = [];
    for (let i = start; i < end; i++) {
      batchPromises.push(
        (async (idx) => {
          let lastErr = null;
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const snap = await getDoc(doc(fb.db, "lesson_files", `${cloudFileId}_${idx}`));
              if (!snap.exists()) {
                throw new Error(`Missing cloud chunk ${idx + 1}`);
              }
              const b64 = snap.data().dataBase64 || "";
              const bin = atob(b64);
              const arr = new Uint8Array(bin.length);
              for (let j = 0; j < bin.length; j++) arr[j] = bin.charCodeAt(j);
              results[idx] = arr;
              return;
            } catch (err) {
              lastErr = err;
              await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
            }
          }
          throw lastErr || new Error(`Failed loading chunk ${idx + 1}`);
        })(i)
      );
    }
    await Promise.all(batchPromises);
  }
  return results;
}

async function openSyncedCloudMedia(media, options = {}) {
  if (!media) return;
  const rawUrl = String(media.url || "").trim();
  if (/^https?:\/\//i.test(rawUrl)) {
    presentMediaPreviewModal(media, rawUrl, null, options);
    return;
  }

  const cachedBlob = await findMediaBlobForAttachmentInIdb(media);
  if (cachedBlob) {
    let cachedUrl = localAttachmentUrls.get(media.id);
    if (!cachedUrl) {
      cachedUrl = URL.createObjectURL(cachedBlob);
      localAttachmentUrls.set(media.id, cachedUrl);
    }
    presentMediaPreviewModal(media, cachedUrl, cachedBlob, options);
    return;
  }

  const cachedUrl = localAttachmentUrls.get(media.id);
  if (cachedUrl) {
    presentMediaPreviewModal(media, cachedUrl, null, options);
    return;
  }

  if (!media.cloudFileId || !media.cloudChunkCount) {
    const adminRepairHtml = isAdminUser()
      ? `<div style="display: grid; gap: 8px; padding-top: 6px; border-top: 1px solid var(--border);">
          <label class="btn btn-gold btn-sm" style="cursor: pointer; text-align: center;">
            Select File &amp; Sync to Cloud Now
            <input type="file" id="repairBrokenMediaInput" data-media-id="${escapeHtml(media.id || "")}" data-media-title="${escapeHtml(media.title || media.fileName || "")}" style="display: none;" accept=".pdf,image/*,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,audio/*,video/*" />
          </label>
          <button type="button" class="btn btn-outline btn-sm" style="color: var(--err); border-color: rgba(185,28,28,0.35);" data-modal-action="remove-unsynced-media" data-media-id="${escapeHtml(media.id || "")}">
            Remove Broken Entry from Catalog
          </button>
        </div>`
      : "";
    openModal(
      media.title || media.fileName || "File Not Synced Yet",
      `<div style="display: grid; gap: 12px; font-size: 13.5px;">
        <div style="background: #FEF3C7; border: 1px solid #FDE68A; border-radius: 10px; padding: 12px; color: #92400E;">
          <strong>This file has not been synced to Firebase Cloud yet.</strong><br/>
          It was uploaded on the Admin's original device before Google Cloud Sync finished uploading its chunks.
        </div>
        <p style="margin: 0; color: var(--muted);">
          Ask the Admin to open <strong>Google Cloud Sync</strong> on the device where they uploaded it (or re-upload this file under 18 MB / attach an HTTPS link) so it syncs automatically to all student phones.
        </p>
        ${adminRepairHtml}
      </div>`
    );
    return;
  }

  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) {
    pendingMediaAfterSignIn = { media, options };
    openModal(
      `Open ${media.fileName || "Study Material"}`,
      `<div style="display: grid; gap: 12px; font-size: 13.5px;">
        <p style="margin: 0; color: var(--text);">
          Sign in with your Google account once to securely download cloud-synced lecture materials (<strong>${escapeHtml(media.fileName || media.title || "PDF")}</strong>) from ISCEB Cloud.
        </p>
        <button type="button" class="btn btn-gold" data-action="signin-and-open-pending-media">
          Sign in with Google &amp; Open File
        </button>
      </div>`
    );
    return;
  }

  try {
    showToast(`Downloading ${media.fileName || "attachment"}...`);
    const chunks = await downloadChunksInParallelWithRetry(fb, media.cloudFileId, media.cloudChunkCount);
    const blob = new Blob(chunks, { type: inferMediaMimeType(media) });
    if (media.id) await saveMediaBlobToIdb(media.id, blob, { fileName: media.fileName, mimeType: blob.type });
    await saveMediaBlobToIdb(media.cloudFileId, blob, { fileName: media.fileName, mimeType: blob.type });
    const objUrl = URL.createObjectURL(blob);
    localAttachmentUrls.set(media.id || media.cloudFileId, objUrl);
    presentMediaPreviewModal(media, objUrl, blob, options);
  } catch (err) {
    showToast(`Unable to open cloud file: ${err.message || err}`, true);
  }
}

function getUserProgressMap() {
  const uid = getActiveUser().id;
  if (!state.progressByUser[uid]) state.progressByUser[uid] = {};
  return state.progressByUser[uid];
}

function getClassProgress(classId) {
  if (!canActiveUserRecordActivity()) {
    return {
      classId,
      completed: false,
      activeSeconds: 0,
      idleExcludedSeconds: 0,
      pdfReadingSeconds: 0,
      visitedPdfPages: [],
      totalPdfPages: 0,
      maxPlaybackPercent: 0,
      isPdfConfirmed: false,
      lastPlaybackPositionMs: 0,
      startTimeMs: 0,
      lastActiveTimeMs: 0,
      completionTimestamp: null,
      quizScore: null,
      quizPassed: false,
      localNotes: "",
      localAttachments: []
    };
  }
  const map = getUserProgressMap();
  const base = map[classId] || {};
  return {
    classId,
    completed: Boolean(base.completed),
    activeSeconds: Number(base.activeSeconds || 0),
    idleExcludedSeconds: Number(base.idleExcludedSeconds || 0),
    pdfReadingSeconds: Number(base.pdfReadingSeconds || 0),
    visitedPdfPages: Array.isArray(base.visitedPdfPages) ? base.visitedPdfPages : [],
    totalPdfPages: Number(base.totalPdfPages || 0),
    maxPlaybackPercent: Number(base.maxPlaybackPercent || 0),
    isPdfConfirmed: Boolean(base.isPdfConfirmed),
    lastPlaybackPositionMs: Number(base.lastPlaybackPositionMs || 0),
    startTimeMs: Number(base.startTimeMs || 0),
    lastActiveTimeMs: Number(base.lastActiveTimeMs || 0),
    completionTimestamp: base.completionTimestamp || null,
    quizScore: base.quizScore === undefined ? null : base.quizScore,
    quizPassed: Boolean(base.quizPassed),
    localNotes: base.localNotes || "",
    localAttachments: Array.isArray(base.localAttachments) ? base.localAttachments : []
  };
}

function updateClassProgress(classId, updater) {
  if (!canActiveUserRecordActivity()) return;
  const map = getUserProgressMap();
  const prev = getClassProgress(classId);
  map[classId] = { ...prev, ...updater, lastActiveTimeMs: Date.now() };
  saveState();
}

function noteStudentInteraction() {
  lastUserInteractionMs = Date.now();
}

function isExternalPdfTabReadingActive(classId = "") {
  if (!activeNewTabMediaSession) return false;
  if (classId && activeNewTabMediaSession.classId !== classId) return false;
  const elapsed = Date.now() - Number(activeNewTabMediaSession.startedAtMs || 0);
  return elapsed >= 0 && elapsed <= MAX_EXTERNAL_PDF_TAB_MS;
}

function isUserActivelyStudyingNow(requireMediaPlaying = false, classId = "") {
  const cid = classId || activeMediaEngagementClassId || "";
  if (!requireMediaPlaying && isExternalPdfTabReadingActive(cid)) {
    return true;
  }
  if (typeof document !== "undefined" && document.hidden) return false;
  if (requireMediaPlaying) return activeMediaIsPlaying;
  return Date.now() - lastUserInteractionMs < IDLE_THRESHOLD_MS;
}

function getLectureVerificationStatus(cls, prog) {
  const materials = getUniqueClassMaterials(cls);
  const hasPdf = materials.some((m) => String(m.type || "").toUpperCase() === "PDF" || String(m.fileName || "").toLowerCase().endsWith(".pdf"));
  const hasVideoOrAudio = materials.some((m) => {
    const t = String(m.type || "").toUpperCase();
    return t === "VIDEO" || t === "AUDIO";
  });
  const hasAnyMaterial = materials.length > 0;
  const totalPages = Number(prog.totalPdfPages || 0);
  const requiredPages = totalPages > 0 ? Math.min(totalPages, 40) : 0;
  const visitedCount = Array.isArray(prog.visitedPdfPages) ? prog.visitedPdfPages.length : 0;
  const pdfOk = !hasPdf || prog.isPdfConfirmed || (requiredPages > 0 && visitedCount >= requiredPages);
  const avOk = !hasVideoOrAudio || Number(prog.maxPlaybackPercent || 0) >= 80;
  const docOk = !hasAnyMaterial || hasPdf || hasVideoOrAudio || prog.isPdfConfirmed || Number(prog.pdfReadingSeconds || 0) >= 10;
  const materialOk = pdfOk && avOk && docOk;
  const quizOk = Boolean(prog.quizPassed);
  const readyToComplete = materialOk && quizOk;
  let materialLabel = "No attached files";
  if (hasPdf) {
    materialLabel = totalPages > 0
      ? `PDF ${Math.min(visitedCount, requiredPages)}/${requiredPages} pages`
      : (prog.isPdfConfirmed ? "PDF Read ✓" : "Open & read PDF");
  } else if (hasVideoOrAudio) {
    materialLabel = `Media ${Math.round(Number(prog.maxPlaybackPercent || 0))}% (80% req)`;
  } else if (hasAnyMaterial) {
    materialLabel = prog.isPdfConfirmed ? "Document Reviewed ✓" : "Open study file";
  }
  return { hasPdf, hasVideoOrAudio, hasAnyMaterial, materialOk, quizOk, readyToComplete, materialLabel };
}

function refreshModalEngagementLabel(classId, flags = {}) {
  const effectiveFlags = Object.keys(flags || {}).length ? flags : activeMediaEngagementFlags;
  const lbl = document.getElementById("mediaEngagementProgressLabel");
  const badge = document.getElementById("mediaEngagementStateBadge");
  if (!lbl || !badge) return;
  const prog = getClassProgress(classId);
  const extActive = isExternalPdfTabReadingActive(classId);
  const activeNow = isUserActivelyStudyingNow(Boolean(effectiveFlags.isVideo || effectiveFlags.isAudio), classId);
  if (effectiveFlags.isVideo || effectiveFlags.isAudio) {
    const pct = Math.round(Number(prog.maxPlaybackPercent || 0));
    lbl.textContent = `Watched: ${pct}% (80% required) • Active Time: ${formatSeconds(prog.activeSeconds)}`;
    badge.textContent = pct >= 80 ? "Verified ✓" : activeNow ? "Playing" : "Paused";
    badge.className = `badge ${pct >= 80 ? "badge-ok" : activeNow ? "badge-ok" : "badge-warn"}`;
  } else if (effectiveFlags.isPdf) {
    const total = Number(prog.totalPdfPages || 0);
    const req = total > 0 ? Math.min(total, 40) : 0;
    const seen = (prog.visitedPdfPages || []).length;
    const done = prog.isPdfConfirmed || (req > 0 && seen >= req);
    lbl.textContent = req > 0
      ? `PDF Pages Read: ${Math.min(seen, req)}/${req} • Active: ${formatSeconds(prog.activeSeconds)}${prog.idleExcludedSeconds ? ` (Idle ignored: ${formatSeconds(prog.idleExcludedSeconds)})` : ""}`
      : `Active Reading: ${formatSeconds(prog.activeSeconds)}${prog.idleExcludedSeconds ? ` (Idle ignored: ${formatSeconds(prog.idleExcludedSeconds)})` : ""}`;
    badge.textContent = extActive
      ? "Reading (New Tab)"
      : done
      ? "All Pages Read ✓"
      : activeNow
      ? "Active Reading"
      : "Paused (Idle)";
    badge.className = `badge ${done || activeNow ? "badge-ok" : "badge-warn"}`;
  } else {
    lbl.textContent = `Document Reviewed • Active Time: ${formatSeconds(prog.activeSeconds)}`;
    badge.textContent = extActive ? "Reading (New Tab)" : activeNow ? "Active" : "Paused (Idle)";
    badge.className = `badge ${activeNow ? "badge-ok" : "badge-warn"}`;
  }
}

function startActiveMediaEngagementSession(classId, flags = {}) {
  stopActiveMediaEngagementSession(false);
  activeMediaEngagementClassId = classId;
  activeMediaEngagementFlags = flags || {};
  activeMediaIsPlaying = Boolean(flags.isVideo || flags.isAudio);
  noteStudentInteraction();
  let lastTickMs = Date.now();
  let secSinceSync = 0;

  const flushTick = (forceSyncOnReturn = false) => {
    const now = Date.now();
    const rawDeltaSec = Math.floor((now - lastTickMs) / 1000);
    if (rawDeltaSec <= 0 && !forceSyncOnReturn) return;
    lastTickMs += rawDeltaSec * 1000;
    const deltaSec = Math.min(1800, Math.max(0, rawDeltaSec));

    if (deltaSec > 0) {
      if (
        activeNewTabMediaSession &&
        !document.hidden &&
        !activeNewTabMediaSession.didLeaveTab &&
        now - Number(activeNewTabMediaSession.startedAtMs || 0) > 15_000
      ) {
        activeNewTabMediaSession = null;
      }
      const cur = getClassProgress(classId);
      const extActive = !flags.isVideo && !flags.isAudio && isExternalPdfTabReadingActive(classId);
      const activeNow = isUserActivelyStudyingNow(Boolean(flags.isVideo || flags.isAudio), classId);

      if (extActive) {
        const capRemainSec = Math.max(0, Math.floor((MAX_EXTERNAL_PDF_TAB_MS - Math.max(0, now - activeNewTabMediaSession.startedAtMs - deltaSec * 1000)) / 1000));
        const activeCredit = Math.min(deltaSec, Math.max(deltaSec > 0 && capRemainSec > 0 ? capRemainSec : 0, 0));
        const idleOverCap = Math.max(0, deltaSec - activeCredit);
        const totalExternalSec = Math.round((now - activeNewTabMediaSession.startedAtMs) / 1000);
        updateClassProgress(classId, {
          activeSeconds: Number(cur.activeSeconds || 0) + activeCredit,
          pdfReadingSeconds: flags.isPdf || flags.isDocument ? Number(cur.pdfReadingSeconds || 0) + activeCredit : cur.pdfReadingSeconds,
          idleExcludedSeconds: Number(cur.idleExcludedSeconds || 0) + idleOverCap,
          isPdfConfirmed: Boolean(cur.isPdfConfirmed || totalExternalSec >= 8)
        });
      } else if (activeNow) {
        updateClassProgress(classId, {
          activeSeconds: Number(cur.activeSeconds || 0) + deltaSec,
          pdfReadingSeconds: flags.isPdf || flags.isDocument ? Number(cur.pdfReadingSeconds || 0) + deltaSec : cur.pdfReadingSeconds
        });
      } else {
        updateClassProgress(classId, {
          idleExcludedSeconds: Number(cur.idleExcludedSeconds || 0) + deltaSec
        });
      }
      secSinceSync += deltaSec;
    }

    refreshModalEngagementLabel(classId, flags);
    if (forceSyncOnReturn || secSinceSync >= 15) {
      secSinceSync = 0;
      syncStudentClassProgressToFirestore(classId);
    }
  };

  activeMediaEngagementFlushFn = flushTick;
  activeMediaEngagementTimer = setInterval(() => flushTick(false), 1000);
}

function stopActiveMediaEngagementSession(shouldSync = true) {
  const prevCid = activeMediaEngagementClassId;
  if (typeof activeMediaEngagementFlushFn === "function") {
    try { activeMediaEngagementFlushFn(false); } catch (_) {}
  }
  activeMediaEngagementFlushFn = null;
  activeMediaEngagementFlags = {};
  if (activeMediaEngagementTimer) {
    clearInterval(activeMediaEngagementTimer);
    activeMediaEngagementTimer = null;
  }
  activeMediaEngagementClassId = "";
  activeMediaIsPlaying = false;
  activeNewTabMediaSession = null;
  if (shouldSync && prevCid) {
    syncStudentClassProgressToFirestore(prevCid);
  }
}

function getOverallStats() {
  const user = getActiveUser();
  const activityAllowed = canActiveUserRecordActivity(user);
  const map = activityAllowed ? getUserProgressMap() : {};
  const totalSeconds = activityAllowed
    ? Object.values(map).reduce((sum, item) => sum + Number(item.activeSeconds || 0), 0)
    : 0;
  const attempts = activityAllowed ? (state.examAttemptsByUser[user.id] || []) : [];
  const assignmentSubmissions = activityAllowed ? (state.assignmentSubmissionsByUser[user.id] || {}) : {};
  const avgExam = attempts.length
    ? Math.round(attempts.reduce((s, a) => s + Number(a.percentage || 0), 0) / attempts.length)
    : 0;
  const part1Classes = state.classes.filter((c) => {
    const mod = state.modules.find((m) => m.id === c.moduleId);
    return mod?.part === "PART_1_BASIC";
  });
  const part2Classes = state.classes.filter((c) => {
    const mod = state.modules.find((m) => m.id === c.moduleId);
    return mod?.part === "PART_2_ADVANCE";
  });
  const part1Done = activityAllowed ? part1Classes.filter((c) => map[c.id]?.completed).length : 0;
  const part2Done = activityAllowed ? part2Classes.filter((c) => map[c.id]?.completed).length : 0;
  const eligibility = evaluateCertificateEligibility({
    classes: state.classes,
    completedMap: map,
    exams: state.exams,
    examAttempts: attempts,
    assignments: state.assignments,
    assignmentSubmissionsMap: assignmentSubmissions,
    isGuest: isGuestUser(user),
    isApprovedStudent: activityAllowed
  });
  const totalClasses = eligibility.totalClasses;
  const completedCount = eligibility.completedClasses;
  const percent = totalClasses > 0 ? Math.round((completedCount / totalClasses) * 100) : 0;
  return {
    totalClasses,
    completedCount,
    percent,
    totalSeconds,
    attempts,
    passedExamsCount: eligibility.passedExamsCount,
    totalExams: eligibility.totalExams,
    submittedAssignmentsCount: eligibility.submittedAssignmentsCount,
    totalAssignments: eligibility.totalAssignments,
    allClassesCompleted: eligibility.allClassesCompleted,
    allExamsPassed: eligibility.allExamsPassed,
    allAssignmentsSubmitted: eligibility.allAssignmentsSubmitted,
    certMissingReasons: eligibility.missingRequirements,
    avgExam,
    part1Total: part1Classes.length,
    part1Done,
    part2Total: part2Classes.length,
    part2Done,
    certEligible: eligibility.eligible
  };
}

function showToast(msg, isError = false) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.className = `toast show${isError ? " error" : ""}`;
  clearTimeout(el._timer);
  el._timer = setTimeout(() => {
    el.className = "toast";
  }, 3600);
}

function openModal(title, htmlContent, opts = {}) {
  const backdrop = document.getElementById("modalBackdrop");
  const titleEl = document.getElementById("modalTitle");
  const bodyEl = document.getElementById("modalBody");
  titleEl.textContent = title;
  bodyEl.innerHTML = htmlContent;
  backdrop.classList.toggle("modal-fullscreen-reader", Boolean(opts?.fullscreenReader));
  backdrop.classList.add("open");
}

function closeModal() {
  const closedMediaCid = activeMediaEngagementClassId;
  stopActiveMediaEngagementSession(true);
  if (examCountdownInterval) {
    clearInterval(examCountdownInterval);
    examCountdownInterval = null;
  }
  const bodyEl = document.getElementById("modalBody");
  if (bodyEl) {
    bodyEl.querySelectorAll("audio, video").forEach((el) => {
      try { el.pause(); } catch (_) {}
    });
    bodyEl.innerHTML = "";
  }
  examModalSession = null;
  const backdrop = document.getElementById("modalBackdrop");
  backdrop.classList.remove("open", "modal-fullscreen-reader");
  if (closedMediaCid) {
    const cls = state.classes.find((c) => c.id === closedMediaCid);
    const cur = getClassProgress(closedMediaCid);
    if (cls && !isAdminUser() && canActiveUserRecordActivity() && !cur.completed) {
      const ver = getLectureVerificationStatus(cls, cur);
      if (ver.readyToComplete) {
        updateClassProgress(closedMediaCid, { completed: true, completionTimestamp: Date.now() });
        syncStudentClassProgressToFirestore(closedMediaCid);
        showToast("Material & Mastery Check verified — Lecture marked complete!");
      }
    }
    if (state.currentView === "courses") render();
  }
}

function stopLiveCloudListeners() {
  while (liveCloudUnsubscribers.length) {
    const unsub = liveCloudUnsubscribers.pop();
    try {
      if (typeof unsub === "function") unsub();
    } catch (_) {}
  }
}

function mergeCloudDiscussionsIntoState(remoteThreads, remoteReplies) {
  const threads = Array.isArray(remoteThreads) ? remoteThreads : [];
  const replies = Array.isArray(remoteReplies) ? remoteReplies : [];
  const repliesByThread = new Map();
  replies.forEach((r) => {
    if (!r?.threadId) return;
    const list = repliesByThread.get(r.threadId) || [];
    list.push(r);
    repliesByThread.set(r.threadId, list);
  });

  const localById = new Map((state.discussions || []).map((t) => [t.id, t]));
  const merged = [];
  const seenIds = new Set();

  // Preserve welcome thread & unsynced local threads
  localById.forEach((local) => {
    if (local.id.startsWith("thread-isceb-welcome") || !threads.some((t) => t.id === local.id)) {
      const cloudForThread = repliesByThread.get(local.id) || [];
      const cloudIds = new Set(cloudForThread.map((r) => r.id));
      const combinedReplies = [
        ...cloudForThread,
        ...(local.replies || []).filter((r) => !cloudIds.has(r.id))
      ];
      merged.push({ ...local, replies: combinedReplies });
      seenIds.add(local.id);
    }
  });

  threads.forEach((remote) => {
    const localReplies = localById.get(remote.id)?.replies || [];
    const cloudForThread = repliesByThread.get(remote.id) || [];
    const cloudIds = new Set(cloudForThread.map((r) => r.id));
    const combinedReplies = cloudForThread.length
      ? [...cloudForThread, ...localReplies.filter((r) => !cloudIds.has(r.id))]
      : localReplies;
    merged.push({ ...remote, replies: combinedReplies });
    seenIds.add(remote.id);
  });

  state.discussions = normalizeDiscussions(merged);
}

async function syncDiscussionThreadToFirestore(thread) {
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) return false;
  try {
    const { doc, setDoc, serverTimestamp } = fb.fsMod;
    const payload = buildFirestoreDiscussionThreadPayload({
      id: thread.id,
      title: thread.title,
      question: thread.question,
      moduleTag: thread.moduleTag,
      authorUid: cloudUser.uid,
      authorName: thread.authorName,
      authorRole: thread.authorRole,
      isResolved: thread.isResolved,
      timestampMs: thread.timestampMs,
      serverTimestampToken: serverTimestamp()
    });
    await setDoc(doc(fb.db, "discussions", thread.id), payload);
    return true;
  } catch (err) {
    console.warn("Discussion thread sync skipped:", err?.message || err);
    return false;
  }
}

async function syncDiscussionReplyToFirestore(reply) {
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) return false;
  try {
    const { doc, setDoc, serverTimestamp } = fb.fsMod;
    const payload = buildFirestoreDiscussionReplyPayload({
      id: reply.id,
      threadId: reply.threadId,
      body: reply.body,
      authorUid: cloudUser.uid,
      authorName: reply.authorName,
      authorRole: reply.authorRole,
      timestampMs: reply.timestampMs,
      serverTimestampToken: serverTimestamp()
    });
    await setDoc(doc(fb.db, "discussions", reply.threadId, "replies", reply.id), payload);
    return true;
  } catch (err) {
    console.warn("Discussion reply sync skipped:", err?.message || err);
    return false;
  }
}

async function toggleDiscussionResolvedInFirestore(threadId, isResolved) {
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) return false;
  try {
    const { doc, updateDoc, serverTimestamp } = fb.fsMod;
    await updateDoc(doc(fb.db, "discussions", threadId), {
      isResolved: Boolean(isResolved),
      updatedAt: serverTimestamp()
    });
    return true;
  } catch (_) {
    return false;
  }
}

async function deleteDiscussionThreadInFirestore(threadId) {
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) return false;
  try {
    const { doc, deleteDoc } = fb.fsMod;
    await deleteDoc(doc(fb.db, "discussions", threadId));
    return true;
  } catch (_) {
    return false;
  }
}

async function deleteDiscussionReplyInFirestore(threadId, replyId) {
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) return false;
  try {
    const { doc, deleteDoc } = fb.fsMod;
    await deleteDoc(doc(fb.db, "discussions", threadId, "replies", replyId));
    return true;
  } catch (_) {
    return false;
  }
}

function startLiveCloudListeners(fb) {
  stopLiveCloudListeners();
  if (!fb || !fb.fsMod?.onSnapshot || !cloudUser) return;
  try {
    const { doc, collection, collectionGroup, onSnapshot } = fb.fsMod;
    const unsubManifest = onSnapshot(
      doc(fb.db, "curriculum_manifests", "live"),
      (snap) => {
        if (!snap.exists()) return;
        const m = snap.data();
        if (Number(m.versionCode || 0) >= Number(state.manifest.versionCode || 0)) {
          state.manifest = { ...state.manifest, ...m };
          saveState();
          updateChromeBadges();
        }
      },
      () => {}
    );
    const unsubCatalog = onSnapshot(
      doc(fb.db, "curriculum_catalogs", "live"),
      (snap) => {
        if (!snap.exists()) return;
        applyRemoteCatalogData(snap.data());
        saveState();
        updateChromeBadges();
        render();
      },
      () => {}
    );
    const unsubDiscussions = onSnapshot(
      collection(fb.db, "discussions"),
      (qs) => {
        cloudDiscussionThreadsCache = qs.docs.map((d) => ({ ...d.data(), id: d.id }));
        mergeCloudDiscussionsIntoState(cloudDiscussionThreadsCache, cloudDiscussionRepliesCache);
        saveState();
        updateChromeBadges();
        if (state.currentView === "discussions") render();
      },
      () => {}
    );
    const unsubReplies = onSnapshot(
      collectionGroup(fb.db, "replies"),
      (qs) => {
        cloudDiscussionRepliesCache = qs.docs.map((d) => ({ ...d.data(), id: d.id }));
        mergeCloudDiscussionsIntoState(cloudDiscussionThreadsCache, cloudDiscussionRepliesCache);
        saveState();
        updateChromeBadges();
        if (state.currentView === "discussions") render();
      },
      () => {}
    );
    const unsubOwnUser = onSnapshot(
      doc(fb.db, "users", cloudUser.uid),
      (snap) => {
        if (!snap.exists()) return;
        applyRemoteOwnUserApproval(snap.data());
      },
      () => {}
    );
    const unsubOwnCerts = onSnapshot(
      collection(fb.db, "users", cloudUser.uid, "certificates"),
      (qs) => {
        if (qs.empty) return;
        const active = getActiveUser();
        if (!active || active.id === GUEST_USER.id) return;
        let latest = null;
        qs.docs.forEach((d) => {
          const norm = normalizeCertificateRecord({ ...d.data(), certificateId: d.id });
          if (!latest || (norm.issueTimestamp || 0) >= (latest.issueTimestamp || 0)) {
            latest = norm;
          }
        });
        if (latest) {
          state.certificatesByUser[active.id] = latest;
          saveState();
          if (state.currentView === "learning" || state.currentView === "profile") render();
        }
      },
      () => {}
    );
    liveCloudUnsubscribers.push(unsubManifest, unsubCatalog, unsubDiscussions, unsubReplies, unsubOwnUser, unsubOwnCerts);
  } catch (_) {}
}

function applyRemoteOwnUserApproval(remoteData) {
  if (!remoteData || isAdminUser()) return;
  const active = getActiveUser();
  if (!active || active.id === GUEST_USER.id || active.role === "ADMIN") return;
  const remoteEmail = String(remoteData.email || "").trim().toLowerCase();
  const activeEmail = String(active.email || "").trim().toLowerCase();
  if (remoteEmail && activeEmail && remoteEmail !== activeEmail) return;

  const nextStatus = String(remoteData.accountStatus || "PENDING_VERIFICATION").toUpperCase();
  const nextVerified = Boolean(remoteData.isVerified);
  const wasApproved = isApprovedStudentUser(active);
  const updated = {
    ...active,
    studentId: remoteData.studentId || active.studentId,
    role: remoteData.role || active.role || "STUDENT",
    accountStatus: nextStatus,
    isVerified: nextVerified
  };
  const idx = (state.customStudents || []).findIndex((s) => s.id === active.id);
  if (idx >= 0) {
    state.customStudents[idx] = updated;
  } else {
    state.customStudents = [updated, ...(state.customStudents || [])];
  }
  const changed = active.accountStatus !== updated.accountStatus || Boolean(active.isVerified) !== nextVerified;
  if (changed) {
    saveState();
    syncAccountSwitcherOptions();
    updateChromeBadges();
    render();
    if (!wasApproved && isApprovedStudentUser(updated)) {
      showToast("Approved by ISCEB Admin! All coursework progress, exams, and certificates are now unlocked.");
      pullOwnStudentProgressFromFirestore().catch(() => {});
    } else if (wasApproved && !isApprovedStudentUser(updated)) {
      showToast("Your ISCEB student account was set to pending/suspended by Admin.", true);
    }
  }
}

async function initFirebaseSdk() {
  if (firebaseModules) {
    if (firebaseModules.auth?.authStateReady) {
      try {
        await firebaseModules.auth.authStateReady();
        cloudUser = firebaseModules.auth.currentUser || cloudUser;
      } catch (_) {}
    }
    return firebaseModules;
  }
  if (firebaseInitPromise) return firebaseInitPromise;

  firebaseInitPromise = (async () => {
    try {
      const [appMod, authMod, fsMod] = await Promise.all([
        import("https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js"),
        import("https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js"),
        import("https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js")
      ]);
      const app = appMod.getApps().length ? appMod.getApps()[0] : appMod.initializeApp(FIREBASE_WEB_OPTIONS);
      const auth = authMod.getAuth(app);
      const db = fsMod.getFirestore(app, FIREBASE_CONFIG.databaseId);
      firebaseModules = { app, auth, db, appMod, authMod, fsMod };

      authMod.getRedirectResult(auth).catch(() => {});

      authMod.onAuthStateChanged(auth, async (user) => {
        cloudUser = user || null;
        if (!user) {
          stopLiveCloudListeners();
          cloudRegisteredUsers = [];
          cloudUsersLoadedAt = 0;
          cloudUsersAccessNote = "";
        }
        updateChromeBadges();
        if (user) {
          await rehydrateVerifiedAdminSession();
          await syncAdminCredentialsFromCloud().catch(() => {});
          await warmMediaIdbKeysCache();
          syncStudentAccountToFirestore(getActiveUser()).catch(() => {});
          if (!isAdminUser() && !isGuestUser()) {
            await pullOwnStudentProgressFromFirestore().catch(() => {});
          }
          await syncFromCloudFirestore(true);
          startLiveCloudListeners(firebaseModules);
          if (pendingMediaAfterSignIn) {
            const pendingPayload = pendingMediaAfterSignIn;
            pendingMediaAfterSignIn = null;
            if (pendingPayload?.media) {
              openSyncedCloudMedia(pendingPayload.media, pendingPayload.options || {});
            } else {
              openSyncedCloudMedia(pendingPayload);
            }
          }
        }
      });

      if (typeof auth.authStateReady === "function") {
        await auth.authStateReady();
        cloudUser = auth.currentUser || cloudUser;
        updateChromeBadges();
      }
      return firebaseModules;
    } catch (err) {
      console.warn("Firebase JS SDK unavailable offline:", err);
      firebaseInitPromise = null;
      return null;
    }
  })();

  return firebaseInitPromise;
}

async function pushAdminCloudCredentialToFirestore(payload) {
  if (!payload || !payload.adminId) return false;
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser || !cloudUser.emailVerified) return false;
  const expectedEmail = officialAdminEmail(payload.adminId);
  if (!expectedEmail || String(cloudUser.email || "").trim().toLowerCase() !== expectedEmail.toLowerCase()) {
    return false;
  }
  try {
    const { doc, setDoc, serverTimestamp } = fb.fsMod;
    const version = Math.max(1, Number(payload.version || 1));
    const updatedAtMs = Math.max(1, Number(payload.updatedAtMs || Date.now()));
    await setDoc(doc(fb.db, "admin_credentials", payload.adminId), {
      adminId: payload.adminId,
      saltHex: payload.saltHex,
      hashHex: payload.hashHex,
      recoverySaltHex: payload.recoverySaltHex || "",
      recoveryHashHex: payload.recoveryHashHex || "",
      isClaimed: true,
      version,
      updatedAtMs,
      updatedAt: serverTimestamp()
    });
    await setDoc(doc(fb.db, "admin_auth_status", payload.adminId), {
      adminId: payload.adminId,
      isClaimed: true,
      version,
      updatedAtMs,
      updatedAt: serverTimestamp()
    });
    desktopAdminAuth.setCloudClaimedStatus(payload.adminId, true);
    return true;
  } catch (err) {
    console.warn("Could not sync admin credential to Firestore:", err?.message || err);
    return false;
  }
}

async function pushAdminOneTimeCodeToFirestore(cloudPayload) {
  if (!cloudPayload || !cloudPayload.targetAdminId) return false;
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) return false;
  try {
    const { doc, setDoc, serverTimestamp } = fb.fsMod;
    await setDoc(doc(fb.db, "admin_one_time_codes", cloudPayload.targetAdminId), {
      targetAdminId: cloudPayload.targetAdminId,
      saltHex: cloudPayload.saltHex,
      hashHex: cloudPayload.hashHex,
      used: false,
      usedAtMs: 0,
      issuedAtMs: Number(cloudPayload.issuedAtMs || Date.now()),
      expiresAtMs: Number(cloudPayload.expiresAtMs || Date.now() + 86400000),
      updatedAt: serverTimestamp()
    });
    return true;
  } catch (err) {
    console.warn("Could not sync Developer One-Time Code to Firestore:", err?.message || err);
    return false;
  }
}

async function syncAdminOneTimeCodeFromCloud(targetAdminId) {
  if (!targetAdminId) return false;
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) return false;
  try {
    const { doc, getDoc } = fb.fsMod;
    const snap = await getDoc(doc(fb.db, "admin_one_time_codes", targetAdminId));
    if (!snap.exists()) return false;
    const d = snap.data();
    return desktopAdminAuth.importCloudOneTimeCode({
      targetAdminId: d.targetAdminId || targetAdminId,
      saltHex: d.saltHex || "",
      hashHex: d.hashHex || "",
      used: d.used === true,
      usedAtMs: Number(d.usedAtMs || 0),
      issuedAtMs: Number(d.issuedAtMs || 0),
      expiresAtMs: Number(d.expiresAtMs || 0)
    });
  } catch (err) {
    console.warn("Could not fetch Developer One-Time Code from Firestore:", err?.message || err);
    return false;
  }
}

async function markAdminOneTimeCodeUsedInFirestore(targetAdminId) {
  if (!targetAdminId) return false;
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) return false;
  try {
    const { doc, updateDoc, serverTimestamp } = fb.fsMod;
    await updateDoc(doc(fb.db, "admin_one_time_codes", targetAdminId), {
      used: true,
      usedAtMs: Date.now(),
      updatedAt: serverTimestamp()
    });
    return true;
  } catch (_) {
    return false;
  }
}

async function syncAdminCredentialsFromCloud() {
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) return false;
  let updated = false;
  try {
    const { doc, getDoc } = fb.fsMod;
    const verifiedEmail = cloudUser.emailVerified ? String(cloudUser.email || "").trim().toLowerCase() : "";
    for (const adminId of ORDERED_ADMIN_IDS) {
      try {
        const statusSnap = await getDoc(doc(fb.db, "admin_auth_status", adminId));
        const isClaimed = statusSnap.exists() && statusSnap.data()?.isClaimed === true;
        desktopAdminAuth.setCloudClaimedStatus(adminId, isClaimed);
        updated = true;
      } catch (_) {}

      const expectedEmail = officialAdminEmail(adminId).toLowerCase();
      if (verifiedEmail && expectedEmail && verifiedEmail === expectedEmail) {
        try {
          const credSnap = await getDoc(doc(fb.db, "admin_credentials", adminId));
          if (credSnap.exists()) {
            const d = credSnap.data();
            if (d && d.saltHex && d.hashHex) {
              const imported = desktopAdminAuth.importCloudCredentials({
                adminId: d.adminId || adminId,
                saltHex: d.saltHex,
                hashHex: d.hashHex,
                recoverySaltHex: d.recoverySaltHex || "",
                recoveryHashHex: d.recoveryHashHex || "",
                isClaimed: true,
                version: Number(d.version || 1),
                updatedAtMs: Number(d.updatedAtMs || 0)
              });
              if (imported) updated = true;
            }
          } else {
            const localPayload = desktopAdminAuth.exportCloudCredentialPayload(adminId);
            if (localPayload) {
              await pushAdminCloudCredentialToFirestore(localPayload);
              updated = true;
            }
          }
        } catch (err) {
          console.warn("Admin credential read failed:", err?.message || err);
        }
      }
    }
    if (updated && state.activeView === "admin") {
      render();
    }
    return updated;
  } catch (_) {
    return false;
  }
}

async function syncStudentClassProgressToFirestore(classId) {
  if (!classId || isAdminUser() || isGuestUser() || !canActiveUserRecordActivity()) return false;
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) return false;
  const authEmail = String(cloudUser.email || "").trim().toLowerCase();
  if (authEmail === "www.mdnafiulislam@gmail.com" || authEmail === "amirul.islam@isceb.org") {
    return false;
  }
  const prog = getClassProgress(classId);
  try {
    const { doc, getDoc, setDoc, updateDoc, serverTimestamp } = fb.fsMod;
    const ref = doc(fb.db, "users", cloudUser.uid, "progress", classId);
    const snap = await getDoc(ref);
    const isCreate = !snap.exists();
    const payload = buildFirestoreStudentProgressPayload({
      userId: cloudUser.uid,
      classId,
      progress: prog,
      isCreate,
      serverTimestampToken: serverTimestamp()
    });
    if (isCreate) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, payload);
    }
    lastProgressCloudSyncMap.set(classId, Date.now());
    return true;
  } catch (err) {
    console.warn("Student progress sync skipped:", err?.message || err);
    return false;
  }
}

async function syncExamAttemptToFirestore(attemptRecord) {
  if (!attemptRecord || isAdminUser() || isGuestUser() || !canActiveUserRecordActivity()) return false;
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) return false;
  try {
    const { doc, setDoc, serverTimestamp } = fb.fsMod;
    const attemptId = `web_${cloudUser.uid.slice(0, 10)}_${attemptRecord.examId}_${attemptRecord.timestamp || Date.now()}`.replace(/[^a-zA-Z0-9_-]/g, "_");
    const payload = buildFirestoreExamAttemptPayload({
      attemptId,
      examId: attemptRecord.examId,
      moduleId: attemptRecord.moduleId || "mod-1",
      studentId: cloudUser.uid,
      studentAnswers: attemptRecord.studentAnswers || {},
      scoreMarks: attemptRecord.scoredMarks,
      totalMarks: attemptRecord.totalMarks,
      percentage: attemptRecord.percentage,
      isPassed: attemptRecord.passed,
      startTimeMs: attemptRecord.startTimeMs || attemptRecord.timestamp,
      submittedTimeMs: attemptRecord.timestamp,
      isAutoSubmittedOnTimeout: attemptRecord.isAutoSubmittedOnTimeout,
      serverTimestampToken: serverTimestamp()
    });
    await setDoc(doc(fb.db, "exam_attempts", attemptId), payload);
    return true;
  } catch (err) {
    console.warn("Exam attempt cloud sync skipped:", err?.message || err);
    return false;
  }
}

async function pullOwnStudentProgressFromFirestore() {
  if (isAdminUser() || isGuestUser() || !canActiveUserRecordActivity()) return;
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) return;
  const activeId = getActiveUser().id;
  try {
    const { collection, getDocs } = fb.fsMod;
    const snap = await getDocs(collection(fb.db, "users", cloudUser.uid, "progress"));
    if (!state.progressByUser[activeId]) state.progressByUser[activeId] = {};
    snap.docs.forEach((d) => {
      const data = d.data() || {};
      const cid = data.classId || d.id;
      const local = state.progressByUser[activeId][cid] || {};
      const mergedPages = Array.from(
        new Set([...(Array.isArray(local.visitedPdfPages) ? local.visitedPdfPages : []), ...(Array.isArray(data.visitedPdfPages) ? data.visitedPdfPages : [])])
      ).sort((a, b) => a - b);
      state.progressByUser[activeId][cid] = {
        ...local,
        classId: cid,
        completed: Boolean(local.completed || data.status === "COMPLETED"),
        activeSeconds: Math.max(Number(local.activeSeconds || 0), Number(data.activeLearningSeconds || 0)),
        idleExcludedSeconds: Math.max(Number(local.idleExcludedSeconds || 0), Number(data.idleExcludedSeconds || 0)),
        pdfReadingSeconds: Math.max(Number(local.pdfReadingSeconds || 0), Number(data.pdfReadingSeconds || 0)),
        visitedPdfPages: mergedPages,
        totalPdfPages: Math.max(Number(local.totalPdfPages || 0), Number(data.totalPdfPages || 0)),
        maxPlaybackPercent: Math.max(Number(local.maxPlaybackPercent || 0), Number(data.maxPlaybackPercent || 0)),
        isPdfConfirmed: Boolean(local.isPdfConfirmed || data.isPdfConfirmed),
        quizScore: local.quizScore !== null && local.quizScore !== undefined
          ? Math.max(Number(local.quizScore), Number(data.quizScore ?? local.quizScore))
          : (data.quizScore ?? null),
        quizPassed: Boolean(local.quizPassed || data.quizPassed)
      };
    });
    saveState();
    render();
  } catch (_) {}
}

async function syncStudentAccountToFirestore(studentProfile, options = {}) {
  const { allowEmptyPhoto = false } = options || {};
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) return false;
  if (!studentProfile || studentProfile.id === GUEST_USER.id || studentProfile.role === "ADMIN" || isAdminUser()) {
    return false;
  }
  const authEmail = String(cloudUser.email || "").trim().toLowerCase();
  if (authEmail === "www.mdnafiulislam@gmail.com" || authEmail === "amirul.islam@isceb.org") {
    return false;
  }
  try {
    const { doc, getDoc, setDoc, updateDoc, serverTimestamp } = fb.fsMod;
    const ref = doc(fb.db, "users", cloudUser.uid);
    const snap = await getDoc(ref);
    const isCreate = !snap.exists();
    const existingRemoteData = snap.exists() ? (snap.data() || {}) : null;
    const existingRemotePhoto = existingRemoteData ? String(existingRemoteData.photoUrl || "") : "";
    const resolvedPhoto = allowEmptyPhoto
      ? ""
      : (studentProfile.photoUrl || existingRemotePhoto || cloudUser.photoURL || "");
    if (!allowEmptyPhoto && !studentProfile.photoUrl && existingRemotePhoto) {
      const idx = (state.customStudents || []).findIndex((s) => s.id === studentProfile.id);
      if (idx >= 0) {
        state.customStudents[idx] = { ...state.customStudents[idx], photoUrl: existingRemotePhoto };
        saveState();
      }
    }
    if (existingRemoteData) {
      applyRemoteOwnUserApproval(existingRemoteData);
    }
    const payload = buildFirestoreUserAccountPayload({
      uid: cloudUser.uid,
      studentId: studentProfile.studentId || `ISCEB-2026-${cloudUser.uid.slice(0, 6).toUpperCase()}`,
      fullName: studentProfile.fullName || cloudUser.displayName || "ISCEB Learner",
      email: studentProfile.email || cloudUser.email,
      photoUrl: resolvedPhoto,
      organization: studentProfile.organization || "",
      designation: studentProfile.designation || "PGD Candidate",
      mobileNumber: studentProfile.mobileNumber || "",
      enrolledProgram: studentProfile.enrolledProgram || GUEST_USER.enrolledProgram,
      isCreate,
      serverTimestampToken: serverTimestamp()
    });
    if (isCreate) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, payload);
    }
    return true;
  } catch (err) {
    console.warn("Cloud student profile sync skipped:", err?.message || err);
    return false;
  }
}

async function pushLocalStudentToFirestoreByAdmin(studentProfile, { silent = false, accountStatusOverride = null, isVerifiedOverride = null } = {}) {
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser || !isAuthorizedCloudAdminEmail(cloudUser.email)) {
    if (!silent) showToast("Sign in with an authorized Admin Google account first to sync this student to PC/Cloud.", true);
    return false;
  }
  if (!studentProfile || !studentProfile.email) return false;
  const stuEmail = String(studentProfile.email || "").trim().toLowerCase();
  if (stuEmail === "www.mdnafiulislam@gmail.com" || stuEmail === "amirul.islam@isceb.org") {
    if (!silent) showToast("Admin email accounts stay managed under Admin Governance (cannot overwrite admin UID as a student).", true);
    return false;
  }
  try {
    const { doc, getDoc, setDoc, updateDoc, serverTimestamp } = fb.fsMod;
    const rawKey = String(studentProfile.uid || studentProfile.studentId || stuEmail)
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 96);
    const safeDocId = rawKey.startsWith("local_") ? rawKey : `local_${rawKey || Date.now()}`;
    const ref = doc(fb.db, "users", safeDocId);
    const snap = await getDoc(ref);
    const isCreate = !snap.exists();
    const desiredStatus = accountStatusOverride || studentProfile.accountStatus || "PENDING_VERIFICATION";
    const desiredVerified = typeof isVerifiedOverride === "boolean" ? isVerifiedOverride : Boolean(studentProfile.isVerified);
    const basePayload = buildFirestoreUserAccountPayload({
      uid: safeDocId,
      studentId: studentProfile.studentId || `ISCEB-2026-${safeDocId.slice(-4).toUpperCase()}`,
      fullName: studentProfile.fullName || "ISCEB Learner",
      email: studentProfile.email,
      photoUrl: studentProfile.photoUrl || "",
      organization: studentProfile.organization || "",
      designation: studentProfile.designation || "PGD Candidate",
      mobileNumber: studentProfile.mobileNumber || "",
      enrolledProgram: studentProfile.enrolledProgram || GUEST_USER.enrolledProgram,
      isCreate,
      serverTimestampToken: serverTimestamp()
    });
    const finalPayload = {
      ...basePayload,
      accountStatus: desiredStatus,
      isVerified: desiredVerified,
      updatedAt: serverTimestamp()
    };
    if (isCreate) {
      finalPayload.createdAt = serverTimestamp();
      await setDoc(ref, finalPayload);
    } else {
      await updateDoc(ref, finalPayload);
    }
    if (Array.isArray(state.customStudents)) {
      state.customStudents = state.customStudents.map((s) => {
        if (s.id === studentProfile.id || String(s.email || "").trim().toLowerCase() === stuEmail) {
          return { ...s, uid: safeDocId, accountStatus: desiredStatus, isVerified: desiredVerified };
        }
        return s;
      });
      saveState();
    }
    await fetchCloudRegisteredUsers(false);
    render();
    if (!silent) showToast(`${studentProfile.fullName} synced to Cloud — now visible on PC & all admin devices!`);
    return safeDocId;
  } catch (err) {
    if (!silent) showToast(`Cloud student sync failed: ${err?.message || err}`, true);
    return false;
  }
}

async function fetchCloudRegisteredUsers(showResultToast = false) {
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) {
    cloudRegisteredUsers = [];
    cloudUsersAccessNote = "Sign in with an authorized Admin Google account to view cloud-registered students.";
    if (showResultToast) showToast("Sign in with Google first to load cloud-registered students.", true);
    return [];
  }
  try {
    const { collection, getDocs } = fb.fsMod;
    const snap = await getDocs(collection(fb.db, "users"));
    const rows = snap.docs.map((d) => {
      const data = d.data() || {};
      return {
        uid: data.uid || d.id,
        studentId: data.studentId || "",
        fullName: data.fullName || "ISCEB Learner",
        email: data.email || "",
        mobileNumber: data.mobileNumber || "",
        organization: data.organization || "",
        designation: data.designation || "PGD Candidate",
        enrolledProgram: data.enrolledProgram || GUEST_USER.enrolledProgram,
        role: data.role || "STUDENT",
        accountStatus: data.accountStatus || "PENDING_VERIFICATION",
        isVerified: Boolean(data.isVerified),
        photoUrl: data.photoUrl || "",
        source: "CLOUD"
      };
    });
    rows.sort((a, b) => String(a.fullName || "").localeCompare(String(b.fullName || "")));

    const nextProgressByUid = new Map();
    const nextExamsByUid = new Map();
    try {
      const attSnap = await getDocs(collection(fb.db, "exam_attempts"));
      attSnap.docs.forEach((ad) => {
        const a = ad.data() || {};
        if (!a.studentId) return;
        if (!nextExamsByUid.has(a.studentId)) nextExamsByUid.set(a.studentId, []);
        nextExamsByUid.get(a.studentId).push(a);
      });
    } catch (_) {}

    await Promise.all(
      rows
        .filter((r) => (r.role || "STUDENT") === "STUDENT" && r.uid)
        .map(async (r) => {
          try {
            const pSnap = await getDocs(collection(fb.db, "users", r.uid, "progress"));
            const pList = pSnap.docs.map((pd) => ({ classId: pd.id, ...(pd.data() || {}) }));
            nextProgressByUid.set(r.uid, pList);
          } catch (_) {}
        })
    );

    cloudProgressByStudentUid = nextProgressByUid;
    cloudExamAttemptsByStudentUid = nextExamsByUid;
    cloudRegisteredUsers = rows;
    cloudUsersLoadedAt = Date.now();
    cloudUsersAccessNote = "";
    await fetchCloudCertificates(false).catch(() => {});
    if (showResultToast) {
      const studentCount = rows.filter((r) => r.role === "STUDENT").length;
      showToast(`Loaded ${studentCount} registered student(s) & live learning reports from Firestore.`);
    }
    render();
    return rows;
  } catch (err) {
    cloudUsersAccessNote = "Admin Google account (www.mdnafiulislam@gmail.com or amirul.islam@isceb.org) required to list all students.";
    if (showResultToast) showToast(cloudUsersAccessNote, true);
    return [];
  }
}

function normalizeCertificateRecord(raw = {}) {
  if (!raw || typeof raw !== "object") return null;
  const serial = String(raw.serial || raw.certificateId || "").trim();
  const isDemo = Boolean(raw.isDemo);
  const rawStatus = String(raw.status || "").toUpperCase();
  const hasExplicitFlags = typeof raw.ceoSigned === "boolean" || typeof raw.founderSigned === "boolean";
  const ceoSigned = isDemo ? true : (typeof raw.ceoSigned === "boolean" ? raw.ceoSigned : (!hasExplicitFlags && rawStatus === "VALID"));
  const founderSigned = isDemo ? true : (typeof raw.founderSigned === "boolean" ? raw.founderSigned : (!hasExplicitFlags && rawStatus === "VALID"));
  const signatureCount = (ceoSigned ? 1 : 0) + (founderSigned ? 1 : 0);
  let status = rawStatus;
  if (isDemo) {
    status = "VALID";
  } else if (status !== "REVOKED") {
    status = signatureCount === 2 ? "VALID" : signatureCount === 1 ? "PARTIALLY_SIGNED" : "PENDING_SIGNATURES";
  }
  return {
    serial,
    certificateId: serial,
    studentUid: String(raw.studentUid || raw.studentId || ""),
    studentId: String(raw.studentCode || raw.studentId || ""),
    studentCode: String(raw.studentCode || raw.studentId || ""),
    recipientName: String(raw.recipientName || raw.studentName || "ISCEB Candidate"),
    studentName: String(raw.studentName || raw.recipientName || "ISCEB Candidate"),
    courseTitle: String(raw.courseTitle || "Post Graduate Diploma (PGD) in Supply Chain Management (SCM)"),
    issuedDate: String(raw.issuedDate || raw.issueDate || new Date().toISOString().slice(0, 10)),
    issueDate: String(raw.issueDate || raw.issuedDate || new Date().toISOString().slice(0, 10)),
    issueTimestamp: Number(raw.issueTimestamp || Date.now()),
    institutionName: String(raw.institutionName || "Institute of Supply Chain Excellence Bangladesh (ISCEB)"),
    officialWebsite: String(raw.officialWebsite || "https://mdnafiulislam1234.github.io/isceb-app-live/"),
    authorizedSigner: String(raw.authorizedSigner || "Hasina Akter Khan & Md. Amirul Islam"),
    completedClassesCount: Number(raw.completedClassesCount || 48),
    totalRequiredClasses: Number(raw.totalRequiredClasses || 48),
    status,
    ceoSigned,
    ceoSignedBy: String(raw.ceoSignedBy || ""),
    ceoSignedUid: String(raw.ceoSignedUid || ""),
    ceoSignedAtMs: Number(raw.ceoSignedAtMs || 0),
    founderSigned,
    founderSignedBy: String(raw.founderSignedBy || ""),
    founderSignedUid: String(raw.founderSignedUid || ""),
    founderSignedAtMs: Number(raw.founderSignedAtMs || 0),
    revocationReason: raw.revocationReason || null,
    revocationTimestamp: raw.revocationTimestamp || null,
    signatureCount,
    isFullySigned: status === "VALID" && ceoSigned && founderSigned,
    isDemo,
    source: raw.source || "LOCAL"
  };
}

function getMergedCertificatesForAdmin() {
  const bySerial = new Map();
  for (const raw of cloudCertificatesList || []) {
    const norm = normalizeCertificateRecord({ ...raw, source: "CLOUD" });
    if (norm && norm.serial) bySerial.set(norm.serial, norm);
  }
  for (const raw of Object.values(state.certificatesByUser || {})) {
    const norm = normalizeCertificateRecord(raw);
    if (!norm || !norm.serial) continue;
    if (!bySerial.has(norm.serial)) {
      bySerial.set(norm.serial, norm);
    }
  }
  return Array.from(bySerial.values()).sort((a, b) => {
    const rank = (c) => (c.status === "PENDING_SIGNATURES" ? 0 : c.status === "PARTIALLY_SIGNED" ? 1 : c.status === "VALID" ? 2 : 3);
    const diff = rank(a) - rank(b);
    return diff !== 0 ? diff : (b.issueTimestamp || 0) - (a.issueTimestamp || 0);
  });
}

async function fetchCloudCertificates(showResultToast = false) {
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) {
    if (showResultToast) showToast("Sign in with Google first to load cloud certificates.", true);
    return [];
  }
  try {
    const { collection, getDocs } = fb.fsMod;
    const snap = await getDocs(collection(fb.db, "certificates"));
    const rows = snap.docs
      .map((d) => normalizeCertificateRecord({ ...(d.data() || {}), certificateId: d.id, source: "CLOUD" }))
      .filter(Boolean);
    cloudCertificatesList = rows;
    cloudCertificatesLoadedAt = Date.now();
    if (showResultToast) {
      const pendingCount = rows.filter((c) => c.status !== "VALID" && c.status !== "REVOKED").length;
      showToast(`Loaded ${rows.length} cloud certificate(s) (${pendingCount} awaiting signatures).`);
    }
    return rows;
  } catch (err) {
    if (showResultToast) showToast("Admin Google account required to load cloud certificate queue.", true);
    return [];
  }
}

async function pushCertificateToFirestore(cert) {
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser || !cert) return false;
  const norm = normalizeCertificateRecord(cert);
  if (!norm || !norm.serial || norm.isDemo) return false;
  try {
    const { doc, setDoc, serverTimestamp } = fb.fsMod;
    const studentUid = cloudUser.uid;
    const payload = {
      certificateId: norm.serial,
      studentId: studentUid,
      studentCode: norm.studentCode || "",
      studentName: norm.recipientName,
      courseTitle: norm.courseTitle,
      issueDate: norm.issuedDate,
      issueTimestamp: norm.issueTimestamp,
      institutionName: norm.institutionName,
      officialWebsite: norm.officialWebsite,
      authorizedSigner: norm.authorizedSigner,
      status: "PENDING_SIGNATURES",
      ceoSigned: false,
      ceoSignedBy: "",
      ceoSignedUid: "",
      ceoSignedAtMs: 0,
      founderSigned: false,
      founderSignedBy: "",
      founderSignedUid: "",
      founderSignedAtMs: 0,
      revocationReason: null,
      revocationTimestamp: null,
      completedClassesCount: norm.completedClassesCount,
      totalRequiredClasses: norm.totalRequiredClasses,
      verificationUrl: norm.officialWebsite,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    await setDoc(doc(fb.db, "users", studentUid, "certificates", norm.serial), payload);
    await setDoc(doc(fb.db, "certificates", norm.serial), payload);
    return true;
  } catch (err) {
    return false;
  }
}

async function updateCertificateApprovalInFirestore(normCert) {
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser || !normCert || !normCert.serial) return false;
  try {
    const { doc, updateDoc, serverTimestamp } = fb.fsMod;
    const patch = {
      status: normCert.status,
      ceoSigned: Boolean(normCert.ceoSigned),
      ceoSignedBy: normCert.ceoSignedBy || "",
      ceoSignedUid: normCert.ceoSignedUid || "",
      ceoSignedAtMs: Number(normCert.ceoSignedAtMs || 0),
      founderSigned: Boolean(normCert.founderSigned),
      founderSignedBy: normCert.founderSignedBy || "",
      founderSignedUid: normCert.founderSignedUid || "",
      founderSignedAtMs: Number(normCert.founderSignedAtMs || 0),
      revocationReason: normCert.revocationReason || null,
      revocationTimestamp: normCert.revocationTimestamp || null,
      updatedAt: serverTimestamp()
    };
    await updateDoc(doc(fb.db, "certificates", normCert.serial), patch);
    if (normCert.studentUid) {
      await updateDoc(doc(fb.db, "users", normCert.studentUid, "certificates", normCert.serial), patch).catch(() => {});
    }
    return true;
  } catch (err) {
    return false;
  }
}

function isAuthorizedFounderApprover() {
  if (!isAdminUser()) return false;
  const active = getActiveUser();
  const email = String(active?.email || "").trim().toLowerCase();
  return active?.id === ADMIN_AMIRUL_ID || email === "amirul.islam@isceb.org";
}

async function approveCertificateSignatureByAdmin(serial) {
  if (!isAuthorizedFounderApprover()) {
    showToast("Only Md. Amirul Islam (Founder of ISCEB) is authorized to approve & attach certificate signatures.", true);
    return;
  }
  const activeAdmin = getActiveUser();
  const target = getMergedCertificatesForAdmin().find((c) => c.serial === serial);
  if (!target) {
    showToast("Certificate record not found.", true);
    return;
  }
  if (target.status === "REVOKED") {
    showToast("Reinstate this certificate before approving signatures.", true);
    return;
  }
  const nowMs = Date.now();
  const ceoName = state.settings.leftSignerName || "Hasina Akter Khan";
  const founderName = state.settings.authorizedSignerName || "Md. Amirul Islam";
  const signerUid = cloudUser?.uid || activeAdmin.id || "";
  const next = {
    ...target,
    ceoSigned: true,
    ceoSignedBy: ceoName,
    ceoSignedUid: signerUid,
    ceoSignedAtMs: nowMs,
    founderSigned: true,
    founderSignedBy: founderName,
    founderSignedUid: signerUid,
    founderSignedAtMs: nowMs,
    status: "VALID"
  };
  const normalized = normalizeCertificateRecord(next);

  const cloudIdx = cloudCertificatesList.findIndex((c) => c.serial === serial);
  if (cloudIdx >= 0) {
    cloudCertificatesList[cloudIdx] = { ...normalized, source: "CLOUD" };
  }
  Object.keys(state.certificatesByUser || {}).forEach((uid) => {
    if ((state.certificatesByUser[uid]?.serial || state.certificatesByUser[uid]?.certificateId) === serial) {
      state.certificatesByUser[uid] = normalized;
    }
  });
  saveState();

  const synced = cloudUser ? await updateCertificateApprovalInFirestore(normalized) : false;
  showToast(`Approved by ${founderName}! Both signatures attached — Certificate ${serial} is now VALID.${synced ? " (Synced to Cloud)" : ""}`);
  render();
}

async function toggleCertificateRevokeByAdmin(serial) {
  if (!isAdminUser()) {
    showToast("Admin sign-in required.", true);
    return;
  }
  const target = getMergedCertificatesForAdmin().find((c) => c.serial === serial);
  if (!target) return;
  const next = { ...target };
  if (next.status === "REVOKED") {
    next.status = "";
    next.revocationReason = null;
    next.revocationTimestamp = null;
  } else {
    next.status = "REVOKED";
    next.revocationReason = "Admin verification hold";
    next.revocationTimestamp = Date.now();
  }
  const normalized = normalizeCertificateRecord(next);
  const cloudIdx = cloudCertificatesList.findIndex((c) => c.serial === serial);
  if (cloudIdx >= 0) cloudCertificatesList[cloudIdx] = { ...normalized, source: "CLOUD" };
  Object.keys(state.certificatesByUser || {}).forEach((uid) => {
    if ((state.certificatesByUser[uid]?.serial || state.certificatesByUser[uid]?.certificateId) === serial) {
      state.certificatesByUser[uid] = normalized;
    }
  });
  saveState();
  if (cloudUser) await updateCertificateApprovalInFirestore(normalized);
  showToast(normalized.status === "REVOKED" ? `Certificate ${serial} revoked.` : `Certificate ${serial} reinstated (${normalized.status}).`);
  render();
}

function renderAdminDualSignatureQueueCard() {
  const certs = getMergedCertificatesForAdmin();
  const pendingCount = certs.filter((c) => c.status !== "REVOKED" && (!c.ceoSigned || !c.founderSigned)).length;
  const canApprove = isAuthorizedFounderApprover();
  const rightName = state.settings.authorizedSignerName || "Md. Amirul Islam";
  const rightTitle = state.settings.authorizedSignerTitle || "Founder of ISCEB";

  return `
    <div class="card" id="adminCertApprovalsSection" style="margin-bottom: 16px;">
      <div class="flex-header-between" style="margin-bottom: 10px;">
        <div>
          <span class="badge ${pendingCount > 0 ? "badge-warn" : "badge-ok"}">
            CERTIFICATE APPROVALS (${pendingCount} PENDING)
          </span>
          <h3 style="margin: 6px 0 2px; color: var(--navy);">Certificate Signature Approval Queue</h3>
          <p style="margin: 0; font-size: 12px; color: var(--muted);">
            Newly generated student certificates start unsigned (NOT VALID) until <strong>${escapeHtml(rightName)}</strong> approves. One approval attaches both official signatures (<strong>Hasina Akter Khan</strong> &amp; <strong>${escapeHtml(rightName)}</strong>) and validates the certificate. Temporary placeholder signatures are active until official PNGs are supplied.
          </p>
        </div>
        <button type="button" class="btn btn-outline btn-sm" data-action="refresh-cloud-certs">Refresh Cloud Certificates</button>
      </div>

      <div class="dual-sig-summary-box ${pendingCount === 0 ? "all-clear" : ""}" style="margin-bottom: 12px;">
        <div>
          <div style="font-size: 11px; font-weight: 800; color: var(--navy);">Authorized Approver</div>
          <div style="font-size: 13px; font-weight: 800; color: var(--navy);">${escapeHtml(rightName)} <span style="font-size: 11px; font-weight: 600; color: var(--muted);">• ${escapeHtml(rightTitle)}</span></div>
          ${!canApprove ? `<div style="font-size: 11px; font-weight: 700; color: #B45309; margin-top: 2px;">View-only access: Only Md. Amirul Islam (amirul.islam@isceb.org) can press Approve &amp; Sign.</div>` : ""}
        </div>
        <span class="badge ${pendingCount > 0 ? "badge-warn" : "badge-ok"}">${pendingCount > 0 ? `${pendingCount} Pending` : "All Approved"}</span>
      </div>

      ${
        certs.length === 0
          ? `<div style="font-size: 12.5px; color: var(--muted); padding: 10px 12px; border-radius: 10px; background: #F8FAFC; border: 1px dashed #CBD5E1;">
              No student certificates generated yet. When a student completes all lectures, exams, and assignments, their unsigned certificate notification will appear here automatically.
            </div>`
          : `<div style="display: grid; gap: 10px;">
              ${certs.map((c) => {
                const isPending = c.status === "PENDING_SIGNATURES" || c.status === "PARTIALLY_SIGNED";
                const pillClass = c.status === "VALID" ? "badge-ok" : c.status === "REVOKED" ? "badge-err" : "badge-warn";
                const pillText = c.status === "VALID"
                  ? "VALID (2/2)"
                  : c.status === "REVOKED"
                    ? "REVOKED"
                    : "PENDING APPROVAL";
                return `
                  <div class="dual-sig-cert-card ${isPending ? "is-pending" : ""}">
                    <div class="flex-header-between" style="align-items: flex-start;">
                      <div>
                        <div style="font-weight: 800; color: var(--navy); font-size: 14px;">${escapeHtml(c.recipientName)}</div>
                        <div style="font-size: 11.5px; color: var(--muted);">
                          <strong>${escapeHtml(c.serial)}</strong> • Issued ${escapeHtml(c.issuedDate)}${c.studentCode ? ` • ID: ${escapeHtml(c.studentCode)}` : ""}
                        </div>
                      </div>
                      <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                        <span class="badge ${c.source === "CLOUD" ? "badge-navy" : "badge-warn"}">${escapeHtml(c.source === "CLOUD" ? "Cloud" : "Local")}</span>
                        <span class="badge ${pillClass}">${pillText}</span>
                      </div>
                    </div>
                    <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;">
                      <span class="badge ${c.ceoSigned ? "badge-ok" : "badge-warn"}">Hasina Akter Khan (CEO): ${c.ceoSigned ? "Signed ✓" : "Pending"}</span>
                      <span class="badge ${c.founderSigned ? "badge-ok" : "badge-warn"}">Md. Amirul Islam (Founder): ${c.founderSigned ? "Signed ✓" : "Pending"}</span>
                    </div>
                    <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;">
                      ${
                        isPending
                          ? (canApprove
                              ? `<button type="button" class="btn btn-gold btn-sm" data-action="admin-approve-cert-both" data-serial="${escapeHtml(c.serial)}">Approve &amp; Sign (Attach Both Signatures)</button>`
                              : `<span class="badge badge-navy">Awaiting Md. Amirul Islam's Approval</span>`)
                          : ""
                      }
                      <button type="button" class="btn btn-outline btn-sm" data-action="admin-toggle-cert-revoke" data-serial="${escapeHtml(c.serial)}">${c.status === "REVOKED" ? "Reinstate" : "Revoke"}</button>
                    </div>
                  </div>
                `;
              }).join("")}
            </div>`
      }
    </div>
  `;
}

async function signInWithGoogleCloud() {
  const fb = await initFirebaseSdk();
  if (!fb) {
    showToast("Firebase SDK requires an active internet connection.", true);
    return;
  }
  const provider = new fb.authMod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    const cred = await fb.authMod.signInWithPopup(fb.auth, provider);
    cloudUser = cred.user;
    if (state.activeView === "admin") {
      await syncAdminCredentialsFromCloud().catch(() => {});
      showToast(`Google verified as ${cred.user.email}`);
      updateChromeBadges();
      render();
      await syncFromCloudFirestore(true).catch(() => {});
      return;
    }
    if (isGuestUser() && cred.user?.email) {
      registerOrSignInCustomStudent({
        fullName: cred.user.displayName || cred.user.email.split("@")[0],
        email: cred.user.email,
        organization: "ISCEB Google Verified Student",
        enrolledProgram: GUEST_USER.enrolledProgram,
        photoUrl: cred.user.photoURL || ""
      });
    } else if (!isGuestUser() && !isAdminUser()) {
      await syncStudentAccountToFirestore(getActiveUser());
      await pullOwnStudentProgressFromFirestore();
    }
    showToast(`Cloud connected as ${cred.user.email}`);
    await syncFromCloudFirestore(false);
    if (pendingMediaAfterSignIn) {
      const pendingPayload = pendingMediaAfterSignIn;
      pendingMediaAfterSignIn = null;
      if (pendingPayload?.media) {
        openSyncedCloudMedia(pendingPayload.media, pendingPayload.options || {});
      } else {
        openSyncedCloudMedia(pendingPayload);
      }
    }
    render();
  } catch (err) {
    const code = String(err?.code || "");
    if (code.includes("popup-blocked") || code.includes("operation-not-supported")) {
      try {
        showToast("Redirecting to Google Sign-In...");
        await fb.authMod.signInWithRedirect(fb.auth, provider);
        return;
      } catch (redirErr) {
        showToast(`Google Sign-In failed: ${redirErr.message || redirErr}`, true);
        return;
      }
    }
    showToast(`Google Sign-In paused: ${err.message || err}`, true);
  }
}

async function fetchVersionJson() {
  try {
    const versionUrl = resolveHostingUrl("version.json");
    const res = await fetch(`${versionUrl}?t=${Date.now()}`, { cache: "no-store" });
    if (res.ok) {
      remoteVersionInfo = await res.json();
    }
  } catch (_) {}
  try {
    const pwaRes = await fetch(`./pwa-version.json?t=${Date.now()}`, { cache: "no-store" });
    if (pwaRes.ok) {
      pwaBuildInfo = await pwaRes.json();
    }
  } catch (_) {}
  updateChromeBadges();
  if (state.currentView === "dashboard" || state.currentView === "admin" || state.currentView === "profile") {
    render();
  }
}

function mergeRemoteClassesSafely(remoteClasses) {
  if (!Array.isArray(remoteClasses) || !remoteClasses.length) return;
  if (isUploadingAdminMedia) return;
  const now = Date.now();
  for (const [k, ts] of recentlyUploadedMediaIds.entries()) {
    if (now - ts > 600_000) recentlyUploadedMediaIds.delete(k);
  }
  for (const [k, ts] of recentlyDeletedMediaIds.entries()) {
    if (now - ts > 600_000) recentlyDeletedMediaIds.delete(k);
  }
  const localById = new Map((state.classes || []).map((cls) => [cls.id, cls]));
  state.classes = remoteClasses.map((remoteCls) => {
    const localCls = localById.get(remoteCls.id);
    const filteredRemoteList = (Array.isArray(remoteCls.attachments) ? remoteCls.attachments : []).filter(
      (rm) => !recentlyDeletedMediaIds.has(rm?.id)
    );
    const cleanedRemoteCls = {
      ...remoteCls,
      attachments: filteredRemoteList,
      pdfMedia: remoteCls.pdfMedia && !recentlyDeletedMediaIds.has(remoteCls.pdfMedia.id) ? remoteCls.pdfMedia : null,
      audioMedia: remoteCls.audioMedia && !recentlyDeletedMediaIds.has(remoteCls.audioMedia.id) ? remoteCls.audioMedia : null,
      videoMedia: remoteCls.videoMedia && !recentlyDeletedMediaIds.has(remoteCls.videoMedia.id) ? remoteCls.videoMedia : null
    };
    if (!localCls) return cleanedRemoteCls;

    const canPreserveLocalAdminFiles = isAdminUser() || Boolean(desktopAdminAuth.getSummaries().some((s) => s.configured));
    const localPreserved = canPreserveLocalAdminFiles
      ? (localCls.attachments || []).filter((lm) => {
          if (!lm || recentlyDeletedMediaIds.has(lm.id)) return false;
          const alreadySyncedInRemote = filteredRemoteList.some((rm) => rm.id === lm.id && isCloudSyncedMedia(rm));
          if (alreadySyncedInRemote) return false;
          if (recentlyUploadedMediaIds.has(lm.id)) return true;
          if (localAttachmentBlobs.has(lm.id) || cachedMediaIdbKeys.has(lm.id)) {
            return true;
          }
          return false;
        })
      : [];

    if (!localPreserved.length) return cleanedRemoteCls;
    const mergedAttachments = [
      ...filteredRemoteList.filter((rm) => !localPreserved.some((lp) => lp.id === rm.id)),
      ...localPreserved
    ];
    return {
      ...cleanedRemoteCls,
      attachments: mergedAttachments,
      pdfMedia: cleanedRemoteCls.pdfMedia && isCloudSyncedMedia(cleanedRemoteCls.pdfMedia) ? cleanedRemoteCls.pdfMedia : localCls.pdfMedia || cleanedRemoteCls.pdfMedia,
      audioMedia: cleanedRemoteCls.audioMedia && isCloudSyncedMedia(cleanedRemoteCls.audioMedia) ? cleanedRemoteCls.audioMedia : localCls.audioMedia || cleanedRemoteCls.audioMedia,
      videoMedia: cleanedRemoteCls.videoMedia && isCloudSyncedMedia(cleanedRemoteCls.videoMedia) ? cleanedRemoteCls.videoMedia : localCls.videoMedia || cleanedRemoteCls.videoMedia
    };
  });
}

function applyRemoteCatalogData(c) {
  if (!c || typeof c !== "object") return;
  if (Array.isArray(c.modules) && c.modules.length) state.modules = c.modules;
  if (Array.isArray(c.classes) && c.classes.length) mergeRemoteClassesSafely(c.classes);
  if (c.settings) {
    state.settings = normalizeSettings({ ...state.settings, ...c.settings });
    try {
      if (c.settings.founderProfileJson) state.founderProfile = JSON.parse(c.settings.founderProfileJson);
      if (c.settings.developerProfileJson) state.developerProfile = sanitizeDeveloperProfile(JSON.parse(c.settings.developerProfileJson));
      if (c.settings.aboutIscebJson) state.aboutIsceb = normalizeAboutIsceb(JSON.parse(c.settings.aboutIscebJson));
      if (typeof c.settings.noticesJson === "string" && c.settings.noticesJson.trim()) {
        const remoteNotices = JSON.parse(c.settings.noticesJson);
        if (Array.isArray(remoteNotices)) {
          state.notices = normalizeNotices(remoteNotices);
        }
      }
      if (c.settings.examsJson) {
        const remoteExams = JSON.parse(c.settings.examsJson);
        if (Array.isArray(remoteExams) && remoteExams.length) {
          state.exams = remoteExams;
        }
      }
      if (c.settings.assignmentsJson) {
        const remoteAssignments = JSON.parse(c.settings.assignmentsJson);
        if (Array.isArray(remoteAssignments) && remoteAssignments.length) {
          state.assignments = remoteAssignments;
        }
      }
      if (c.settings.membersJson) {
        const remoteMembers = JSON.parse(c.settings.membersJson);
        if (Array.isArray(remoteMembers) && remoteMembers.length) {
          const amirul = remoteMembers.find((m) => m.id === "member-founder-amirul");
          const hasina = remoteMembers.find((m) => m.id === "member-hasina-khan");
          if (
            Number(c.versionCode || 0) <= 106 &&
            amirul &&
            hasina &&
            Number(amirul.displayOrder) === 1 &&
            Number(hasina.displayOrder) === 2
          ) {
            hasina.displayOrder = 1;
            amirul.displayOrder = 2;
          }
          remoteMembers.sort((a, b) => Number(a.displayOrder || 99) - Number(b.displayOrder || 99));
          state.members = remoteMembers;
        }
      }
    } catch (_) {}
  }
}

async function syncFromCloudFirestore(silent = false) {
  await fetchVersionJson();
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) {
    if (!silent) {
      showToast("Refreshed local + version.json release check. Sign in with Google to pull live Firestore docs.");
    }
    return;
  }
  try {
    await rehydrateVerifiedAdminSession();
    await warmMediaIdbKeysCache();
    const { doc, getDoc, collection, collectionGroup, getDocs } = fb.fsMod;
    const manifestSnap = await getDoc(doc(fb.db, "curriculum_manifests", "live"));
    const catalogSnap = await getDoc(doc(fb.db, "curriculum_catalogs", "live"));

    if (manifestSnap.exists()) {
      const m = manifestSnap.data();
      if (Number(m.versionCode || 0) >= Number(state.manifest.versionCode || 0)) {
        state.manifest = { ...state.manifest, ...m };
      }
    }
    if (catalogSnap.exists()) {
      applyRemoteCatalogData(catalogSnap.data());
    }
    try {
      const [discSnap, replySnap] = await Promise.all([
        getDocs(collection(fb.db, "discussions")),
        getDocs(collectionGroup(fb.db, "replies"))
      ]);
      cloudDiscussionThreadsCache = discSnap.docs.map((d) => ({ ...d.data(), id: d.id }));
      cloudDiscussionRepliesCache = replySnap.docs.map((d) => ({ ...d.data(), id: d.id }));
      mergeCloudDiscussionsIntoState(cloudDiscussionThreadsCache, cloudDiscussionRepliesCache);
    } catch (_) {}
    saveState();
    await recordAppInstallToFirestore();
    if (isAdminUser() || isAuthorizedCloudAdminEmail(cloudUser.email)) {
      await fetchCloudRegisteredUsers(false);
    }
    await fetchAppInstallStatsFromFirestore(false);
    updateChromeBadges();
    render();
    if (!silent) showToast(`Synced Live Cloud Curriculum (${state.manifest.versionTag})`);
  } catch (err) {
    if (!silent) showToast(`Cloud Sync note: ${err.message || "Permission or network issue"}`, true);
  }
}

async function pushCurriculumToFirestore({ versionTag, versionCode, releaseNotes, announcement, apkVersionName, apkVersionCode, apkUrl, skipPendingSync = false }) {
  state.manifest = {
    ...state.manifest,
    versionCode: Number(versionCode),
    versionTag,
    publishedTimestamp: Date.now(),
    publishedBy: `${getActiveUser().fullName} (${getActiveUser().designation})`,
    releaseNotes,
    announcement,
    latestApkVersionCode: Number(apkVersionCode),
    latestApkVersionName: apkVersionName,
    apkDownloadUrl: apkUrl
  };
  saveState();

  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) {
    showToast("Saved locally. Sign in via 'Google Cloud Sync' as www.mdnafiulislam@gmail.com to push to Firestore.");
    render();
    return false;
  }

  try {
    if (isAdminUser() && !skipPendingSync) {
      await syncAllPendingLocalMediaToCloud({ skipPublish: true, silentNoOp: true }).catch(() => {});
    }
    const { doc, getDoc, setDoc, updateDoc, serverTimestamp } = fb.fsMod;
    const manifestRef = doc(fb.db, "curriculum_manifests", "live");
    const catalogRef = doc(fb.db, "curriculum_catalogs", "live");
    const existingManifest = await getDoc(manifestRef);
    const existingCatalog = await getDoc(catalogRef);

    const manifestPayload = buildFirestoreManifestPayload({
      authorUid: cloudUser.uid,
      versionCode,
      versionTag,
      publishedBy: state.manifest.publishedBy,
      releaseNotes,
      announcement,
      latestApkVersionCode: apkVersionCode,
      latestApkVersionName: apkVersionName,
      apkDownloadUrl: apkUrl,
      isCreate: !existingManifest.exists(),
      serverTimestampToken: serverTimestamp()
    });

    const catalogPayload = buildFirestoreCatalogPayload({
      authorUid: cloudUser.uid,
      versionCode,
      modules: state.modules,
      classes: state.classes,
      settings: state.settings,
      exams: state.exams,
      assignments: state.assignments,
      founderProfile: state.founderProfile,
      developerProfile: state.developerProfile,
      members: state.members,
      aboutIsceb: state.aboutIsceb,
      notices: state.notices,
      isCreate: !existingCatalog.exists(),
      serverTimestampToken: serverTimestamp()
    });

    if (existingManifest.exists()) {
      await updateDoc(manifestRef, manifestPayload);
    } else {
      await setDoc(manifestRef, manifestPayload);
    }
    if (existingCatalog.exists()) {
      await updateDoc(catalogRef, catalogPayload);
    } else {
      await setDoc(catalogRef, catalogPayload);
    }
    showToast(`Published ${versionTag} live to Firebase Firestore! All devices will auto-sync.`);
    updateChromeBadges();
    render();
    return true;
  } catch (err) {
    showToast(`Firestore publish failed: ${err.message}`, true);
    updateChromeBadges();
    render();
    return false;
  }
}

function updateChromeBadges() {
  const stats = getOverallStats();
  const user = getActiveUser();
  const apkPortalUrl = resolveHostingUrl("apk.html");

  document.getElementById("navDashProgress").textContent = `${stats.percent}%`;
  const hasEarnedCert = stats.certEligible && Boolean(state.certificatesByUser[user.id]);
  document.getElementById("navCertStatus").textContent = hasEarnedCert ? "Issued" : stats.certEligible ? "Ready" : "Locked";
  document.getElementById("navMembersCount").textContent = String(state.members.length);
  const navNoticesCount = document.getElementById("navNoticesCount");
  if (navNoticesCount) {
    navNoticesCount.textContent = String((state.notices || []).length);
  }
  const navDiscussionCount = document.getElementById("navDiscussionCount");
  if (navDiscussionCount) {
    navDiscussionCount.textContent = String((state.discussions || []).length);
  }
  document.getElementById("navAdminRoleBadge").textContent = user.role === "ADMIN" ? "Admin" : isPendingStudentApproval(user) ? "Pending" : "Student";
  const navProfileBadge = document.getElementById("navProfileBadge");
  if (navProfileBadge) {
    navProfileBadge.textContent = isAdminUser()
      ? "Admin"
      : isGuestUser(user)
      ? "Guest"
      : isPendingStudentApproval(user)
      ? "Pending"
      : "Active";
  }
  document.getElementById("sidebarCurriculumVer").textContent = `Curriculum: ${state.manifest.versionTag || "v1.6.0"}`;

  const apkVerEl = document.getElementById("sidebarApkVer");
  if (remoteVersionInfo) {
    apkVerEl.textContent = `Latest APK: v${remoteVersionInfo.versionName} (${formatBytes(remoteVersionInfo.fileSizeBytes)})`;
  } else {
    apkVerEl.textContent = `Latest APK: v${state.manifest.latestApkVersionName || "1.6"}`;
  }

  const pwaStatusEl = document.getElementById("sidebarPwaStatus");
  if (pwaStatusEl && pwaBuildInfo?.buildId) {
    pwaStatusEl.textContent = `PWA Build: ${pwaBuildInfo.buildId}`;
  }

  const syncDot = document.getElementById("syncDot");
  const syncLabel = document.getElementById("syncStatusLabel");
  if (cloudUser) {
    syncDot.className = "sync-dot";
    syncLabel.textContent = `Cloud: ${cloudUser.email}`;
  } else {
    syncDot.className = "sync-dot offline";
    syncLabel.textContent = navigator.onLine ? "Local + Web Ready" : "Offline Mode";
  }

  const googleBtn = document.getElementById("googleSignInBtn");
  if (googleBtn) {
    googleBtn.textContent = cloudUser ? `Google: ${cloudUser.email.split("@")[0]}` : "Google Cloud Sync";
  }

  // Mobile Topbar & Bottom Bar syncing (matches Android Preview)
  const mobileTopTitle = document.getElementById("mobileTopTitle");
  const mobileTopSub = document.getElementById("mobileTopSubtitle");
  if (mobileTopTitle && mobileTopSub) {
    if (isAdminUser()) {
      mobileTopTitle.textContent = user.fullName;
      mobileTopSub.textContent = user.designation || "Administrator";
    } else if (isGuestUser(user)) {
      mobileTopTitle.textContent = "ISCEB";
      mobileTopSub.textContent = "Guest Preview • Sign in on Profile";
    } else if (isPendingStudentApproval(user)) {
      mobileTopTitle.textContent = "ISCEB";
      mobileTopSub.textContent = `${user.fullName} • Pending Admin Approval`;
    } else {
      mobileTopTitle.textContent = "ISCEB";
      mobileTopSub.textContent = `${user.fullName} • ${user.studentId || "PGD Candidate"}`;
    }
  }

  const mobileAdminPill = document.getElementById("mobileAdminLoginPill");
  const mobileAdminPillText = document.getElementById("mobileAdminPillText");
  if (mobileAdminPill && mobileAdminPillText) {
    mobileAdminPill.classList.toggle("admin-active", isAdminUser());
    mobileAdminPillText.textContent = isAdminUser() ? "ADMIN" : "LOGIN";
  }

  const mobileBadge = document.getElementById("mobileLearningBadge");
  if (mobileBadge) {
    mobileBadge.textContent = String(stats.completedCount);
    mobileBadge.style.display = stats.completedCount > 0 ? "grid" : "none";
  }

  const apkSidebarLink = document.getElementById("androidApkPortalLink");
  if (apkSidebarLink) apkSidebarLink.href = apkPortalUrl;
  const mobileShareApkBtn = document.getElementById("mobileShareApkBtn");
  if (mobileShareApkBtn) mobileShareApkBtn.href = apkPortalUrl;
}

function renderDashboard() {
  const stats = getOverallStats();
  const user = getActiveUser();
  const isGuest = isGuestUser(user);
  const guestUnlockedIds = isGuest ? getGuestUnlockedClassIds() : null;
  const globalClasses = sortClassesGlobally(state.classes.filter((c) => isAdminUser() || c.isPublished !== false));
  const candidatePool = isGuest ? globalClasses.filter((c) => guestUnlockedIds.has(c.id)) : globalClasses;
  const nextClass = candidatePool.find((c) => !getClassProgress(c.id).completed) || candidatePool[0] || globalClasses[0];
  const nextMod = state.modules.find((m) => m.id === nextClass?.moduleId);
  const apkUrl = remoteVersionInfo?.apkUrl || state.manifest.apkDownloadUrl || resolveHostingUrl("downloads/ISCEB-latest.apk");
  const apkLabel = remoteVersionInfo
    ? `v${remoteVersionInfo.versionName} (Build ${remoteVersionInfo.versionCode}) • ${formatBytes(remoteVersionInfo.fileSizeBytes)}`
    : `v${state.manifest.latestApkVersionName || "1.6"} (Build ${state.manifest.latestApkVersionCode || 7})`;

  return `
    ${renderPwaInstallBanner()}
    ${renderGuestPreviewBanner("the home dashboard")}
    ${renderPendingApprovalBanner("the home dashboard")}
    <div class="card card-navy hero-dashboard-grid">
      <div style="min-width: 0;">
        <span class="badge badge-gold">ISCEB Mobile & Web App • ${escapeHtml(state.manifest.versionTag || "v1.6.0")}</span>
        <h2 style="margin: 10px 0 6px; font-size: 22px; color: #fff; line-height: 1.25;">Welcome back, ${escapeHtml(user.fullName)}</h2>
        <p style="margin: 0 0 12px; color: #CBD5E1; font-size: 13.5px;">
          ${escapeHtml(user.designation)} • ${escapeHtml(user.organization)}
        </p>
        ${state.manifest.announcement ? `<div style="background: rgba(212,175,55,0.16); border: 1px solid rgba(212,175,55,0.45); border-radius: 10px; padding: 8px 12px; font-size: 12.5px; color: #F4E2A3; margin-bottom: 12px;">Notice: ${escapeHtml(state.manifest.announcement)}</div>` : ""}
        <div style="display: flex; gap: 10px; flex-wrap: wrap;">
          <button type="button" class="btn btn-gold" data-action="continue-class" data-class-id="${escapeHtml(nextClass?.id || "class-1")}">
            Resume Lecture ${escapeHtml(nextClass?.lectureCode || "01")}: ${escapeHtml(nextClass?.title || "")}
          </button>
          <a class="btn btn-outline" href="${escapeHtml(apkUrl)}" download="ISCEB-latest.apk" style="background: rgba(255,255,255,0.1); color: #fff; border-color: rgba(255,255,255,0.28);">
            Download Android APK (${escapeHtml(apkLabel)})
          </a>
        </div>
      </div>
      <div style="border-radius: 14px; overflow: hidden; border: 2px solid rgba(212,175,55,0.45); max-height: 200px;">
        <img src="./hero-supply-chain.jpg" alt="Global Supply Chain Network" style="width: 100%; height: 200px; object-fit: cover; display: block;" />
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-label">Course Completion</div>
        <div class="stat-value">${stats.completedCount} / ${stats.totalClasses}</div>
        <div class="progress-track" style="margin-top: 8px;"><div class="progress-fill" style="width: ${stats.percent}%;"></div></div>
        <div class="stat-sub">${stats.percent}% of 12 SCM Modules</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Part 1 & Part 2 Breakdown</div>
        <div class="stat-value">${stats.part1Done}/${stats.part1Total} • ${stats.part2Done}/${stats.part2Total}</div>
        <div class="stat-sub">Basic (Mod 1–6) • Advance (Mod 7–12)</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Verified Exams Passed</div>
        <div class="stat-value">${stats.passedExamsCount} / ${state.exams.length}</div>
        <div class="stat-sub">Average Assessment Score: ${stats.avgExam}%</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Active Study Time</div>
        <div class="stat-value">${formatSeconds(stats.totalSeconds)}</div>
        <div class="stat-sub">PGD Certificate: <span style="white-space: nowrap; font-weight: 700;">${stats.certEligible ? "Eligible" : "Locked"}</span></div>
      </div>
    </div>

    <div class="install-stats-strip">
      <div style="min-width: 0;">
        <div style="font-size: 13px; font-weight: 800; color: #0B2545;">App Installs &amp; Active Devices</div>
        <div style="font-size: 11.5px; color: #475569;">
          ${
            appInstallStats
              ? `Signed-in unique installs synced via cloud${appInstallStats.updatedAtMs ? ` • Updated ${escapeHtml(new Date(appInstallStats.updatedAtMs).toLocaleDateString())}` : ""}`
              : "Connect Google Cloud Sync to record &amp; view live signed-in install totals."
          }
        </div>
      </div>
      <div class="install-stats-pills">
        ${
          appInstallStats
            ? `
              <span class="install-pill total">Total: ${appInstallStats.totalInstalls}</span>
              <span class="install-pill">Android: ${appInstallStats.androidInstalls}</span>
              <span class="install-pill">PWA: ${appInstallStats.pwaInstalls}</span>
              <span class="install-pill">Web: ${appInstallStats.webInstalls}</span>
            `
            : `<button type="button" class="btn btn-outline btn-sm" data-action="refresh-install-stats">${cloudUser ? "Sync Install Count" : "Sign In to Sync"}</button>`
        }
      </div>
    </div>

    <div class="two-col-grid">
      <div class="card">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; gap: 8px; flex-wrap: wrap;">
          <h3 style="margin: 0; font-size: 16px; color: var(--navy);">Next Recommended Lecture</h3>
          <span class="badge badge-navy">${escapeHtml(nextMod ? `Module ${nextMod.number}` : "SCM")}</span>
        </div>
        <p style="margin: 0 0 6px; font-weight: 700; color: var(--navy);">${escapeHtml(nextClass?.title || "")}</p>
        <p style="margin: 0 0 12px; font-size: 13px; color: var(--muted);">${escapeHtml(nextClass?.summary || "")}</p>
        <button type="button" class="btn btn-primary btn-sm" data-action="continue-class" data-class-id="${escapeHtml(nextClass?.id || "class-1")}">Open Lecture Workspace</button>
      </div>

      <div class="card">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; gap: 8px; flex-wrap: wrap;">
          <h3 style="margin: 0; font-size: 16px; color: var(--navy);">ISCEB Executive Leadership</h3>
          <button type="button" class="btn btn-outline btn-sm" data-nav="directory">View Directory</button>
        </div>
        <div style="display: grid; gap: 10px; min-width: 0;">
          <div style="display: flex; align-items: center; gap: 12px; padding: 8px; border: 1.5px solid var(--gold); border-radius: 10px; background: #FFFDF7; min-width: 0;">
            <img src="./admin-amirul.webp" alt="Md. Amirul Islam" class="portrait-avatar" style="width: 52px; height: 52px; object-fit: cover; object-position: center 20%; border: 2px solid var(--gold);" />
            <div style="min-width: 0; flex: 1;">
              <div style="font-weight: 800; color: var(--navy); font-size: 13.5px;">${escapeHtml(state.founderProfile.name)}</div>
              <div style="font-size: 12px; color: var(--gold-dark); font-weight: 700;">${escapeHtml(state.founderProfile.designation)} • ${escapeHtml(state.founderProfile.additionalRole)}</div>
              <div style="font-size: 11.5px; color: var(--muted);">${escapeHtml(state.founderProfile.professionalIdentity)}</div>
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 12px; padding: 8px; border: 1.5px solid var(--dev-royal); border-radius: 10px; background: var(--dev-royal-bg); cursor: pointer; min-width: 0;" data-action="view-member" data-member-id="member-developer-nafiul">
            <img src="./admin-nafiul.webp" alt="Md. Nafiul Islam Nahin" class="portrait-avatar" style="width: 52px; height: 52px; object-fit: cover; object-position: center 20%; border: 2.5px solid var(--dev-royal);" />
            <div style="min-width: 0; flex: 1;">
              <div style="font-weight: 800; color: var(--navy); font-size: 13.5px;">${escapeHtml(state.developerProfile.name)}</div>
            <div style="font-size: 12px;" class="dev-accent-text">${escapeHtml(state.developerProfile.designation)}</div>
              <div style="font-size: 11px; color: var(--muted); line-height: 1.35;">${escapeHtml(state.developerProfile.headline || state.developerProfile.contactEmail)}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function generateClassQuiz(cls) {
  return [
    {
      q: `What is the core operational objective covered in "${cls.title}"?`,
      options: [
        cls.learningObjectives?.[0] || "End-to-end supply chain visibility, compliance, and cost optimization",
        "Eliminating supplier vendor qualification completely",
        "Disabling warehouse inventory tracking records",
        "Avoiding written Standard Operating Procedures"
      ],
      correct: 0
    },
    {
      q: `In professional ISCEB SCM practice, how should "${cls.title}" be documented?`,
      options: [
        "By keeping verbal agreements with zero audit trail",
        cls.learningObjectives?.[1] || "Through structured registers, KPI tracking, and verifiable governance documentation",
        "By bypassing finance & quality verification checkpoints",
        "By ignoring Incoterms and lead-time SLA buffers"
      ],
      correct: 1
    }
  ];
}

function getUniqueClassMaterials(cls) {
  if (!cls) return [];
  const classMaterials = [
    cls.pdfMedia,
    cls.audioMedia,
    cls.videoMedia,
    ...(cls.attachments || [])
  ].filter(Boolean);
  const seen = new Set();
  return classMaterials.filter((m) => {
    const key = m.id || `${m.fileName}_${m.url}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const ISCEB_THIN_ICONS = {
  book: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6.2C9.8 4.6 6.6 4.2 3.5 5.4V18.8C6.6 17.6 9.8 18 12 19.6C14.2 18 17.4 17.6 20.5 18.8V5.4C17.4 4.2 14.2 4.6 12 6.2Z"/><line x1="12" y1="6.2" x2="12" y2="19.6"/></svg>`,
  clipboardCheck: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="4.5" width="14" height="16.5" rx="2.4"/><rect x="8.5" y="2.5" width="7" height="3.6" rx="1.2"/><path d="M8.8 13.2L11.1 15.5L15.4 10.8"/></svg>`,
  megaphone: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 10.5H7.8L17.5 5.5V17.5L7.8 13.5H3.5V10.5Z"/><path d="M6.4 13.5L7.6 19.2"/><path d="M20 9.4L21.5 8.4"/><path d="M20 13.6L21.5 14.6"/></svg>`,
  chat: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5.5H20V15.5H10.5L6 19.5V15.5H4V5.5Z"/><line x1="7.5" y1="9.2" x2="16.5" y2="9.2"/><line x1="7.5" y1="12.2" x2="13.5" y2="12.2"/></svg>`,
  docEdit: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 3.5H6.8C5.8 3.5 5 4.3 5 5.3V18.7C5 19.7 5.8 20.5 6.8 20.5H15.2C16.2 20.5 17 19.7 17 18.7V13"/><line x1="8" y1="8.5" x2="13.5" y2="8.5"/><line x1="8" y1="12" x2="12.2" y2="12"/><path d="M14.2 15.8L20 10L18.2 8.2L12.4 14L12 16.2L14.2 15.8Z"/></svg>`,
  checklist: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.8" y="3.5" width="14.4" height="17" rx="2.2"/><line x1="8.2" y1="8.5" x2="15.8" y2="8.5"/><line x1="8.2" y1="12.2" x2="15.8" y2="12.2"/><line x1="8.2" y1="15.9" x2="12.8" y2="15.9"/></svg>`,
  trophy: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 4.5H16.5V10.5C16.5 13 14.5 15 12 15C9.5 15 7.5 13 7.5 10.5V4.5Z"/><path d="M7.5 6H5C4.2 6 3.5 6.7 3.5 7.5V8.5C3.5 10.1 4.8 11.4 6.4 11.4H7.5"/><path d="M16.5 6H19C19.8 6 20.5 6.7 20.5 7.5V8.5C20.5 10.1 19.2 11.4 17.6 11.4H16.5"/><line x1="12" y1="15" x2="12" y2="19.2"/><line x1="8.5" y1="19.2" x2="15.5" y2="19.2"/></svg>`,
  calendar: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.2"/><line x1="8" y1="3" x2="8" y2="7"/><line x1="16" y1="3" x2="16" y2="7"/><line x1="3.5" y1="9.8" x2="20.5" y2="9.8"/></svg>`,
  clock: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12L15 13.8"/></svg>`,
  chevronRight: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 6L15.5 12L9.5 18"/></svg>`,
  user: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8.2" r="3.6"/><path d="M5 19.5C5.6 15.8 8.4 13.8 12 13.8C15.6 13.8 18.4 15.8 19 19.5"/></svg>`,
  send: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 3.5L10 14.5"/><path d="M21 3.5L14.2 20.5L10 14.5L3.5 10.3L21 3.5Z"/></svg>`,
  search: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="16.4" y1="16.4" x2="20.5" y2="20.5"/></svg>`
};

function renderPageHeroBannerHtml({ title, subtitle, iconSvg, actionsHtml = "" }) {
  return `
    <div class="isceb-page-hero">
      <svg class="isceb-hero-ribbon" viewBox="0 0 800 180" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="iscebGoldRibbonGrad" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#D4AF37" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="#F5D36A" stop-opacity="0.90"/>
          </linearGradient>
        </defs>
        <path d="M350,180 C520,162 650,92 800,20 L800,82 C665,128 555,172 415,180 Z" fill="rgba(62,132,219,0.22)"/>
        <path d="M475,180 C615,160 705,112 800,56 L800,94 C720,132 645,168 535,180 Z" fill="url(#iscebGoldRibbonGrad)"/>
      </svg>
      <div class="isceb-hero-left">
        <div class="isceb-hero-icon-wrap">${iconSvg}</div>
        <div style="min-width: 0; flex: 1;">
          <h2 class="isceb-hero-title">${escapeHtml(title)}</h2>
          <p class="isceb-hero-sub">${escapeHtml(subtitle)}</p>
        </div>
      </div>
      ${actionsHtml ? `<div class="isceb-hero-actions">${actionsHtml}</div>` : ""}
    </div>
  `;
}

function renderCourses() {
  const q = state.searchQuery.trim().toLowerCase();
  const filteredModules = state.modules.filter((m) => {
    if (state.partFilter !== "ALL" && m.part !== state.partFilter) return false;
    if (!q) return true;
    const modMatch = m.title.toLowerCase().includes(q) || m.description.toLowerCase().includes(q);
    const clsMatch = state.classes.some(
      (c) => c.moduleId === m.id && (c.title.toLowerCase().includes(q) || c.summary.toLowerCase().includes(q) || c.lectureCode.includes(q))
    );
    return modMatch || clsMatch;
  });

  const isGuest = isGuestUser();
  const guestUnlockedIds = isGuest ? getGuestUnlockedClassIds() : null;
  const visibleClasses = sortClassesGlobally(
    state.classes.filter((c) => isAdminUser() || c.isPublished !== false)
  );
  const selectedClass = visibleClasses.find((c) => c.id === state.selectedClassId) || visibleClasses[0];
  const selectedIdx = visibleClasses.findIndex((c) => c.id === selectedClass?.id);
  const prevClass = selectedIdx > 0 ? visibleClasses[selectedIdx - 1] : null;
  const nextClass = selectedIdx >= 0 && selectedIdx < visibleClasses.length - 1 ? visibleClasses[selectedIdx + 1] : null;
  const selectedModule = state.modules.find((m) => m.id === selectedClass?.moduleId);
  const prog = selectedClass ? getClassProgress(selectedClass.id) : null;
  const quiz = selectedClass ? generateClassQuiz(selectedClass) : [];
  const timerRunning = activeTimerInterval && activeTimerInterval._classId === selectedClass?.id;

  if (courseDetailOpen && selectedClass) {
    if (isGuest && !guestUnlockedIds.has(selectedClass.id)) {
      return `
        <div class="lecture-detail-topbar">
          <button type="button" class="btn btn-outline btn-sm" data-action="back-to-modules">
            &larr; All Modules &amp; Classes
          </button>
        </div>
        <div class="card" id="guestLockedClassGate" style="max-width: 560px; margin: 20px auto; text-align: center; border: 1.5px solid #CBD5E1; padding: 28px 22px;">
          <div style="width: 54px; height: 54px; border-radius: 50%; background: #F1F5F9; display: grid; place-items: center; margin: 0 auto 12px; font-size: 24px;">🔒</div>
          <span class="badge badge-guest-locked">LOCKED IN GUEST PREVIEW</span>
          <h2 style="margin: 10px 0 8px; color: var(--navy); font-size: 20px;">This class is locked for Guest Preview</h2>
          <p style="margin: 0 0 16px; color: #475569; font-size: 13.5px; line-height: 1.55;">
            Guest Preview includes only the first <strong>3 demo classes (Lectures 01–03)</strong>. Sign in or register as an ISCEB student on your Profile to unlock all remaining classes.
          </p>
          <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
            <button type="button" class="btn btn-primary" data-nav="profile">Sign In / Register to Unlock</button>
            <button type="button" class="btn btn-outline" data-action="back-to-modules">Back to Modules</button>
          </div>
        </div>
      `;
    }

    const uniqueMaterials = getUniqueClassMaterials(selectedClass);
    const unsyncedAdminLocalCount = uniqueMaterials.filter(
      (m) => !/^https?:\/\//i.test(String(m.url || "")) && (!m.cloudFileId || !m.cloudChunkCount)
    ).length;
    const ver = getLectureVerificationStatus(selectedClass, prog);
    const activeNow = timerRunning ? isUserActivelyStudyingNow(false) : false;
    const idleNote = prog.idleExcludedSeconds > 0 ? ` • Idle Ignored: ${formatSeconds(prog.idleExcludedSeconds)}` : "";
    const activityLocked = !canActiveUserRecordActivity();
    const isNextLockedForGuest = Boolean(isGuest && nextClass && !guestUnlockedIds.has(nextClass.id));

    return `
      ${
        isGuest
          ? `<div class="guest-demo-banner" id="guestDemoLectureBanner" style="padding: 10px 14px;">
              <strong style="color: var(--navy); font-size: 12.5px;">Guest Free Demo Class</strong>
              <span style="color: #475569; font-size: 12px;"> • Only the first 3 classes are unlocked in Guest Preview. Sign in on Profile for full access.</span>
            </div>`
          : renderPendingApprovalBanner("this class")
      }
      <div class="lecture-detail-topbar">
        <button type="button" class="btn btn-outline btn-sm" data-action="back-to-modules">
          &larr; All Modules &amp; Classes
        </button>
        <div style="display: flex; gap: 6px; flex-wrap: wrap;">
          ${
            prevClass
              ? `<button type="button" class="btn btn-outline btn-sm" data-action="select-class" data-class-id="${escapeHtml(prevClass.id)}">&lsaquo; Prev (${escapeHtml(prevClass.lectureCode)})</button>`
              : ""
          }
          ${
            nextClass
              ? isNextLockedForGuest
                ? `<button type="button" class="btn btn-outline btn-sm" data-nav="profile">🔒 Unlock Next (${escapeHtml(nextClass.lectureCode)})</button>`
                : `<button type="button" class="btn btn-outline btn-sm" data-action="select-class" data-class-id="${escapeHtml(nextClass.id)}">Next (${escapeHtml(nextClass.lectureCode)}) &rsaquo;</button>`
              : ""
          }
        </div>
      </div>

      <div class="card">
        <div class="lecture-hero-header">
          <div class="lecture-hero-meta">
            <span class="badge badge-navy lecture-hero-badge">${escapeHtml(selectedModule?.part === "PART_1_BASIC" ? "Part 1 • Basic Level" : "Part 2 • Advance Level")} • Module ${escapeHtml(selectedModule?.number || "")}</span>
            <h2 class="lecture-hero-title">Lecture ${escapeHtml(selectedClass.lectureCode)}: ${escapeHtml(selectedClass.title)}</h2>
            <p id="lectureStudyLoggedLabel" style="margin: 0; font-size: 13px; color: var(--muted);">Duration: ${escapeHtml(selectedClass.durationMinutes)} mins • Study Logged: ${formatSeconds(prog.activeSeconds)}${timerRunning && !activeNow ? " (Paused — Idle)" : ""}${idleNote}</p>
          </div>
          <div class="lecture-hero-actions">
            ${
              activityLocked
                ? `<span class="badge badge-warn">${isGuest ? "Demo Preview • Read Only" : "Class View Only • Pending Admin Approval"}</span>`
                : `<button type="button" class="btn ${timerRunning ? "btn-danger" : "btn-outline"} btn-sm" data-action="toggle-study-timer" data-class-id="${escapeHtml(selectedClass.id)}">
                    ${timerRunning ? "Stop Study Timer" : "Start Study Timer"}
                  </button>
                  <button type="button" class="btn ${prog.completed ? "btn-outline" : "btn-gold"} btn-sm" data-action="toggle-complete-class" data-class-id="${escapeHtml(selectedClass.id)}">
                    ${prog.completed ? "Completed (Undo)" : "Mark Lecture Complete"}
                  </button>`
            }
          </div>
        </div>

        ${
          !isAdminUser() && !activityLocked
            ? `<div style="margin-top: 12px; background: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 10px; padding: 10px 12px;">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 6px;">
                  <strong style="font-size: 12.5px; color: var(--navy);">Genuine Learning Verification</strong>
                  <span class="badge ${ver.readyToComplete || prog.completed ? "badge-ok" : "badge-warn"}">${ver.readyToComplete || prog.completed ? "Verified Ready ✓" : "Requirements Pending"}</span>
                </div>
                <div style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center;">
                  <span id="lectureVerStudyPill" class="badge badge-navy">Active Study: ${formatSeconds(prog.activeSeconds)}${prog.idleExcludedSeconds ? ` (${formatSeconds(prog.idleExcludedSeconds)} idle ignored)` : ""}</span>
                  ${ver.hasAnyMaterial ? `<span class="badge ${ver.materialOk ? "badge-ok" : "badge-warn"}">${escapeHtml(ver.materialLabel)}</span>` : ""}
                  <span class="badge ${ver.quizOk ? "badge-ok" : "badge-warn"}">Mastery Quiz: ${ver.quizOk ? `Passed (${prog.quizScore ?? 100}%) ✓` : "Pending"}</span>
                </div>
                <div style="margin-top: 6px; font-size: 11.5px; color: var(--muted);">
                  Idle screen (&gt;45s without touch/scroll) or minimized tabs automatically pause timer counting. Complete materials &amp; Mastery Quiz to verify this lecture.
                </div>
              </div>`
            : ""
        }

        <hr style="border: none; border-top: 1px solid var(--border); margin: 16px 0;" />

        <div style="background: var(--surface-muted); border: 1.5px solid #CBD5E1; border-radius: 12px; padding: 14px; margin-bottom: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 8px;">
            <h3 style="margin: 0; font-size: 14.5px; color: var(--navy);">Class Study Materials, PDF, Video &amp; Audio</h3>
            <span class="badge ${uniqueMaterials.length ? "badge-ok" : "badge-warn"}">${uniqueMaterials.length} File(s)</span>
          </div>
          ${
            !uniqueMaterials.length
              ? `<p style="margin: 0 0 10px; font-size: 13px; color: var(--muted);">No PDF, video, or audio materials attached to this lecture yet.</p>`
              : `<div style="display: grid; gap: 8px; margin-bottom: 12px;">
                  ${uniqueMaterials
                    .map((m) => {
                      const hasCloud = isCloudSyncedMedia(m);
                      const hasLocal = localAttachmentUrls.has(m.id) || localAttachmentBlobs.has(m.id);
                      const statusText = hasCloud ? "Cloud Synced" : hasLocal ? "Pending Cloud Sync" : "Needs Re-upload & Sync";
                      const typeUpper = String(m.type || "FILE").toUpperCase();
                      const actionLabel =
                        typeUpper === "PDF"
                          ? "Open PDF"
                          : typeUpper === "VIDEO"
                          ? "Play Video"
                          : typeUpper === "AUDIO"
                          ? "Listen Audio"
                          : "Open / Preview";
                      return `<div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; background: #fff; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--border); flex-wrap: wrap;">
                        <div style="min-width: 0; flex: 1;">
                          <div style="font-size: 13.5px; font-weight: 700; color: var(--navy);">${escapeHtml(m.title || m.fileName || "Study Material")}</div>
                          <div style="font-size: 11.5px; color: ${hasCloud ? "var(--muted)" : "#B45309"}; font-weight: ${hasCloud ? "400" : "700"};">${escapeHtml(typeUpper)} • ${escapeHtml(m.fileSizeFormatted || formatBytes(m.fileSizeBytes))} • ${statusText}</div>
                        </div>
                        <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                          <button type="button" class="btn btn-gold btn-sm" data-action="open-cloud-media" data-class-id="${escapeHtml(selectedClass.id)}" data-media-id="${escapeHtml(m.id || "")}">
                            ${actionLabel}
                          </button>
                          ${
                            isAdminUser() && !hasCloud
                              ? `<label class="btn btn-primary btn-sm" style="cursor: pointer;">
                                  Re-upload &amp; Sync
                                  <input type="file" class="repairInlineMediaInput" data-class-id="${escapeHtml(selectedClass.id)}" data-media-id="${escapeHtml(m.id || "")}" style="display: none;" accept=".pdf,image/*,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,audio/*,video/*" />
                                </label>`
                              : ""
                          }
                          ${
                            isAdminUser()
                              ? `<button type="button" class="btn btn-outline btn-sm" style="color: var(--err); border-color: rgba(185,28,28,0.35);" data-action="delete-class-media" data-class-id="${escapeHtml(selectedClass.id)}" data-media-id="${escapeHtml(m.id || "")}">Delete</button>`
                              : ""
                          }
                        </div>
                      </div>`;
                    })
                    .join("")}
                </div>`
          }
          ${
            !isAdminUser() && !activityLocked
              ? `<textarea id="lectureNotesBox" class="textarea" rows="3" placeholder="Record your study notes for Lecture ${escapeHtml(selectedClass.lectureCode)}...">${escapeHtml(prog.localNotes || "")}</textarea>
          <div style="display: flex; gap: 10px; align-items: center; margin-top: 10px; flex-wrap: wrap;">
            <button type="button" class="btn btn-primary btn-sm" data-action="save-notes" data-class-id="${escapeHtml(selectedClass.id)}">Save Notes</button>
            <label class="btn btn-outline btn-sm" style="cursor: pointer;">
              Attach Personal PDF / Video / Slide
              <input type="file" id="attachLocalFileInput" data-class-id="${escapeHtml(selectedClass.id)}" style="display: none;" accept=".pdf,video/*,image/*,.txt,.csv" />
            </label>
          </div>
          ${
            (prog.localAttachments || []).length
              ? `<div style="margin-top: 10px; display: grid; gap: 6px;">
                  ${prog.localAttachments
                    .map((att) => {
                      return `<div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; background: #fff; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border); font-size: 12.5px;">
                        <span><strong>${escapeHtml(att.name)}</strong> (${formatBytes(att.size)})</span>
                        <button type="button" class="btn btn-outline btn-sm" data-action="open-personal-attachment" data-class-id="${escapeHtml(selectedClass.id)}" data-att-id="${escapeHtml(att.id)}">Open File</button>
                      </div>`;
                    })
                    .join("")}
                </div>`
              : ""
          }`
              : (prog.localAttachments || []).length
              ? `<div style="margin-top: 8px; background: #FEF3C7; border: 1px solid #F59E0B; border-radius: 10px; padding: 10px 12px; display: grid; gap: 8px;">
                  <div style="font-size: 12px; color: #92400E; font-weight: 700;">
                    Saved as Personal Note only (not visible to students yet). Tap <strong>Publish to Students</strong> to push to Cloud:
                  </div>
                  ${prog.localAttachments
                    .map((att) => {
                      return `<div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; background: #fff; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border); font-size: 12.5px; flex-wrap: wrap;">
                        <span><strong>${escapeHtml(att.name)}</strong> (${formatBytes(att.size)})</span>
                        <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                          <button type="button" class="btn btn-gold btn-sm" data-action="promote-personal-attachment-to-cloud" data-class-id="${escapeHtml(selectedClass.id)}" data-att-id="${escapeHtml(att.id)}">Publish to Students</button>
                          <button type="button" class="btn btn-outline btn-sm" data-action="open-personal-attachment" data-class-id="${escapeHtml(selectedClass.id)}" data-att-id="${escapeHtml(att.id)}">Open File</button>
                        </div>
                      </div>`;
                    })
                    .join("")}
                </div>`
              : ""
          }
        </div>

        ${
          isAdminUser()
            ? `
          <div class="upload-center-card" id="desktopAdminMediaUploadCenter" style="margin-bottom: 16px;">
            <div class="flex-header-between" style="margin-bottom: 4px;">
              <strong style="font-size: 14.5px; color: #fff;">Admin Media Upload Center</strong>
              <span style="font-size: 11.5px; color: var(--gold-soft); font-weight: 700; white-space: nowrap;">Max 18MB Cloud Sync</span>
            </div>
            <div style="font-size: 11.5px; color: #CBD5E1; margin-bottom: 10px;">
              Upload PDF, Video, Audio, Image, or Documents here to publish directly to <strong>Class Study Materials</strong> for all students.
            </div>
            ${
              adminUploadStatusBanner && adminUploadStatusBanner.classId === selectedClass.id
                ? `<div id="adminUploadStatusBannerBox" style="background: ${adminUploadStatusBanner.isError ? "rgba(239, 68, 68, 0.2)" : adminUploadStatusBanner.isDone ? "rgba(16, 185, 129, 0.2)" : "rgba(212, 175, 55, 0.2)"}; border: 1px solid ${adminUploadStatusBanner.isError ? "rgba(248, 113, 113, 0.65)" : adminUploadStatusBanner.isDone ? "rgba(52, 211, 153, 0.65)" : "rgba(251, 191, 36, 0.65)"}; border-radius: 10px; padding: 9px 12px; margin-bottom: 10px; font-size: 12px; font-weight: 700; color: #fff;">
                    <span id="adminUploadStatusBannerText">${escapeHtml(adminUploadStatusBanner.text)}</span>
                  </div>`
                : ""
            }
            ${
              !cloudUser
                ? `<div style="background: rgba(245, 158, 11, 0.2); border: 1px solid rgba(251, 191, 36, 0.55); border-radius: 10px; padding: 10px 12px; margin-bottom: 10px; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;">
                    <span style="font-size: 12px; color: #FEF3C7;">Sign in with <strong>Google Cloud Sync</strong> before uploading so students on other phones can open your PDFs/videos.</span>
                    <button type="button" class="btn btn-gold btn-sm" data-action="trigger-google-auth">Connect Google Cloud</button>
                  </div>`
                : unsyncedAdminLocalCount > 0
                ? `<div style="background: rgba(212, 175, 55, 0.16); border: 1px solid rgba(212, 175, 55, 0.5); border-radius: 10px; padding: 10px 12px; margin-bottom: 10px; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;">
                    <span style="font-size: 12px; color: #F4E2A3;">${unsyncedAdminLocalCount} local file(s) need cloud sync for students.</span>
                    <button type="button" class="btn btn-gold btn-sm" data-action="sync-local-media-to-cloud" data-class-id="${escapeHtml(selectedClass.id)}">Sync Local Files to Cloud</button>
                  </div>`
                : ""
            }
            <label class="btn btn-gold upload-banner-btn" style="cursor: pointer;">
              Upload multiple files, PDF, image, document, audio, video
              <input type="file" id="adminMultiMediaUploadInput" data-class-id="${escapeHtml(selectedClass.id)}" multiple style="display: none;" accept=".pdf,image/*,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,audio/*,video/*" />
            </label>
            <div class="media-upload-grid">
              <label class="btn btn-primary media-upload-btn" style="cursor: pointer;">
                Image
                <input type="file" class="adminTypedMediaInput" data-media-type="IMAGE" data-class-id="${escapeHtml(selectedClass.id)}" multiple style="display: none;" accept="image/*" />
              </label>
              <label class="btn btn-primary media-upload-btn" style="cursor: pointer;">
                Document
                <input type="file" class="adminTypedMediaInput" data-media-type="DOCUMENT" data-class-id="${escapeHtml(selectedClass.id)}" multiple style="display: none;" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv" />
              </label>
              <label class="btn btn-primary media-upload-btn" style="cursor: pointer;">
                Audio
                <input type="file" class="adminTypedMediaInput" data-media-type="AUDIO" data-class-id="${escapeHtml(selectedClass.id)}" multiple style="display: none;" accept="audio/*" />
              </label>
              <label class="btn btn-primary media-upload-btn" style="cursor: pointer;">
                Video
                <input type="file" class="adminTypedMediaInput" data-media-type="VIDEO" data-class-id="${escapeHtml(selectedClass.id)}" multiple style="display: none;" accept="video/*" />
              </label>
            </div>
            <form id="adminAttachRemoteUrlForm" data-class-id="${escapeHtml(selectedClass.id)}" style="margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.14); display: grid; gap: 8px;">
              <div style="font-size: 11.5px; color: var(--gold-soft); font-weight: 700;">Or Attach Shared HTTPS Link (for files &gt;18 MB or cloud-hosted video/PDF)</div>
              <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                <select id="adminRemoteMediaType" class="select" style="width: auto; min-width: min(120px, 100%);">
                  <option value="PDF">PDF</option>
                  <option value="VIDEO">Video</option>
                  <option value="AUDIO">Audio</option>
                  <option value="IMAGE">Image</option>
                  <option value="DOCUMENT">Document</option>
                </select>
                <input type="url" id="adminRemoteMediaUrl" class="input" style="flex: 1 1 200px; min-width: 0;" placeholder="https://example.com/lecture-material.pdf" required />
                <input type="text" id="adminRemoteMediaTitle" class="input" style="flex: 1 1 160px; min-width: 0;" placeholder="Material Title" />
                <button type="submit" class="btn btn-gold btn-sm">Attach HTTPS Link</button>
              </div>
            </form>
          </div>
          <div style="background: var(--surface-muted); border: 1px solid var(--border); border-radius: 12px; padding: 12px; margin-bottom: 16px;">
            <div style="font-size: 12.5px; font-weight: 700; color: var(--navy); margin-bottom: 6px;">Instructor Private Notes (This Device Only)</div>
            <textarea id="lectureNotesBox" class="textarea" rows="2" placeholder="Record private notes for Lecture ${escapeHtml(selectedClass.lectureCode)}...">${escapeHtml(prog.localNotes || "")}</textarea>
            <div style="margin-top: 8px;">
              <button type="button" class="btn btn-outline btn-sm" data-action="save-notes" data-class-id="${escapeHtml(selectedClass.id)}">Save Notes</button>
            </div>
          </div>
        `
            : ""
        }

        <h3 style="margin: 0 0 6px; font-size: 14.5px; color: var(--navy);">Executive Summary</h3>
        <p style="margin: 0 0 14px; font-size: 13.5px; color: #334155;">${escapeHtml(selectedClass.summary)}</p>

        <h3 style="margin: 0 0 8px; font-size: 14.5px; color: var(--navy);">Key Learning Objectives</h3>
        <ul style="margin: 0 0 16px; padding-left: 20px; font-size: 13.5px; color: #334155;">
          ${(selectedClass.learningObjectives || []).map((obj) => `<li style="margin-bottom: 4px;">${escapeHtml(obj)}</li>`).join("")}
        </ul>

        <div style="background: #F4F7FC; border: 1px solid #C7D7EE; border-radius: 12px; padding: 14px;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px;">
            <h3 style="margin: 0; font-size: 14px; color: var(--navy);">Lesson Mastery Check (2 Questions)</h3>
            ${prog.quizScore !== null ? `<span class="badge ${prog.quizPassed ? "badge-ok" : "badge-warn"}">Score: ${prog.quizScore}%</span>` : ""}
          </div>
          ${
            activityLocked
              ? `<div style="padding: 10px 12px; border-radius: 10px; background: #FFFBEB; border: 1px solid #F59E0B; color: #92400E; font-size: 12.5px; font-weight: 700;">
                  Mastery Check &amp; Task Completion Locked — Pending ISCEB Admin Approval.
                </div>`
              : `<form id="lessonQuizForm" data-class-id="${escapeHtml(selectedClass.id)}">
                  ${quiz
                    .map(
                      (qItem, idx) => `
                    <div style="margin-bottom: 12px;">
                      <div style="font-weight: 700; font-size: 13px; color: var(--navy); margin-bottom: 6px;">Q${idx + 1}. ${escapeHtml(qItem.q)}</div>
                      ${qItem.options
                        .map(
                          (opt, oIdx) => `
                        <label style="display: flex; align-items: center; gap: 8px; font-size: 13px; margin-bottom: 4px; cursor: pointer;">
                          <input type="radio" name="lq_${idx}" value="${oIdx}" required />
                          <span>${escapeHtml(opt)}</span>
                        </label>
                      `
                        )
                        .join("")}
                    </div>
                  `
                    )
                    .join("")}
                  <button type="submit" class="btn btn-primary btn-sm">Submit Mastery Check</button>
                </form>`
          }
        </div>
      </div>
    `;
  }

  const listHtml = filteredModules
    .map((m) => {
      const classes = visibleClasses
        .filter((c) => c.moduleId === m.id)
        .filter((c) => !q || m.title.toLowerCase().includes(q) || c.title.toLowerCase().includes(q) || c.lectureCode.includes(q))
        .sort((a, b) => a.orderIndex - b.orderIndex);
      const doneInMod = classes.filter((c) => getClassProgress(c.id).completed).length;
      const pct = classes.length > 0 ? Math.round((doneInMod / classes.length) * 100) : 0;
      const allDone = classes.length > 0 && doneInMod === classes.length;
      const demoInMod = isGuest ? classes.filter((c) => guestUnlockedIds.has(c.id)).length : 0;
      const isModGuestLocked = isGuest && demoInMod === 0;

      return `
        <div class="isceb-clean-card ${isModGuestLocked ? "is-guest-locked-module" : ""}" style="padding: 13px 14px; margin-bottom: 12px;">
          <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 10px;">
            <div class="isceb-navy-badge ${isModGuestLocked ? "is-locked" : ""}">
              <span class="badge-top">Module</span>
              <span class="badge-num">${String(m.number).padStart(2, "0")}</span>
            </div>
            <div style="min-width: 0; flex: 1;">
              <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                <div style="font-weight: 800; font-size: 14px; color: #0B2545; line-height: 1.3;">${escapeHtml(m.title)}</div>
                <span class="isceb-chevron-btn" aria-hidden="true">${isModGuestLocked ? "🔒" : ISCEB_THIN_ICONS.chevronRight}</span>
              </div>
              <div style="display: flex; align-items: center; gap: 8px; margin-top: 5px; flex-wrap: wrap;">
                ${
                  isModGuestLocked
                    ? `<span class="badge badge-guest-locked">🔒 LOCKED • Sign in to unlock all ${classes.length} classes</span>`
                    : isGuest
                    ? `<span class="badge badge-demo-free">${demoInMod} FREE DEMO • ${Math.max(0, classes.length - demoInMod)} Locked</span>`
                    : `<span style="font-size: 11.5px; font-weight: 700; color: ${allDone ? "#0F766E" : "#526780"}; white-space: nowrap;">${doneInMod} / ${classes.length} Done</span>
                       <div class="isceb-slim-progress" style="margin-top: 0; flex: 1;">
                         <div class="isceb-slim-progress-fill ${allDone ? "done" : ""}" style="width: ${pct}%;"></div>
                       </div>
                       <span style="font-size: 11px; font-weight: 700; color: #0B2545; white-space: nowrap;">${pct}%</span>`
                }
              </div>
            </div>
          </div>
          <div style="display: grid; gap: 6px;">
            ${classes
              .map((c) => {
                const cp = getClassProgress(c.id);
                const matCount = getUniqueClassMaterials(c).length;
                const isClsGuestLocked = isGuest && !guestUnlockedIds.has(c.id);
                return `
                  <div class="list-item ${isClsGuestLocked ? "is-guest-locked" : ""}" data-action="select-class" data-class-id="${escapeHtml(c.id)}" style="padding: 9px 11px; margin-bottom: 0; background: #F7FAFE; border: 1px solid #163A6B; border-radius: 12px;">
                    <div style="display: flex; justify-content: space-between; gap: 8px; align-items: center;">
                      <span style="font-size: 12.8px; font-weight: 700; color: ${isClsGuestLocked ? "#475569" : "#0B2545"}; min-width: 0; flex: 1;">${isClsGuestLocked ? "🔒 " : ""}${escapeHtml(c.lectureCode)}. ${escapeHtml(c.title)}</span>
                      <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
                        ${
                          isClsGuestLocked
                            ? `<span class="badge badge-guest-locked">LOCKED</span>`
                            : isGuest
                            ? `<span class="badge badge-demo-free">DEMO FREE</span>
                               ${matCount > 0 ? `<span class="badge" style="background: #EAF2FC; color: #0E3160; border: 1px solid #CFE0F5;">${matCount} File${matCount > 1 ? "s" : ""}</span>` : ""}`
                            : `${matCount > 0 ? `<span class="badge" style="background: #EAF2FC; color: #0E3160; border: 1px solid #CFE0F5;">${matCount} File${matCount > 1 ? "s" : ""}</span>` : ""}
                               <span class="isceb-status-soft ${cp.completed ? "done" : "pending"}" style="padding: 3px 9px; font-size: 10.5px;">${cp.completed ? "Done" : `${c.durationMinutes}m`}</span>`
                        }
                        <span class="isceb-chevron-btn" style="width: 28px; height: 28px;" aria-hidden="true">${isClsGuestLocked ? "🔒" : ISCEB_THIN_ICONS.chevronRight}</span>
                      </div>
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
        </div>
      `;
    })
    .join("");

  return `
    ${renderPageHeroBannerHtml({
      title: "Courses & Lectures",
      subtitle: isGuest ? "Guest Preview • First 3 Demo Classes Unlocked" : "Access Your Course Materials",
      iconSvg: ISCEB_THIN_ICONS.book
    })}
    ${renderGuestPreviewBanner("courses & lectures")}
    ${renderPendingApprovalBanner("the course modules")}
    <div class="isceb-pill-row" role="tablist" aria-label="Course part filter">
      <button type="button" class="isceb-pill-tab ${state.partFilter === "ALL" ? "active" : ""}" data-part="ALL">All 12 Modules (48)</button>
      <button type="button" class="isceb-pill-tab ${state.partFilter === "PART_1_BASIC" ? "active" : ""}" data-part="PART_1_BASIC">Part 1: Basic (1–28)</button>
      <button type="button" class="isceb-pill-tab ${state.partFilter === "PART_2_ADVANCE" ? "active" : ""}" data-part="PART_2_ADVANCE">Part 2: Advance (29–48)</button>
    </div>
    <div style="position: relative; margin-bottom: 12px; max-width: 420px;">
      <span style="position: absolute; left: 12px; top: 50%; transform: translateY(-50%); color: #64748B; display: inline-flex; pointer-events: none;">${ISCEB_THIN_ICONS.search}</span>
      <input type="search" id="courseSearchInput" class="input" style="padding-left: 36px; border-radius: 999px; border-color: #C9D8EC; background: #FFFFFF;" placeholder="Search modules, lectures (01–48), keywords..." value="${escapeHtml(state.searchQuery)}" />
    </div>
    <div>${listHtml || '<div class="isceb-clean-card">No matching modules or lectures found.</div>'}</div>
  `;
}

function formatDeadlineLabel(ms) {
  if (!ms || Number(ms) <= 0) return "No Deadline";
  try {
    return new Date(Number(ms)).toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch (_) {
    return new Date(Number(ms)).toISOString().slice(0, 16).replace("T", " ");
  }
}

function toDateTimeLocalValue(ms) {
  if (!ms || Number(ms) <= 0) return "";
  const d = new Date(Number(ms));
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function isAssignmentExpired(asg, nowMs = Date.now()) {
  return Boolean(asg && asg.dueDateMs && Number(nowMs) > Number(asg.dueDateMs));
}

function isExamExpired(exam, nowMs = Date.now()) {
  return Boolean(exam && exam.openUntilMs && Number(nowMs) > Number(exam.openUntilMs));
}

function formatRemainingDeadlineBadge(targetMs, nowMs = Date.now()) {
  if (!targetMs) return "";
  const diffSec = Math.floor((Number(targetMs) - Number(nowMs)) / 1000);
  if (diffSec <= 0) return "Time Up • Closed";
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${Math.max(1, mins)}m left`;
}

async function syncAssessmentsToCloudIfConnected(changeSummary) {
  saveState();
  if (cloudUser) {
    await pushCurriculumToFirestore({
      versionTag: state.manifest.versionTag || "v1.6.0",
      versionCode: Number(state.manifest.versionCode || 106) + 1,
      releaseNotes: changeSummary || "Updated exams & assignments",
      announcement: state.manifest.announcement || "",
      apkVersionName: state.manifest.latestApkVersionName || "1.6",
      apkVersionCode: state.manifest.latestApkVersionCode || 7,
      apkUrl: state.manifest.apkDownloadUrl || FIREBASE_CONFIG.apkDownloadUrl,
      skipPendingSync: true
    });
  } else {
    showToast(`${changeSummary} (Saved locally. Connect Google Cloud Sync to push to all students.)`);
    render();
  }
}

function buildExamQuestionBuilderRowHtml(q = {}, idx = 0) {
  const opts = Array.isArray(q.options) && q.options.length >= 4
    ? q.options
    : ["", "", "", ""];
  const correctIdx = Number(q.correctOptionIndex || 0);
  const marksVal = Number(q.marks || 5);
  return `
    <div class="exam-q-builder-row" data-q-index="${idx}" style="border: 1.5px solid #CBD5E1; border-radius: 12px; padding: 12px; background: #F8FAFC; display: grid; gap: 8px;">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
        <strong class="exam-q-row-label" style="color: var(--navy); font-size: 13px;">Question ${idx + 1}</strong>
        <div style="display: flex; gap: 8px; align-items: center;">
          <label style="font-size: 11.5px; font-weight: 700; display: flex; align-items: center; gap: 4px;">Marks
            <input type="number" class="input eq-marks-input" min="1" max="50" value="${marksVal}" style="width: 66px; padding: 4px 8px;" required />
          </label>
          <button type="button" class="btn btn-outline btn-sm" data-modal-action="builder-remove-question" style="color: var(--err); border-color: rgba(185,28,28,0.35);">Remove</button>
        </div>
      </div>
      <textarea class="textarea eq-question-input" rows="2" placeholder="Write MCQ question prompt..." required>${escapeHtml(q.question || "")}</textarea>
      <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px;">
        ${[0, 1, 2, 3]
          .map(
            (oIdx) => `
          <input type="text" class="input eq-opt-input" data-opt-idx="${oIdx}" placeholder="Option ${String.fromCharCode(65 + oIdx)}" value="${escapeHtml(opts[oIdx] || "")}" required />
        `
          )
          .join("")}
      </div>
      <div style="display: grid; grid-template-columns: auto 1fr; gap: 8px; align-items: center;">
        <label style="font-size: 12px; font-weight: 700; display: flex; align-items: center; gap: 6px;">Correct Option:
          <select class="select eq-correct-select" style="width: auto; padding: 5px 10px;">
            ${[0, 1, 2, 3]
              .map((oIdx) => `<option value="${oIdx}" ${correctIdx === oIdx ? "selected" : ""}>Option ${String.fromCharCode(65 + oIdx)}</option>`)
              .join("")}
          </select>
        </label>
        <input type="text" class="input eq-exp-input" placeholder="Answer explanation (shown after submit, optional)" value="${escapeHtml(q.explanation || "")}" />
      </div>
    </div>
  `;
}

function openAdminExamBuilderModal(examId = "") {
  if (!isAdminUser()) {
    showToast("Admin sign-in required to create or edit exams.", true);
    return;
  }
  const existing = examId ? state.exams.find((e) => e.id === examId) : null;
  const questions = existing?.questions?.length
    ? existing.questions
    : [
        {
          id: `q-${Date.now()}-1`,
          question: "",
          options: ["", "", "", ""],
          correctOptionIndex: 0,
          marks: 5,
          explanation: ""
        }
      ];

  const moduleOptions = state.modules
    .slice()
    .sort((a, b) => Number(a.number) - Number(b.number))
    .map(
      (m) => `<option value="${escapeHtml(m.id)}" ${(existing?.moduleId || "mod-1") === m.id ? "selected" : ""}>Module ${m.number}: ${escapeHtml(m.title)}</option>`
    )
    .join("");

  const totalQuestionsMarks = questions.reduce((sum, q) => sum + Number(q.marks || 5), 0);

  const html = `
    <form id="adminExamBuilderForm" data-exam-id="${escapeHtml(existing?.id || "")}" style="display: grid; gap: 10px;">
      <label style="font-size: 12px; font-weight: 700;">Module
        <select id="aebModuleId" class="select">${moduleOptions}</select>
      </label>
      <label style="font-size: 12px; font-weight: 700;">Exam Title
        <input type="text" id="aebTitle" class="input" placeholder="e.g. Module 4 Timed Assessment" value="${escapeHtml(existing?.title || "")}" required />
      </label>
      <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px;">
        <label style="font-size: 12px; font-weight: 700;">Duration (Mins)
          <input type="number" id="aebDuration" class="input" min="1" max="180" value="${Number(existing?.durationMinutes || 20)}" required />
        </label>
        <label style="font-size: 12px; font-weight: 700;">Passing (%)
          <input type="number" id="aebPassing" class="input" min="20" max="100" value="${Number(existing?.passingPercentage || 60)}" required />
        </label>
        <label style="font-size: 12px; font-weight: 700;">Max Attempts
          <input type="number" id="aebMaxAttempts" class="input" min="1" max="50" value="${Number(existing?.maxAttempts || 3)}" required />
        </label>
      </div>
      <div style="background: #FFFBEB; border: 1px solid #FCD34D; border-radius: 10px; padding: 10px; display: grid; gap: 6px;">
        <label style="font-size: 12px; font-weight: 700; color: var(--navy);">Closing Deadline / Time-Up Cutoff (Optional)
          <input type="datetime-local" id="aebOpenUntil" class="input" value="${toDateTimeLocalValue(existing?.openUntilMs)}" style="margin-top: 4px;" />
        </label>
        <div style="display: flex; gap: 6px; flex-wrap: wrap;">
          <button type="button" class="btn btn-outline btn-sm" data-modal-action="builder-set-deadline-preset" data-target-input="aebOpenUntil" data-hours="0">No Cutoff</button>
          <button type="button" class="btn btn-outline btn-sm" data-modal-action="builder-set-deadline-preset" data-target-input="aebOpenUntil" data-hours="1">+1 Hour</button>
          <button type="button" class="btn btn-outline btn-sm" data-modal-action="builder-set-deadline-preset" data-target-input="aebOpenUntil" data-hours="24">+24 Hours</button>
          <button type="button" class="btn btn-outline btn-sm" data-modal-action="builder-set-deadline-preset" data-target-input="aebOpenUntil" data-hours="72">+3 Days</button>
        </div>
        <div style="font-size: 11px; color: #78350F;">Countdown auto-submits when Exam Duration reaches 00:00, and new starts lock after the Closing Deadline.</div>
      </div>

      <div id="examPdfImporterBox" style="background: linear-gradient(135deg, #0F2342, #1D3B6B); color: #fff; border-radius: 12px; padding: 12px; display: grid; gap: 8px; border: 1px solid rgba(212,175,55,0.45);">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
          <div>
            <strong style="color: #F4D06F; font-size: 13px; display: block;">Auto-Import MCQ Questions from PDF</strong>
            <span style="font-size: 11.5px; color: rgba(255,255,255,0.82);">Upload a Question PDF — numbered questions, Options A–D &amp; answers auto-fill below.</span>
          </div>
          <label class="btn btn-gold btn-sm" style="cursor: pointer; min-height: 44px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap;">
            Upload Question PDF
            <input type="file" id="examPdfImportInput" accept=".pdf,.txt,.md,application/pdf,text/plain" style="display: none;" />
          </label>
        </div>
        <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
          <label style="font-size: 11.5px; font-weight: 700; display: flex; align-items: center; gap: 5px; color: #E2E8F0;">
            Default Marks/Q:
            <input type="number" id="aebImportDefaultMarks" class="input" min="1" max="50" value="5" style="width: 62px; padding: 4px 8px; color: #0F172A;" />
          </label>
          <button type="button" class="btn btn-sm" data-modal-action="apply-default-marks-all" style="background: rgba(255,255,255,0.14); color: #FDE68A; border: 1px solid rgba(253,230,138,0.55);">Apply Marks to All</button>
          <select id="aebImportMode" class="select" style="width: auto; padding: 5px 10px; font-size: 11.5px; color: #0F172A;">
            <option value="replace">Replace Questions Below</option>
            <option value="append">Append to Existing</option>
          </select>
        </div>
        <div id="aebImportStatus" style="display: none; padding: 8px 10px; border-radius: 8px; font-size: 12px; font-weight: 600; background: rgba(255,255,255,0.12); color: #F8FAFC;"></div>
        <details style="font-size: 12px;">
          <summary style="cursor: pointer; color: #F4D06F; font-weight: 700; user-select: none;">Or Paste Questions Text Directly (Word / Docs / WhatsApp)</summary>
          <div style="display: grid; gap: 6px; margin-top: 8px;">
            <textarea id="aebPasteQuestionsInput" class="textarea" rows="4" placeholder="1. What is FIFO?&#10;A. First In First Out&#10;B. Fast In Fast Out&#10;C. Fixed Input&#10;D. Final Order&#10;Answer: A" style="color: #0F172A; background: #fff;"></textarea>
            <button type="button" class="btn btn-gold btn-sm" data-modal-action="parse-pasted-questions" style="justify-self: start;">Auto-Fill Questions from Text</button>
          </div>
        </details>
      </div>

      <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 4px; flex-wrap: wrap;">
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
          <strong style="color: var(--navy); font-size: 13.5px;">MCQ Questions Builder</strong>
          <span id="aebQuestionCountBadge" class="badge badge-info">${questions.length} Question(s) &bull; ${totalQuestionsMarks} Marks</span>
        </div>
        <button type="button" class="btn btn-primary btn-sm" data-modal-action="builder-add-question">+ Add Question</button>
      </div>
      <div id="examQuestionRowsHost" style="display: grid; gap: 10px;">
        ${questions.map((q, idx) => buildExamQuestionBuilderRowHtml(q, idx)).join("")}
      </div>
      <button type="submit" class="btn btn-gold" style="width: 100%; margin-top: 6px;">
        Save Exam &amp; Questions ${cloudUser ? "(+ Publish Cloud)" : "(Local + Publish Ready)"}
      </button>
    </form>
  `;
  openModal(existing ? `Edit Exam: ${existing.title}` : "Create Timed Exam & MCQ Questions", html);
}

function updateExamBuilderSummaryBadge() {
  const host = document.getElementById("examQuestionRowsHost");
  const badge = document.getElementById("aebQuestionCountBadge");
  if (!host || !badge) return;
  const rows = Array.from(host.querySelectorAll(".exam-q-builder-row"));
  rows.forEach((row, i) => {
    row.dataset.qIndex = String(i);
    const lbl = row.querySelector(".exam-q-row-label");
    if (lbl) lbl.textContent = `Question ${i + 1}`;
  });
  const totalMarks = rows.reduce((sum, row) => {
    const val = Number(row.querySelector(".eq-marks-input")?.value || 5);
    return sum + (Number.isFinite(val) && val > 0 ? val : 5);
  }, 0);
  badge.textContent = `${rows.length} Question(s) • ${totalMarks} Marks`;
}

function setExamImportStatus(message, isError = false) {
  const el = document.getElementById("aebImportStatus");
  if (!el) return;
  el.style.display = "block";
  el.style.background = isError ? "rgba(220,38,38,0.22)" : "rgba(16,185,129,0.22)";
  el.style.border = isError ? "1px solid rgba(252,165,165,0.65)" : "1px solid rgba(110,231,183,0.65)";
  el.style.color = isError ? "#FEE2E2" : "#ECFDF5";
  el.textContent = message;
}

function applyImportedMcqQuestionsToBuilder(rawText, sourceName = "") {
  const host = document.getElementById("examQuestionRowsHost");
  if (!host) return;
  const defaultMarks = Math.max(1, Math.min(50, Number(document.getElementById("aebImportDefaultMarks")?.value || 5)));
  const mode = document.getElementById("aebImportMode")?.value || "replace";
  const parsed = parseMcqQuestionsFromText(rawText, { defaultMarks });

  if (!parsed.questions.length) {
    setExamImportStatus(
      "Could not find formatted MCQ questions (1. Question / A. B. C. D.). If this is a scanned image PDF, copy-paste text in the box below.",
      true
    );
    showToast("No selectable MCQ questions found in this file.", true);
    return;
  }

  const currentRows = Array.from(host.querySelectorAll(".exam-q-builder-row"));
  const isSingleBlankRow =
    currentRows.length === 1 &&
    !currentRows[0].querySelector(".eq-question-input")?.value.trim() &&
    Array.from(currentRows[0].querySelectorAll(".eq-opt-input")).every((inp) => !inp.value.trim());

  if (mode === "replace" || isSingleBlankRow) {
    host.innerHTML = parsed.questions.map((q, idx) => buildExamQuestionBuilderRowHtml(q, idx)).join("");
  } else {
    const startIdx = currentRows.length;
    const appendedHtml = parsed.questions
      .map((q, offset) => buildExamQuestionBuilderRowHtml(q, startIdx + offset))
      .join("");
    host.insertAdjacentHTML("beforeend", appendedHtml);
  }

  // Highlight any option inputs that were missing in the source PDF so admin spots them immediately
  host.querySelectorAll(".eq-opt-input").forEach((inp) => {
    if (!inp.value.trim()) {
      inp.style.borderColor = "#F59E0B";
      inp.style.background = "#FFFBEB";
    }
  });

  // Prefill title from PDF filename if Exam Title is blank
  const titleInput = document.getElementById("aebTitle");
  if (titleInput && !titleInput.value.trim() && sourceName) {
    const cleanTitle = sourceName
      .replace(/\.[^.]+$/, "")
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (cleanTitle) titleInput.value = cleanTitle;
  }

  updateExamBuilderSummaryBadge();
  const ansSummary = `${parsed.detectedAnswerCount}/${parsed.questions.length} right answer(s) auto-detected`;
  const warnMissingOpts = parsed.incompleteOptionCount > 0
    ? ` (${parsed.incompleteOptionCount} question(s) have empty C/D slots — review yellow fields).`
    : "";
  const msg = `Auto-filled ${parsed.questions.length} MCQ question(s) (${ansSummary})${sourceName ? ` from ${sourceName}` : ""}!${warnMissingOpts} Set Time/Marks/Deadline below & Save.`;
  setExamImportStatus(msg, false);
  showToast(`Imported ${parsed.questions.length} MCQ questions!`);
}

async function handleExamQuestionPdfFileSelected(file) {
  if (!file) return;
  const lower = String(file.name || "").toLowerCase();
  const isPdf = lower.endsWith(".pdf") || file.type === "application/pdf";
  try {
    let extractedText = "";
    if (isPdf) {
      setExamImportStatus(`Reading ${file.name}... Please wait.`, false);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const res = await extractOrderedTextFromPdfBytes(bytes, (donePage, totalPages) => {
        setExamImportStatus(`Studying ${file.name} (Page ${donePage}/${totalPages})...`, false);
      });
      extractedText = res.text || "";
    } else {
      extractedText = await file.text();
    }

    const pasteBox = document.getElementById("aebPasteQuestionsInput");
    if (pasteBox && extractedText.trim()) {
      pasteBox.value = extractedText;
    }

    if (!extractedText.trim()) {
      setExamImportStatus(
        `${file.name} has no selectable text (looks like a scanned image PDF). Export text-based PDF or paste text below.`,
        true
      );
      showToast("No selectable text found in PDF (scanned image PDF).", true);
      return;
    }
    applyImportedMcqQuestionsToBuilder(extractedText, file.name);
  } catch (err) {
    setExamImportStatus(`Could not read ${file.name}: ${err?.message || err}`, true);
    showToast(`Failed to read ${file.name}.`, true);
  }
}

function openAdminAssignmentBuilderModal(asgId = "") {
  if (!isAdminUser()) {
    showToast("Admin sign-in required to create or edit assignments.", true);
    return;
  }
  const existing = asgId ? state.assignments.find((a) => a.id === asgId) : null;
  const moduleOptions = state.modules
    .slice()
    .sort((a, b) => Number(a.number) - Number(b.number))
    .map(
      (m) => `<option value="${escapeHtml(m.id)}" ${(existing?.moduleId || "mod-1") === m.id ? "selected" : ""}>Module ${m.number}: ${escapeHtml(m.title)}</option>`
    )
    .join("");

  const html = `
    <form id="adminAssignmentBuilderForm" data-asg-id="${escapeHtml(existing?.id || "")}" style="display: grid; gap: 10px;">
      <label style="font-size: 12px; font-weight: 700;">Module
        <select id="aabModuleId" class="select">${moduleOptions}</select>
      </label>
      <label style="font-size: 12px; font-weight: 700;">Assignment Title
        <input type="text" id="aabTitle" class="input" placeholder="e.g. Module 3 LC Discrepancy Case Assignment" value="${escapeHtml(existing?.title || "")}" required />
      </label>
      <label style="font-size: 12px; font-weight: 700;">Assignment Topic / Case Prompt
        <textarea id="aabTopic" class="textarea" rows="3" placeholder="Explain the case scenario and deliverables..." required>${escapeHtml(existing?.topicDescription || "")}</textarea>
      </label>
      <label style="font-size: 12px; font-weight: 700;">Submission Instructions (Optional)
        <textarea id="aabInstructions" class="textarea" rows="2" placeholder="Formatting, word limit, or upload rules...">${escapeHtml(existing?.instructions || "")}</textarea>
      </label>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; align-items: center;">
        <label style="font-size: 12px; font-weight: 700;">Max Marks
          <input type="number" id="aabMarks" class="input" min="5" max="200" value="${Number(existing?.maxMarks || 20)}" required />
        </label>
        <label style="display: flex; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 700; margin-top: 16px;">
          <input type="checkbox" id="aabFinalProject" ${existing?.isFinalProject ? "checked" : ""} />
          <span>Final Capstone Project</span>
        </label>
      </div>
      <label style="font-size: 12px; font-weight: 700;">Reference Brief / Question Sheet URL (Optional HTTPS Link)
        <input type="url" id="aabRefUrl" class="input" placeholder="https://example.com/assignment-brief.pdf" value="${escapeHtml(existing?.referenceUrl || "")}" />
      </label>
      <div style="background: #FFFBEB; border: 1px solid #FCD34D; border-radius: 10px; padding: 10px; display: grid; gap: 6px;">
        <label style="font-size: 12px; font-weight: 700; color: var(--navy);">Submission Deadline / Time-Up Cutoff (Optional)
          <input type="datetime-local" id="aabDueDate" class="input" value="${toDateTimeLocalValue(existing?.dueDateMs)}" style="margin-top: 4px;" />
        </label>
        <div style="display: flex; gap: 6px; flex-wrap: wrap;">
          <button type="button" class="btn btn-outline btn-sm" data-modal-action="builder-set-deadline-preset" data-target-input="aabDueDate" data-hours="0">No Deadline</button>
          <button type="button" class="btn btn-outline btn-sm" data-modal-action="builder-set-deadline-preset" data-target-input="aabDueDate" data-hours="1">+1 Hour</button>
          <button type="button" class="btn btn-outline btn-sm" data-modal-action="builder-set-deadline-preset" data-target-input="aabDueDate" data-hours="24">+24 Hours</button>
          <button type="button" class="btn btn-outline btn-sm" data-modal-action="builder-set-deadline-preset" data-target-input="aabDueDate" data-hours="72">+3 Days</button>
          <button type="button" class="btn btn-outline btn-sm" data-modal-action="builder-set-deadline-preset" data-target-input="aabDueDate" data-hours="168">+7 Days</button>
        </div>
        <div style="font-size: 11px; color: #78350F;">After this date &amp; time, students see "Time Up • Closed" and cannot submit new answers.</div>
      </div>
      <button type="submit" class="btn btn-gold" style="width: 100%; margin-top: 6px;">
        Save Assignment ${cloudUser ? "(+ Publish Cloud)" : "(Local + Publish Ready)"}
      </button>
    </form>
  `;
  openModal(existing ? `Edit Assignment: ${existing.title}` : "Create Practical Assignment & Deadline", html);
}

function renderExams() {
  const uid = getActiveUser().id;
  const activityLocked = !canActiveUserRecordActivity();
  const attempts = activityLocked ? [] : (state.examAttemptsByUser[uid] || []);
  const subs = activityLocked ? {} : (state.assignmentSubmissionsByUser[uid] || {});
  const adminLogged = isAdminUser();

  const adminBar = adminLogged
    ? `
      <div class="isceb-clean-card" style="margin-bottom: 14px; background: linear-gradient(135deg, #071D3C 0%, #123666 100%); color: #fff; border: 1.5px solid #DFB846;">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
          <div>
            <span class="badge badge-gold">Admin Assessment &amp; Question Studio</span>
            <h3 style="margin: 6px 0 4px; color: #fff; font-size: 15.5px;">Create Timed MCQ Exams &amp; Deadlined Assignments</h3>
            <p style="margin: 0; font-size: 12px; color: #DCE8F8;">
              Questions &amp; tasks auto-lock when Time Up arrives. Connect Google Cloud Sync to push live to all students.
            </p>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button type="button" class="btn btn-gold btn-sm" style="border-radius: 999px;" data-action="admin-create-exam">+ New Exam &amp; Questions</button>
            <button type="button" class="btn btn-outline btn-sm" style="border-radius: 999px; background: rgba(255,255,255,0.12); color: #fff; border-color: rgba(255,255,255,0.35);" data-action="admin-create-assignment">+ New Assignment</button>
            <button type="button" class="btn btn-outline btn-sm" style="border-radius: 999px; background: rgba(212,175,55,0.18); color: var(--gold-soft); border-color: var(--gold);" data-action="admin-publish-assessments-now">
              ${cloudUser ? "Publish Live to Cloud" : "Connect Cloud &amp; Publish"}
            </button>
          </div>
        </div>
      </div>
    `
    : "";

  const examsHtml = state.exams
    .map((exam) => {
      const userAttempts = attempts.filter((a) => a.examId === exam.id);
      const best = userAttempts.reduce((max, a) => (a.percentage > (max?.percentage || -1) ? a : max), null);
      const expired = isExamExpired(exam);
      const isFinal = exam.id === "exam-final";
      const statusClass = activityLocked ? "pending" : best ? (best.passed ? "done" : "pending") : expired ? "closed" : "upcoming";
      const statusLabel = activityLocked
        ? "Locked"
        : best
        ? `Best: ${best.scoredMarks}/${exam.totalMarks} (${best.percentage}%)`
        : expired
        ? "Closed"
        : "Upcoming";

      return `
        <div class="isceb-clean-card">
          <div style="display: flex; align-items: flex-start; gap: 12px;">
            <div class="isceb-navy-disc ${isFinal ? "disc-gold" : ""}">
              ${isFinal ? ISCEB_THIN_ICONS.trophy : ISCEB_THIN_ICONS.checklist}
            </div>
            <div style="min-width: 0; flex: 1;">
              <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; flex-wrap: wrap;">
                <h3 style="margin: 0; font-size: 15px; font-weight: 800; color: #0B2545; flex: 1 1 160px;">${escapeHtml(exam.title)}</h3>
                <span class="isceb-status-soft ${statusClass}">${escapeHtml(statusLabel)}</span>
              </div>
              <div style="display: flex; gap: 12px; flex-wrap: wrap; margin-top: 6px;">
                <span class="isceb-meta-inline">${exam.totalMarks} Marks &bull; ${(exam.questions || []).length} Qs</span>
                <span class="isceb-meta-inline">${ISCEB_THIN_ICONS.clock} ${exam.durationMinutes} Mins</span>
                <span class="isceb-meta-inline">Pass: ${exam.passingPercentage}%</span>
              </div>
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 10px;">
                <span class="isceb-meta-inline" style="color: ${expired ? "#991B1B" : "#475569"}; font-weight: 600;">
                  ${ISCEB_THIN_ICONS.calendar}
                  ${exam.openUntilMs
                    ? (expired ? "Time Up &bull; Closed" : `Closes ${formatDeadlineLabel(exam.openUntilMs)} (${formatRemainingDeadlineBadge(exam.openUntilMs)})`)
                    : "Always Open"}
                </span>
                <div style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center;">
                  <button type="button" class="isceb-pill-cta ${isFinal || !best ? "gold-text" : ""}" data-action="start-exam" data-exam-id="${escapeHtml(exam.id)}" ${(activityLocked || (expired && !adminLogged)) ? "disabled" : ""}>
                    ${activityLocked ? "Pending Approval" : expired ? "Closed" : best ? "Retake Exam" : "Start Exam"}
                    ${ISCEB_THIN_ICONS.chevronRight}
                  </button>
                  ${
                    adminLogged
                      ? `
                        <button type="button" class="btn btn-outline btn-sm" style="border-radius: 999px;" data-action="admin-edit-exam" data-exam-id="${escapeHtml(exam.id)}">Edit</button>
                        <button type="button" class="btn btn-outline btn-sm" style="border-radius: 999px; color: var(--err); border-color: rgba(185,28,28,0.35);" data-action="admin-delete-exam" data-exam-id="${escapeHtml(exam.id)}">Delete</button>
                      `
                      : ""
                  }
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  const assignHtml = state.assignments
    .map((asg) => {
      const sub = subs[asg.id];
      const expired = isAssignmentExpired(asg);
      const statusClass = activityLocked ? "pending" : sub?.grade !== undefined && sub?.grade !== null ? "done" : sub ? "upcoming" : expired ? "closed" : "pending";
      const statusLabel = activityLocked
        ? "Locked"
        : sub?.grade !== undefined && sub?.grade !== null
        ? `Graded: ${sub.grade}/${asg.maxMarks}`
        : sub
        ? "Submitted"
        : expired
        ? "Closed"
        : "Not Submitted";

      return `
        <div class="isceb-clean-card">
          <div style="display: flex; align-items: flex-start; gap: 12px;">
            <div class="isceb-navy-disc ${asg.isFinalProject ? "disc-gold" : ""}">
              ${ISCEB_THIN_ICONS.docEdit}
            </div>
            <div style="min-width: 0; flex: 1;">
              <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; flex-wrap: wrap;">
                <h3 style="margin: 0; font-size: 15px; font-weight: 800; color: #0B2545; flex: 1 1 160px;">${escapeHtml(asg.title)}</h3>
                <span class="isceb-status-soft ${statusClass}">${escapeHtml(statusLabel)}</span>
              </div>
              <p style="margin: 5px 0 0; font-size: 12.5px; color: #4A5F78; line-height: 1.45;">${escapeHtml(asg.topicDescription)}</p>
              ${
                asg.referenceUrl
                  ? `<div style="margin-top: 5px; font-size: 12px;"><a href="${escapeHtml(asg.referenceUrl)}" target="_blank" rel="noopener noreferrer" style="color: #0E3160; font-weight: 700;">Open Reference Brief Link &rsaquo;</a></div>`
                  : ""
              }
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 10px;">
                <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center;">
                  <span class="isceb-meta-inline">${asg.maxMarks} Marks${asg.isFinalProject ? " &bull; Capstone" : ""}</span>
                  ${asg.dueDateMs ? `<span class="isceb-meta-inline" style="color: ${expired ? "#991B1B" : "#475569"}; font-weight: 600;">${ISCEB_THIN_ICONS.calendar} ${expired ? "Closed" : `Due ${formatDeadlineLabel(asg.dueDateMs)}`}</span>` : ""}
                </div>
                <div style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center;">
                  <button type="button" class="isceb-pill-cta ${!sub && !expired ? "gold-text" : ""}" data-action="open-assignment" data-asg-id="${escapeHtml(asg.id)}" ${activityLocked ? "disabled" : ""}>
                    ${activityLocked ? "Pending Approval" : expired ? (sub ? "View Submission" : "View Prompt") : sub ? "View Details" : "Submit Now"}
                    ${ISCEB_THIN_ICONS.chevronRight}
                  </button>
                  ${
                    adminLogged
                      ? `
                        ${sub ? `<button type="button" class="btn btn-gold btn-sm" style="border-radius: 999px;" data-action="grade-assignment" data-asg-id="${escapeHtml(asg.id)}">Grade</button>` : ""}
                        <button type="button" class="btn btn-outline btn-sm" style="border-radius: 999px;" data-action="admin-edit-assignment" data-asg-id="${escapeHtml(asg.id)}">Edit</button>
                        <button type="button" class="btn btn-outline btn-sm" style="border-radius: 999px; color: var(--err); border-color: rgba(185,28,28,0.35);" data-action="admin-delete-assignment" data-asg-id="${escapeHtml(asg.id)}">Delete</button>
                      `
                      : ""
                  }
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  return `
    ${renderPageHeroBannerHtml({
      title: "Assignments & Exams",
      subtitle: "Submit, Attempt and Track Your Performance",
      iconSvg: ISCEB_THIN_ICONS.clipboardCheck
    })}
    ${adminBar}
    ${renderPendingApprovalBanner("exams & assignments")}
    <div class="two-col-grid">
      <div>
        <h2 style="margin: 0 0 10px; color: #0B2545; font-size: 16px; font-weight: 800;">Interactive Timed Examinations (${state.exams.length})</h2>
        ${examsHtml || '<div class="isceb-clean-card">No exams configured yet.</div>'}
      </div>
      <div>
        <h2 style="margin: 0 0 10px; color: #0B2545; font-size: 16px; font-weight: 800;">Practical Assignments &amp; Capstone (${state.assignments.length})</h2>
        ${assignHtml || '<div class="isceb-clean-card">No assignments configured yet.</div>'}
      </div>
    </div>
  `;
}

function loadImageAsset(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapCanvasTextLines(ctx, text, maxWidth) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function escapePdfTextString(str) {
  return String(str || "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014\u2022]/g, "-")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function measurePdfTextWidthPt(text, fontKey, fontSize, canvasCtx = null) {
  const clean = String(text || "");
  if (!clean) return 0;
  if (canvasCtx) {
    const fontFamilyMap = {
      F1: `${fontSize}px "Times New Roman", Times, Georgia, serif`,
      F2: `bold ${fontSize}px "Times New Roman", Times, Georgia, serif`,
      F3: `italic ${fontSize}px "Times New Roman", Times, Georgia, serif`,
      F4: `${fontSize}px Helvetica, Arial, sans-serif`,
      F5: `bold ${fontSize}px Helvetica, Arial, sans-serif`
    };
    canvasCtx.font = fontFamilyMap[fontKey] || `${fontSize}px serif`;
    return canvasCtx.measureText(clean).width * 0.96;
  }
  const isBold = fontKey === "F2" || fontKey === "F5";
  const isSans = fontKey === "F4" || fontKey === "F5";
  let units = 0;
  for (const ch of clean) {
    if (ch === " ") units += isSans ? 0.28 : 0.25;
    else if ("iljI!.,:;'|".includes(ch)) units += 0.28;
    else if ("frt()[]/-".includes(ch)) units += 0.36;
    else if ("mwMW@%".includes(ch)) units += isBold ? 0.86 : 0.8;
    else if (ch >= "A" && ch <= "Z") units += isBold ? 0.69 : 0.65;
    else units += isBold ? 0.53 : 0.49;
  }
  return units * fontSize;
}

function wrapPdfVectorLines(text, maxWidthPt, fontKey, fontSize, canvasCtx = null) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (measurePdfTextWidthPt(candidate, fontKey, fontSize, canvasCtx) <= maxWidthPt) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function pdfCirclePathOps(cx, cy, r) {
  const k = r * 0.55228475;
  return [
    `${(cx + r).toFixed(2)} ${cy.toFixed(2)} m`,
    `${(cx + r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx + k).toFixed(2)} ${(cy + r).toFixed(2)} ${cx.toFixed(2)} ${(cy + r).toFixed(2)} c`,
    `${(cx - k).toFixed(2)} ${(cy + r).toFixed(2)} ${(cx - r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx - r).toFixed(2)} ${cy.toFixed(2)} c`,
    `${(cx - r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx - k).toFixed(2)} ${(cy - r).toFixed(2)} ${cx.toFixed(2)} ${(cy - r).toFixed(2)} c`,
    `${(cx + k).toFixed(2)} ${(cy - r).toFixed(2)} ${(cx + r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx + r).toFixed(2)} ${cy.toFixed(2)} c`
  ].join("\n");
}

function pdfRoundRectPathOps(x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  const k = rr * 0.55228475;
  return [
    `${(x + rr).toFixed(2)} ${y.toFixed(2)} m`,
    `${(x + w - rr).toFixed(2)} ${y.toFixed(2)} l`,
    `${(x + w - rr + k).toFixed(2)} ${y.toFixed(2)} ${(x + w).toFixed(2)} ${(y + rr - k).toFixed(2)} ${(x + w).toFixed(2)} ${(y + rr).toFixed(2)} c`,
    `${(x + w).toFixed(2)} ${(y + h - rr).toFixed(2)} l`,
    `${(x + w).toFixed(2)} ${(y + h - rr + k).toFixed(2)} ${(x + w - rr + k).toFixed(2)} ${(y + h).toFixed(2)} ${(x + w - rr).toFixed(2)} ${(y + h).toFixed(2)} c`,
    `${(x + rr).toFixed(2)} ${(y + h).toFixed(2)} l`,
    `${(x + rr - k).toFixed(2)} ${(y + h).toFixed(2)} ${x.toFixed(2)} ${(y + h - rr + k).toFixed(2)} ${x.toFixed(2)} ${(y + h - rr).toFixed(2)} c`,
    `${x.toFixed(2)} ${(y + rr).toFixed(2)} l`,
    `${x.toFixed(2)} ${(y + rr - k).toFixed(2)} ${(x + rr - k).toFixed(2)} ${y.toFixed(2)} ${(x + rr).toFixed(2)} ${y.toFixed(2)} c h`
  ].join("\n");
}

function buildSinglePageLandscapeVectorPdf({
  certRecord,
  signerConfig,
  logoJpegBytes = null,
  logoPxW = 0,
  logoPxH = 0,
  ceoSigJpegBytes = null,
  ceoSigPxW = 0,
  ceoSigPxH = 0,
  founderSigJpegBytes = null,
  founderSigPxW = 0,
  founderSigPxH = 0,
  measureCtx = null
}) {
  const enc = new TextEncoder();
  const pageW = 841.89;
  const pageH = 595.28;
  const cx = pageW / 2;
  const cy = pageH / 2;
  const pdfY = (topY) => pageH - topY;
  const ops = [];

  const drawCenteredText = (fontKey, sizePt, topBaselineY, text, rgbStr) => {
    const clean = String(text || "");
    const w = measurePdfTextWidthPt(clean, fontKey, sizePt, measureCtx);
    const x = cx - w / 2;
    const y = pdfY(topBaselineY);
    ops.push(`BT /${fontKey} ${sizePt.toFixed(2)} Tf ${rgbStr} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escapePdfTextString(clean)}) Tj ET`);
  };

  const drawCenteredAtX = (xCenter, fontKey, sizePt, topBaselineY, text, rgbStr) => {
    const clean = String(text || "");
    const w = measurePdfTextWidthPt(clean, fontKey, sizePt, measureCtx);
    const x = xCenter - w / 2;
    const y = pdfY(topBaselineY);
    ops.push(`BT /${fontKey} ${sizePt.toFixed(2)} Tf ${rgbStr} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escapePdfTextString(clean)}) Tj ET`);
  };

  // 1. Warm reddish-cream base fill + smooth vector radial parchment shading
  ops.push("0.984 0.941 0.914 rg 0 0 841.89 595.28 re f");
  ops.push("q 0 0 841.89 595.28 re W n /Sh0 sh Q");

  // 2. Crisp Vector Guilloche Circles, Spokes & Center Watermark
  ops.push("q /GSwm gs 0.875 0.757 0.698 RG 0.875 0.757 0.698 rg");
  for (const [r, lw, dash] of [[142, 1.2, "[] 0"], [125, 0.9, "[5 5] 0"], [98, 1.1, "[] 0"], [71, 0.9, "[] 0"]]) {
    ops.push(`${lw} w ${dash} d\n${pdfCirclePathOps(cx, cy, r)}\nS`);
  }
  ops.push("[] 0 d 0.7 w");
  for (let deg = 0; deg < 360; deg += 15) {
    const rad = (deg * Math.PI) / 180;
    const rIn = deg % 30 === 0 ? 58 : 84;
    const rOut = 136;
    ops.push(
      `${(cx + Math.cos(rad) * rIn).toFixed(2)} ${(cy + Math.sin(rad) * rIn).toFixed(2)} m ` +
      `${(cx + Math.cos(rad) * rOut).toFixed(2)} ${(cy + Math.sin(rad) * rOut).toFixed(2)} l S`
    );
  }
  const wmW = measurePdfTextWidthPt("I S C E B", "F2", 44, measureCtx);
  ops.push(`BT /F2 44 Tf 0.875 0.757 0.698 rg 1 0 0 1 ${(cx - wmW / 2).toFixed(2)} ${(cy - 14).toFixed(2)} Tm (I S C E B) Tj ET`);
  ops.push("Q");

  // 3. Full-Frame Double Gold, Inner Navy & Fine Gold Vector Borders + Corner Diamonds
  ops.push("0.831 0.686 0.216 RG 4.8 w 14.40 14.40 813.09 566.48 re S");
  ops.push("0.027 0.102 0.200 RG 1.9 w 22.00 22.00 797.89 551.28 re S");
  ops.push("0.651 0.486 0.000 RG 0.9 w 30.70 30.70 780.49 533.88 re S");
  ops.push("0.831 0.686 0.216 rg");
  for (const [dx, dy] of [[30.7, 30.7], [pageW - 30.7, 30.7], [30.7, pageH - 30.7], [pageW - 30.7, pageH - 30.7]]) {
    const d = 4.6;
    ops.push(`${dx.toFixed(2)} ${(dy + d).toFixed(2)} m ${(dx + d).toFixed(2)} ${dy.toFixed(2)} l ${dx.toFixed(2)} ${(dy - d).toFixed(2)} l ${(dx - d).toFixed(2)} ${dy.toFixed(2)} l h f`);
  }

  // 4. Centered Official ISCEB Logo (high-res pre-blended onto parchment)
  let topCursor = 46;
  if (logoJpegBytes && logoPxW > 0 && logoPxH > 0) {
    const logoPtH = 62;
    const logoPtW = (logoPxW / logoPxH) * logoPtH;
    const logoX = cx - logoPtW / 2;
    const logoY = pdfY(topCursor + logoPtH);
    ops.push(`q ${logoPtW.toFixed(2)} 0 0 ${logoPtH.toFixed(2)} ${logoX.toFixed(2)} ${logoY.toFixed(2)} cm /Im0 Do Q`);
    topCursor += logoPtH + 14;
  } else {
    topCursor += 20;
  }

  // Optional Demo Pill
  if (certRecord.isDemo) {
    const pillW = 162;
    const pillH = 19;
    const px = cx - pillW / 2;
    const pyBottom = pdfY(topCursor + pillH);
    ops.push("0.957 0.886 0.639 rg 0.831 0.686 0.216 RG 1.1 w");
    ops.push(`${pdfRoundRectPathOps(px, pyBottom, pillW, pillH, pillH / 2)}\nB`);
    drawCenteredText("F5", 8.6, topCursor + 12.6, "DEMO CERTIFICATE PREVIEW", "0.027 0.102 0.200");
    topCursor += pillH + 16;
  } else {
    topCursor += 6;
  }

  // 5. Crisp Vector Institution Header, Subtitle & Diamond Divider
  drawCenteredText("F2", 11.6, topCursor, "INSTITUTE OF SUPPLY CHAIN EXCELLENCE BANGLADESH (ISCEB)", "0.027 0.102 0.200");
  topCursor += 15.5;
  drawCenteredText("F5", 9.6, topCursor, "POST GRADUATE DIPLOMA (PGD) IN SUPPLY CHAIN MANAGEMENT", "0.651 0.486 0.000");
  topCursor += 13;

  const divY = pdfY(topCursor);
  ops.push("0.831 0.686 0.216 RG 1.2 w");
  ops.push(`${(cx - 165).toFixed(2)} ${divY.toFixed(2)} m ${(cx - 12).toFixed(2)} ${divY.toFixed(2)} l ${(cx + 12).toFixed(2)} ${divY.toFixed(2)} m ${(cx + 165).toFixed(2)} ${divY.toFixed(2)} l S`);
  ops.push(`0.831 0.686 0.216 rg ${cx.toFixed(2)} ${(divY + 4.2).toFixed(2)} m ${(cx + 4.2).toFixed(2)} ${divY.toFixed(2)} l ${cx.toFixed(2)} ${(divY - 4.2).toFixed(2)} l ${(cx - 4.2).toFixed(2)} ${divY.toFixed(2)} l h f`);
  topCursor += 31;

  // 6. Crisp Vector Main Diploma Title
  const titleLines = wrapPdfVectorLines("POST GRADUATE DIPLOMA (PGD) IN SUPPLY CHAIN MANAGEMENT (SCM)", 690, "F2", 20, measureCtx);
  for (const tl of titleLines) {
    drawCenteredText("F2", 20, topCursor, tl, "0.027 0.102 0.200");
    topCursor += 25;
  }
  topCursor += 6;

  // 7. Conferral & Recipient Name + Vector Gold Underline
  drawCenteredText("F3", 12.6, topCursor, "This authoritative academic credential is officially conferred upon", "0.361 0.294 0.271");
  topCursor += 35;

  const recipientStr = String(certRecord.recipientName || "ISCEB Candidate");
  drawCenteredText("F2", 26, topCursor, recipientStr, "0.027 0.102 0.200");
  const namePtW = measurePdfTextWidthPt(recipientStr, "F2", 26, measureCtx);
  const underlineW = Math.max(205, Math.min(560, namePtW + 44));
  topCursor += 9;
  const ulY = pdfY(topCursor);
  ops.push(`0.831 0.686 0.216 RG 2.0 w ${(cx - underlineW / 2).toFixed(2)} ${ulY.toFixed(2)} m ${(cx + underlineW / 2).toFixed(2)} ${ulY.toFixed(2)} l S`);
  topCursor += 28;

  // 8. Recognition Narrative
  const narrative = "in recognition of successfully completing all 12 Specialization Modules and 48 Executive Lessons, Part 1: Basic (Foundation Level) & Part 2: Advance (Strategic & Analytical Level), Module Examinations, Capstone Project, and Final Comprehensive Assessment.";
  const narrativeLines = wrapPdfVectorLines(narrative, 660, "F1", 11.4, measureCtx);
  for (const nl of narrativeLines) {
    drawCenteredText("F1", 11.4, topCursor, nl, "0.243 0.200 0.184");
    topCursor += 17;
  }

  // 9. Symmetrical 3-Column Vector Signatories (Gated by Dual-Signature Approval)
  const normCert = normalizeCertificateRecord(certRecord);
  const showCeoSig = Boolean(certRecord.isDemo || normCert?.ceoSigned);
  const showFounderSig = Boolean(certRecord.isDemo || normCert?.founderSigned);
  const sigTopY = pageH - 89;
  const leftX = 175;
  const rightX = pageW - 175;
  const sigPdfY = pdfY(sigTopY);

  const hasCeoImg = Boolean(showCeoSig && ceoSigJpegBytes && ceoSigPxW > 0 && ceoSigPxH > 0);
  const hasFounderImg = Boolean(showFounderSig && founderSigJpegBytes && founderSigPxW > 0 && founderSigPxH > 0);

  const drawSignatureXObject = (imName, centerX, pxW, pxH) => {
    const maxW = 148;
    const maxH = 42;
    const scale = Math.min(maxW / pxW, maxH / pxH);
    const drawW = pxW * scale;
    const drawH = pxH * scale;
    const x = centerX - drawW / 2;
    const y = sigPdfY + 3;
    ops.push(`q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /${imName} Do Q`);
  };

  if (showCeoSig) {
    if (hasCeoImg) {
      drawSignatureXObject("Im1", leftX, ceoSigPxW, ceoSigPxH);
    }
  } else {
    drawCenteredAtX(leftX, "F3", 9.4, sigTopY - 10, "Awaiting CEO Signature", "0.604 0.482 0.337");
  }
  if (showFounderSig) {
    if (hasFounderImg) {
      drawSignatureXObject("Im2", rightX, founderSigPxW, founderSigPxH);
    }
  } else {
    drawCenteredAtX(rightX, "F3", 9.4, sigTopY - 10, "Awaiting Founder Signature", "0.604 0.482 0.337");
  }

  ops.push("0.549 0.478 0.447 RG 1.0 w");
  ops.push(`${(leftX - 88).toFixed(2)} ${sigPdfY.toFixed(2)} m ${(leftX + 88).toFixed(2)} ${sigPdfY.toFixed(2)} l S`);
  ops.push(`${(rightX - 88).toFixed(2)} ${sigPdfY.toFixed(2)} m ${(rightX + 88).toFixed(2)} ${sigPdfY.toFixed(2)} l S`);

  drawCenteredAtX(leftX, "F2", 12, sigTopY + 16, signerConfig.leftSignerName, "0.027 0.102 0.200");
  drawCenteredAtX(rightX, "F2", 12, sigTopY + 16, signerConfig.rightSignerName, "0.027 0.102 0.200");
  if (signerConfig.leftSignerTitle) {
    drawCenteredAtX(leftX, "F5", 10, sigTopY + 31, signerConfig.leftSignerTitle, "0.651 0.486 0.000");
  }
  drawCenteredAtX(rightX, "F5", 10, sigTopY + 31, signerConfig.rightSignerTitle, "0.651 0.486 0.000");

  drawCenteredAtX(cx, "F5", 10.6, sigTopY + 13, `Serial: ${certRecord.serial}`, "0.651 0.486 0.000");
  drawCenteredAtX(cx, "F4", 9.6, sigTopY + 28, `Issued: ${certRecord.issuedDate}`, "0.353 0.431 0.522");

  if (!certRecord.isDemo && !normCert?.isFullySigned) {
    const stampText = normCert?.status === "REVOKED"
      ? "REVOKED CERTIFICATE • NOT VALID"
      : `DRAFT • AWAITING OFFICIAL SIGNATURES (${normCert?.signatureCount || 0}/2) • NOT YET VALID`;
    drawCenteredAtX(cx, "F5", 8.6, sigTopY - 12, stampText, normCert?.status === "REVOKED" ? "0.725 0.110 0.110" : "0.706 0.325 0.035");
  }

  const streamStr = ops.join("\n") + "\n";
  const hasLogo = Boolean(logoJpegBytes && logoPxW > 0 && logoPxH > 0);
  const chunks = [];
  let offset = 0;
  const pushBytes = (u8) => {
    chunks.push(u8);
    offset += u8.length;
  };
  const pushText = (s) => pushBytes(enc.encode(s));

  pushText("%PDF-1.4\n");
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const offsets = [0];
  const addObj = (body) => {
    const id = offsets.length;
    offsets.push(offset);
    pushText(`${id} 0 obj\n${body}\nendobj\n`);
    return id;
  };

  let nextXObjId = 12;
  const xObjEntries = [];
  const logoObjId = hasLogo ? nextXObjId++ : null;
  if (logoObjId) xObjEntries.push(`/Im0 ${logoObjId} 0 R`);
  const ceoObjId = hasCeoImg ? nextXObjId++ : null;
  if (ceoObjId) xObjEntries.push(`/Im1 ${ceoObjId} 0 R`);
  const founderObjId = hasFounderImg ? nextXObjId++ : null;
  if (founderObjId) xObjEntries.push(`/Im2 ${founderObjId} 0 R`);
  const xObjDict = xObjEntries.length ? ` /XObject << ${xObjEntries.join(" ")} >>` : "";

  addObj("<< /Type /Catalog /Pages 2 0 R >>");
  addObj("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  addObj(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] ` +
      `/Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R /F4 7 0 R /F5 8 0 R >> ` +
      `/Shading << /Sh0 9 0 R >> /ExtGState << /GSwm 10 0 R >>${xObjDict} >> /Contents 11 0 R >>`
  );
  addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>");
  addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>");
  addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic /Encoding /WinAnsiEncoding >>");
  addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  addObj(
    "<< /ShadingType 3 /ColorSpace /DeviceRGB /Coords [420.95 310.0 15 420.95 297.64 520] /Extend [true true] " +
      "/Function << /FunctionType 3 /Domain [0 1] /Functions [ " +
      "<< /FunctionType 2 /Domain [0 1] /C0 [0.9922 0.9686 0.9529] /C1 [0.9843 0.9412 0.9137] /N 1 >> " +
      "<< /FunctionType 2 /Domain [0 1] /C0 [0.9843 0.9412 0.9137] /C1 [0.9529 0.8667 0.8196] /N 1 >> " +
      "] /Bounds [0.65] /Encode [0 1 0 1] >> >>"
  );
  addObj("<< /Type /ExtGState /ca 0.34 /CA 0.34 >>");
  const streamBytes = enc.encode(streamStr);
  offsets.push(offset);
  pushText(`11 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
  pushBytes(streamBytes);
  pushText("\nendstream\nendobj\n");

  const appendJpegObj = (objId, bytes, w, h) => {
    offsets.push(offset);
    pushText(
      `${objId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`
    );
    pushBytes(bytes);
    pushText("\nendstream\nendobj\n");
  };
  if (logoObjId) appendJpegObj(logoObjId, logoJpegBytes, logoPxW, logoPxH);
  if (ceoObjId) appendJpegObj(ceoObjId, ceoSigJpegBytes, ceoSigPxW, ceoSigPxH);
  if (founderObjId) appendJpegObj(founderObjId, founderSigJpegBytes, founderSigPxW, founderSigPxH);

  const xrefStart = offset;
  pushText(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let i = 1; i < offsets.length; i++) {
    pushText(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  pushText(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);

  const out = new Uint8Array(offset);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function buildSinglePageLandscapePdfFromJpeg(jpegBytes, pxWidth, pxHeight) {
  const enc = new TextEncoder();
  const pageW = 841.89;
  const pageH = 595.28;
  const contentStreamStr = `q ${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm /Im0 Do Q\n`;

  const chunks = [];
  let offset = 0;
  const pushBytes = (u8) => {
    chunks.push(u8);
    offset += u8.length;
  };
  const pushText = (str) => pushBytes(enc.encode(str));

  pushText("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n");
  const offsets = [0];

  offsets.push(offset);
  pushText("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  offsets.push(offset);
  pushText("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  offsets.push(offset);
  pushText(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  offsets.push(offset);
  pushText(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pxWidth} /Height ${pxHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushText("\nendstream\nendobj\n");

  offsets.push(offset);
  pushText(`5 0 obj\n<< /Length ${contentStreamStr.length} >>\nstream\n${contentStreamStr}endstream\nendobj\n`);

  const xrefStart = offset;
  pushText("xref\n0 6\n0000000000 65535 f \n");
  for (let i = 1; i <= 5; i++) {
    pushText(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  pushText(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);

  const out = new Uint8Array(offset);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

async function exportLandscapeCertificatePdf(certRecord, signerConfig, { previewOnly = false } = {}) {
  if (!certRecord) return;
  showToast(previewOnly ? "Opening crisp HD Certificate viewer..." : "Preparing crisp Vector Landscape Certificate PDF...");

  const measureCanvas = document.createElement("canvas");
  const measureCtx = measureCanvas.getContext("2d");

  let logoJpegBytes = null;
  let logoPxW = 0;
  let logoPxH = 0;
  const logoImg = await loadImageAsset("./isceb-logo.webp");
  if (logoImg && logoImg.width > 0 && logoImg.height > 0) {
    logoPxW = logoImg.naturalWidth || logoImg.width;
    logoPxH = logoImg.naturalHeight || logoImg.height;
    const logoCanvas = document.createElement("canvas");
    logoCanvas.width = logoPxW;
    logoCanvas.height = logoPxH;
    const lctx = logoCanvas.getContext("2d");
    lctx.fillStyle = "#FDF7F3";
    lctx.fillRect(0, 0, logoPxW, logoPxH);
    lctx.globalCompositeOperation = "multiply";
    lctx.drawImage(logoImg, 0, 0, logoPxW, logoPxH);
    const logoBlob = await new Promise((resolve) => logoCanvas.toBlob(resolve, "image/jpeg", 0.98));
    if (logoBlob) {
      logoJpegBytes = new Uint8Array(await logoBlob.arrayBuffer());
    }
  }

  const rasterizeSignatureOnParchment = async (url) => {
    const img = await loadImageAsset(url);
    if (!img || img.width <= 0 || img.height <= 0) return { bytes: null, w: 0, h: 0 };
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#F7E9E0";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise((resolve) => c.toBlob(resolve, "image/jpeg", 0.96));
    return {
      bytes: blob ? new Uint8Array(await blob.arrayBuffer()) : null,
      w,
      h
    };
  };

  const [ceoSig, founderSig] = await Promise.all([
    rasterizeSignatureOnParchment("./sig-ceo.png"),
    rasterizeSignatureOnParchment("./sig-founder.png")
  ]);

  const pdfBytes = buildSinglePageLandscapeVectorPdf({
    certRecord,
    signerConfig,
    logoJpegBytes,
    logoPxW,
    logoPxH,
    ceoSigJpegBytes: ceoSig.bytes,
    ceoSigPxW: ceoSig.w,
    ceoSigPxH: ceoSig.h,
    founderSigJpegBytes: founderSig.bytes,
    founderSigPxW: founderSig.w,
    founderSigPxH: founderSig.h,
    measureCtx
  });
  const pdfBlob = new Blob([pdfBytes], { type: "application/pdf" });
  const safeSerial = String(certRecord.serial || "ISCEB-PGD").replace(/[^A-Za-z0-9_-]/g, "_");
  const fileName = `ISCEB-Certificate-${safeSerial}.pdf`;
  const pdfUrl = URL.createObjectURL(pdfBlob);

  if (!previewOnly) {
    const dlLink = document.createElement("a");
    dlLink.href = pdfUrl;
    dlLink.download = fileName;
    document.body.appendChild(dlLink);
    dlLink.click();
    dlLink.remove();
  }

  presentMediaPreviewModal(
    {
      id: `cert-pdf-${safeSerial}`,
      type: "PDF",
      title: `ISCEB Official Landscape Certificate (${certRecord.serial})`,
      fileName,
      fileSizeBytes: pdfBlob.size,
      fileSizeFormatted: formatBytes(pdfBlob.size)
    },
    pdfUrl,
    pdfBlob,
    { allowDownload: true }
  );
  showToast(previewOnly ? "Zoom in up to 500% — crisp Vector PDF ready." : "Crisp Vector Landscape Certificate PDF ready.");
}

function renderLearning() {
  const user = getActiveUser();
  const stats = getOverallStats();
  const rawCert = state.certificatesByUser[user.id];
  const cert = stats.certEligible && rawCert ? normalizeCertificateRecord(rawCert) : null;
  const certificatesEnabled = state.settings.certificatesEnabled !== false;
  const demoCertEnabled = state.settings.demoCertificateEnabled !== false || isAdminUser();
  const demoRecord = {
    recipientName: "ISCEB Sample Candidate",
    serial: "ISCEB-DEMO-PGD-2026",
    issuedDate: new Date().toISOString().slice(0, 10),
    isDemo: true,
    ceoSigned: true,
    founderSigned: true,
    status: "VALID",
    signatureCount: 2,
    isFullySigned: true
  };
  const showingDemo = Boolean(demoCertificateActive && demoCertEnabled);
  const displayedCert = showingDemo ? demoRecord : cert;
  const canExportDisplayedPdf = Boolean(
    displayedCert &&
      ((!displayedCert.isDemo && stats.certEligible) || (displayedCert.isDemo && isAdminUser()))
  );
  const leftSignerName = state.settings.leftSignerName || "Hasina Akter Khan";
  const leftSignerTitle = state.settings.leftSignerTitle || "Chairman & CEO";
  const rightSignerName = state.settings.authorizedSignerName || "Md. Amirul Islam";
  const rightSignerTitle = state.settings.authorizedSignerTitle || "Founder of ISCEB";

  const statusBadgeClass = cert
    ? (cert.status === "VALID" ? "badge-ok" : cert.status === "REVOKED" ? "badge-err" : "badge-warn")
    : (stats.certEligible ? "badge-gold" : "badge-warn");
  const statusBadgeText = cert
    ? (cert.status === "VALID"
        ? "Verified Valid (2/2)"
        : cert.status === "REVOKED"
          ? "Revoked"
          : cert.status === "PARTIALLY_SIGNED"
            ? "Partially Signed (1/2)"
            : "Pending Signatures (0/2)")
    : (stats.certEligible ? "Eligible" : "Locked");

  return `
    ${renderPendingApprovalBanner("learning & certificates")}
    <div class="two-col-grid no-print">
      <div class="card cert-watermark-card">
        <div class="flex-header-between" style="margin-bottom: 10px;">
          <h3 style="margin: 0; color: var(--navy);">Certificate Eligibility Dashboard</h3>
          <span class="badge ${statusBadgeClass}" id="learningCertStatusBadge">${statusBadgeText}</span>
        </div>
        <div style="display: grid; gap: 8px; font-size: 13.5px; margin-bottom: 14px;">
          <div style="display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap;">
            <span>1. All Lectures Completed: <strong>${stats.completedCount} / ${stats.totalClasses}</strong></span>
            <span class="badge ${stats.allClassesCompleted ? "badge-ok" : "badge-warn"}">${stats.allClassesCompleted ? "Completed" : "Locked"}</span>
          </div>
          <div style="display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap;">
            <span>2. All Timed Exams Passed: <strong>${stats.passedExamsCount} / ${stats.totalExams}</strong></span>
            <span class="badge ${stats.allExamsPassed ? "badge-ok" : "badge-warn"}">${stats.allExamsPassed ? "Passed" : "Pending"}</span>
          </div>
          <div style="display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap;">
            <span>3. All Assignments Submitted: <strong>${stats.submittedAssignmentsCount} / ${stats.totalAssignments}</strong></span>
            <span class="badge ${stats.allAssignmentsSubmitted ? "badge-ok" : "badge-warn"}">${stats.allAssignmentsSubmitted ? "Submitted" : "Pending"}</span>
          </div>
          <div>4. Active Study Hours: <strong>${formatSeconds(stats.totalSeconds)}</strong> • Student ID: <strong>${escapeHtml(user.studentId || "Guest")}</strong></div>
        </div>
        ${
          cert && !cert.isFullySigned && cert.status !== "REVOKED"
            ? `<div style="margin-bottom: 12px; padding: 10px 12px; border-radius: 10px; background: #FFFBEB; border: 1.5px solid #F59E0B; color: #92400E; font-size: 12.5px;">
                <strong>Awaiting Official Approval — Not Yet Valid</strong><br/>
                Your certificate request has been sent to the Admin Panel. Once <strong>${escapeHtml(rightSignerName)}</strong> (${escapeHtml(rightSignerTitle)}) approves it, both official signatures (<strong>${escapeHtml(leftSignerName)}</strong> &amp; <strong>${escapeHtml(rightSignerName)}</strong>) will be attached and your certificate will become VALID.
              </div>`
            : ""
        }
        ${
          !stats.certEligible
            ? `<div id="certLockedNotice" style="margin-bottom: 12px; padding: 10px 12px; border-radius: 10px; background: var(--warn-bg); border: 1px solid #FCD34D; color: #92400E; font-size: 12.5px;">
                <strong>Official Certificate &amp; PDF Locked</strong><br/>
                Complete all requirements to unlock generation &amp; PDF download:
                <ul style="margin: 6px 0 0; padding-left: 18px;">
                  ${stats.certMissingReasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}
                </ul>
              </div>`
            : ""
        }
        ${
          !certificatesEnabled
            ? `<div style="margin-bottom: 10px; padding: 8px 12px; border-radius: 8px; background: var(--warn-bg); color: var(--warn); font-size: 12.5px; font-weight: 700;">Official certificate generation is currently paused by the ISCEB Administrator.</div>`
            : ""
        }
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button type="button" class="btn btn-gold" data-action="issue-certificate" ${!certificatesEnabled || !stats.certEligible ? "disabled" : ""}>
            ${!stats.certEligible ? "Certificate Locked (Complete Course)" : cert ? "Regenerate Unsigned PGD Certificate" : "Generate Official PGD Certificate"}
          </button>
          ${
            demoCertEnabled
              ? `<button type="button" class="btn btn-outline" data-action="preview-demo-certificate">
                  ${demoCertificateActive ? "Hide Demo Preview" : "Preview Sample Certificate"}
                </button>`
              : ""
          }
          ${
            canExportDisplayedPdf
              ? `<button type="button" class="btn btn-primary" data-action="download-certificate-pdf">Save Landscape PDF</button>
                 <button type="button" class="btn btn-outline" data-action="zoom-certificate-pdf">Zoom / View HD</button>
                 <button type="button" class="btn btn-outline" onclick="window.print()">Print</button>`
              : showingDemo
              ? `<span class="badge badge-navy">Sample View Only • PDF Locked Until Eligible</span>`
              : ""
          }
        </div>
      </div>

      <div class="card cert-watermark-card">
        <h3 style="margin: 0 0 10px; color: var(--navy);">Verify Certificate Serial</h3>
        <p style="margin: 0 0 10px; font-size: 13px; color: var(--muted);">Enter an ISCEB Certificate ID to validate authenticity &amp; dual signatures.</p>
        <div style="display: flex; gap: 8px; align-items: center;">
          <input type="text" id="verifyCertInput" class="input" style="min-width: 0; flex: 1;" placeholder="e.g. ${escapeHtml(cert?.serial || "ISCEB-PGD-2026-1001")}" />
          <button type="button" class="btn btn-primary btn-sm" style="white-space: nowrap; flex-shrink: 0;" data-action="verify-cert">Verify</button>
        </div>
        <div id="verifyCertResult" style="margin-top: 10px; font-size: 13px;"></div>
      </div>
    </div>

    ${
      displayedCert
        ? `
      <div class="cert-sheet">
        <div class="cert-sheet-inner">
          <div class="cert-logo-wrap">
            <img src="./isceb-logo.webp" alt="ISCEB" />
          </div>
          ${displayedCert.isDemo ? `<div class="cert-demo-pill">DEMO CERTIFICATE PREVIEW</div>` : ""}
          ${
            !displayedCert.isDemo && !displayedCert.isFullySigned
              ? `<div class="cert-status-pill ${displayedCert.status === "REVOKED" ? "cert-status-pill-revoked" : "cert-status-pill-pending"}">
                  ${displayedCert.status === "REVOKED" ? "REVOKED CERTIFICATE • NOT VALID" : `AWAITING OFFICIAL SIGNATURES (${displayedCert.signatureCount}/2) • NOT YET VALID`}
                </div>`
              : ""
          }
          <div class="cert-institution">
            Institute of Supply Chain Excellence Bangladesh (ISCEB)
          </div>
          <div class="cert-subtitle">Post Graduate Diploma (PGD) in Supply Chain Management</div>
          <h2 class="cert-title">POST GRADUATE DIPLOMA (PGD) IN SUPPLY CHAIN MANAGEMENT (SCM)</h2>
          <p class="cert-confer">This authoritative academic credential is officially conferred upon</p>
          <div class="cert-recipient">
            ${escapeHtml(displayedCert.recipientName)}
          </div>
          <p class="cert-narrative">
            in recognition of successfully completing all 12 Specialization Modules and 48 Executive Lessons, Part 1: Basic (Foundation Level) &amp; Part 2: Advance (Strategic &amp; Analytical Level), Module Examinations, Capstone Project, and Final Comprehensive Assessment.
          </p>
          <div class="cert-signatories-grid">
            <div class="cert-sig-col">
              <div class="cert-sig-space">
                ${
                  displayedCert.isDemo || displayedCert.ceoSigned
                    ? `<img src="./sig-ceo.png" class="cert-sig-img" alt="${escapeHtml(leftSignerName)} signature" />`
                    : `<span class="cert-sig-pending">Awaiting Signature</span>`
                }
              </div>
              <div class="cert-sig-line">${escapeHtml(leftSignerName)}</div>
              ${leftSignerTitle ? `<div class="cert-sig-title">${escapeHtml(leftSignerTitle)}</div>` : ""}
            </div>
            <div class="cert-sig-col">
              <div style="font-weight: 800; color: var(--gold-dark);">Serial: ${escapeHtml(displayedCert.serial)}</div>
              <div style="color: var(--muted);">Issued: ${escapeHtml(displayedCert.issuedDate)}</div>
              ${
                !displayedCert.isDemo
                  ? `<div style="margin-top: 4px; font-size: 10.5px; font-weight: 800; color: ${displayedCert.isFullySigned ? "#166534" : displayedCert.status === "REVOKED" ? "#991B1B" : "#B45309"};">
                      ${displayedCert.isFullySigned ? "VALID • 2/2 SIGNED" : displayedCert.status === "REVOKED" ? "REVOKED" : `PENDING (${displayedCert.signatureCount}/2)`}
                    </div>`
                  : ""
              }
            </div>
            <div class="cert-sig-col">
              <div class="cert-sig-space">
                ${
                  displayedCert.isDemo || displayedCert.founderSigned
                    ? `<img src="./sig-founder.png" class="cert-sig-img" alt="${escapeHtml(rightSignerName)} signature" />`
                    : `<span class="cert-sig-pending">Awaiting Signature</span>`
                }
              </div>
              <div class="cert-sig-line">${escapeHtml(rightSignerName)}</div>
              <div class="cert-sig-title">${escapeHtml(rightSignerTitle)}</div>
            </div>
          </div>
        </div>
      </div>
    `
        : ""
    }
  `;
}

function getMemberPhotoSrc(member) {
  if (member?.photoUrl) return member.photoUrl;
  const uri = typeof member?.photoUri === "string" ? member.photoUri.trim() : "";
  if (uri && (uri.startsWith("http://") || uri.startsWith("https://") || uri.startsWith("data:image/"))) {
    return uri;
  }
  const map = {
    amirul: "./admin-amirul.webp",
    hasina: "./member-hasina.webp",
    masudur: "./member-masudur.webp",
    asif: "./member-asif.webp",
    mashiur: "./member-mashiur.webp",
    shajibul: "./member-shajibul.webp",
    tonmoy: "./member-tonmoy.webp",
    nafiul: "./admin-nafiul.webp"
  };
  return map[member?.builtInPhotoKey] || "";
}

function renderMemberAvatarHtml(member, sizePx = 68) {
  const src = getMemberPhotoSrc(member);
  const ringColor = "var(--gold)";
  if (src) {
    return `<img src="${escapeHtml(src)}" alt="${escapeHtml(member.fullName)}" class="portrait-avatar" style="width: ${sizePx}px; height: ${sizePx}px; flex-shrink: 0; object-fit: cover; object-position: center 20%; border: 2.5px solid ${ringColor}; background: var(--navy);" />`;
  }
  const initials = String(member?.fullName || "IM")
    .split(" ")
    .filter((w) => w && w.toLowerCase() !== "md.")
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("") || "IM";
  return `<div class="portrait-avatar" style="width: ${sizePx}px; height: ${sizePx}px; flex-shrink: 0; display: grid; place-items: center; background: var(--navy); color: var(--gold); font-weight: 800; font-size: ${Math.round(sizePx * 0.34)}px; border: 2.5px solid var(--gold);">${escapeHtml(initials)}</div>`;
}

function renderMemberDetailHtml(member) {
  const skillsHtml = Array.isArray(member.skillsAndExpertise) && member.skillsAndExpertise.length
    ? `<div style="display: flex; flex-wrap: wrap; gap: 6px;">${member.skillsAndExpertise
        .map((s) => `<span class="badge badge-navy" style="font-size: 11px;">${escapeHtml(s)}</span>`)
        .join("")}</div>`
    : `<span style="color: var(--muted); font-style: italic; font-size: 12.5px;">Not specified</span>`;
  const devExtra = member.id === "member-developer-nafiul" ? state.developerProfile : null;

  return `
    <div style="display: grid; gap: 14px;">
      <div class="card-navy" style="border-radius: 14px; padding: 18px; display: flex; gap: 16px; align-items: center; flex-wrap: wrap;">
        ${renderMemberAvatarHtml(member, 92)}
        <div style="flex: 1; min-width: 220px;">
          <span class="badge badge-gold">${escapeHtml(member.designation || "ISCEB Member")}</span>
          <h3 style="margin: 6px 0 3px; color: #fff; font-size: 20px;">${escapeHtml(member.fullName)}</h3>
          <div style="font-size: 13px; color: var(--gold-soft); font-weight: 700;">${escapeHtml(member.professionalIdentity || "")}</div>
          ${member.roleInIsceb ? `<div style="font-size: 12px; color: #CBD5E1; margin-top: 4px;">${escapeHtml(member.roleInIsceb)}</div>` : ""}
        </div>
      </div>

      ${member.currentOrganization || member.roleInIsceb ? `
        <div style="background: var(--surface-muted); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px;">
          <div style="font-weight: 800; color: var(--navy); font-size: 13px; margin-bottom: 4px;">Organization & Role in ISCEB</div>
          ${member.currentOrganization ? `<div style="font-size: 13px; color: #1E293B;"><strong>Workplace:</strong> ${escapeHtml(member.currentOrganization)}</div>` : ""}
          ${member.roleInIsceb ? `<div style="font-size: 13px; color: #1E293B; margin-top: 2px;"><strong>Role in ISCEB:</strong> ${escapeHtml(member.roleInIsceb)}</div>` : ""}
        </div>` : ""}

      ${member.educationalQualification ? `
        <div style="background: var(--surface-muted); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px;">
          <div style="font-weight: 800; color: var(--navy); font-size: 13px; margin-bottom: 4px;">Education</div>
          <div style="font-size: 13px; color: #334155; white-space: pre-line;">${escapeHtml(member.educationalQualification)}</div>
        </div>` : ""}

      ${member.professionalExperience ? `
        <div style="background: var(--surface-muted); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px;">
          <div style="font-weight: 800; color: var(--navy); font-size: 13px; margin-bottom: 4px;">Professional Experience</div>
          <div style="font-size: 13px; color: #334155; white-space: pre-line;">${escapeHtml(member.professionalExperience)}</div>
        </div>` : ""}

      <div style="background: var(--surface-muted); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px;">
        <div style="font-weight: 800; color: var(--navy); font-size: 13px; margin-bottom: 6px;">Core Competencies & Skills</div>
        ${skillsHtml}
      </div>

      ${member.biography ? `
        <div style="background: var(--surface-muted); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px;">
          <div style="font-weight: 800; color: var(--navy); font-size: 13px; margin-bottom: 4px;">About Me & Biography</div>
          <div style="font-size: 13px; color: #334155; white-space: pre-line; line-height: 1.55;">${escapeHtml(member.biography)}</div>
        </div>` : ""}

      ${devExtra ? `
        ${devExtra.mission || devExtra.vision ? `
          <div style="background: var(--surface-muted); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; display: grid; gap: 6px;">
            <div style="font-weight: 800; color: var(--navy); font-size: 13px;">Mission &amp; Vision</div>
            ${devExtra.mission ? `<div style="font-size: 13px; color: #334155;"><strong>Mission:</strong> ${escapeHtml(devExtra.mission)}</div>` : ""}
            ${devExtra.vision ? `<div style="font-size: 13px; color: #334155;"><strong>Vision:</strong> ${escapeHtml(devExtra.vision)}</div>` : ""}
          </div>` : ""}
        ${devExtra.projectInformation ? `
          <div style="background: var(--surface-muted); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px;">
            <div style="font-weight: 800; color: var(--navy); font-size: 13px; margin-bottom: 4px;">About This Project (ISCEB App)</div>
            <div style="font-size: 13px; color: #334155; line-height: 1.5;">${escapeHtml(devExtra.projectInformation)}</div>
          </div>` : ""}
        ${devExtra.personalPhilosophy || devExtra.personalInterests ? `
          <div style="background: #FDF7F3; border: 1px solid #EBD3C5; border-radius: 12px; padding: 12px 14px; display: grid; gap: 6px;">
            <div style="font-weight: 800; color: var(--navy); font-size: 13px;">Personal Philosophy &amp; Interests</div>
            ${devExtra.personalPhilosophy ? `<div style="font-size: 13px; color: #1E293B; font-style: italic;">“${escapeHtml(devExtra.personalPhilosophy)}”</div>` : ""}
            ${devExtra.personalInterests ? `<div style="font-size: 12.5px; color: #475569;"><strong>Interests:</strong> ${escapeHtml(devExtra.personalInterests)}</div>` : ""}
          </div>` : ""}
      ` : ""}

      ${member.contactInformation ? `
        <div style="background: #F8FAFC; border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px;">
          <div style="font-weight: 800; color: var(--navy); font-size: 13px; margin-bottom: 4px;">Contact & Affiliation</div>
          <div style="font-size: 12.5px; color: var(--muted);">${escapeHtml(member.contactInformation)}</div>
        </div>` : ""}
    </div>
  `;
}

function renderDirectory() {
  const sortedMembers = [...state.members].sort((a, b) => Number(a.displayOrder || 99) - Number(b.displayOrder || 99));

  return `
    <div class="card card-navy" style="margin-bottom: 16px;">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
        <div>
          <span class="badge badge-gold">ISCEB Official Directory</span>
          <h2 style="margin: 6px 0 4px; color: #fff; font-size: 20px;">ISCEB Members & Executive Leadership</h2>
          <p style="margin: 0; font-size: 13px; color: #CBD5E1;">Official leadership, faculty tutors, corporate advisors & technology team (${sortedMembers.length} active profiles). Click any profile to view full biography and credentials.</p>
        </div>
        ${isAdminUser() ? `<button type="button" class="btn btn-primary btn-sm" data-action="add-member" style="background: var(--gold); color: var(--navy); font-weight: 800;">+ Add ISCEB Member</button>` : ""}
      </div>
    </div>

    <div class="members-blue-block-grid">
      <div class="two-col-grid" style="gap: 14px;">
        ${sortedMembers
          .map((m) => {
            const isFounder = m.id === "member-founder-amirul" || m.builtInPhotoKey === "amirul";
            const cardClass = isFounder
              ? "card member-directory-card is-founder"
              : "card member-directory-card";
            return `
          <div class="${cardClass}">
            <div>
              <div style="display: flex; gap: 14px; align-items: center; margin-bottom: 10px;">
                ${renderMemberAvatarHtml(m, 72)}
                <div style="min-width: 0; flex: 1;">
                  ${m.designation ? `<div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 4px;"><span class="badge badge-gold">${escapeHtml(m.designation)}</span></div>` : ""}
                  <h4 style="margin: 2px 0; color: var(--navy); font-size: 16px; line-height: 1.25;">${escapeHtml(m.fullName)}</h4>
                  <div style="font-size: 12px; font-weight: 700; color: var(--gold-dark); margin-top: 2px;">${escapeHtml(m.roleInIsceb || m.currentOrganization || "")}</div>
                </div>
              </div>
              ${m.professionalIdentity ? `<div style="font-size: 12.5px; font-weight: 600; color: #1E293B; margin-bottom: 6px;">${escapeHtml(m.professionalIdentity)}</div>` : ""}
              <p style="margin: 0 0 10px; font-size: 12.5px; color: #475569; line-height: 1.48; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;">${escapeHtml(m.biography || "")}</p>
            </div>
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; padding-top: 10px; border-top: 1px solid #E6EEF8;">
              <button type="button" class="btn btn-primary btn-sm" data-action="view-member" data-member-id="${escapeHtml(m.id)}">View Full Profile →</button>
              ${
                isAdminUser()
                  ? `<div style="display: flex; gap: 6px; flex-wrap: wrap;">
                      <button type="button" class="btn btn-outline btn-sm" data-action="edit-member" data-member-id="${escapeHtml(m.id)}">Edit</button>
                      <button type="button" class="btn btn-outline btn-sm" data-action="move-member-up" data-member-id="${escapeHtml(m.id)}">Up</button>
                      ${m.id !== "member-founder-amirul" ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete-member" data-member-id="${escapeHtml(m.id)}">Remove</button>` : ""}
                    </div>`
                  : `<span style="font-size: 11px; color: var(--muted);">${escapeHtml(m.currentOrganization || "")}</span>`
              }
            </div>
          </div>
        `;
          })
          .join("")}
      </div>
    </div>
  `;
}

function formatAboutItemsForTextarea(list, separator = ": ") {
  return (Array.isArray(list) ? list : [])
    .map((item) => {
      const title = String(item?.title || "").trim();
      const desc = String(item?.description || "").trim();
      return desc ? `${title}${separator}${desc}` : title;
    })
    .filter(Boolean)
    .join("\n");
}

function parseAboutItemsFromTextarea(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.search(/\s*(?::|—|–|-)\s+/);
      if (idx > 0) {
        const title = line.slice(0, idx).trim();
        const description = line.slice(idx).replace(/^\s*(?::|—|–|-)\s+/, "").trim();
        return { title, description };
      }
      return { title: line, description: "" };
    });
}

function parseAboutContactLines(text) {
  return String(text || "")
    .split(/[\r\n,]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

const NOTICE_CATEGORY_LABELS = {
  GENERAL: { label: "General Notice", badgeClass: "badge-green" },
  SCHEDULE: { label: "Class Schedule", badgeClass: "badge-navy" },
  EXAM: { label: "Exam & Assessment", badgeClass: "badge-gold" },
  URGENT: { label: "Urgent Circular", badgeClass: "badge-red" }
};

function formatNoticeTimestamp(ms) {
  try {
    return new Date(Number(ms || Date.now())).toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch (_) {
    return "Recent";
  }
}

function renderNoticeBoard() {
  const allNotices = normalizeNotices(state.notices);
  const filtered =
    noticeCategoryFilter === "ALL"
      ? allNotices
      : allNotices.filter((n) => n.category === noticeCategoryFilter);
  const isAdmin = isAdminUser();

  const filterButtons = [
    { key: "ALL", label: `All Notices (${allNotices.length})` },
    { key: "GENERAL", label: `General (${allNotices.filter((n) => n.category === "GENERAL").length})` },
    { key: "SCHEDULE", label: `Schedule (${allNotices.filter((n) => n.category === "SCHEDULE").length})` },
    { key: "EXAM", label: `Exam (${allNotices.filter((n) => n.category === "EXAM").length})` },
    { key: "URGENT", label: `Urgent (${allNotices.filter((n) => n.category === "URGENT").length})` }
  ]
    .map(
      (f) => `<button type="button" class="isceb-pill-tab ${noticeCategoryFilter === f.key ? "active" : ""}" data-action="filter-notice-category" data-category="${f.key}">${escapeHtml(f.label)}</button>`
    )
    .join("");

  const cardsHtml = filtered.length
    ? filtered
        .map((notice) => {
          const catMeta = NOTICE_CATEGORY_LABELS[notice.category] || NOTICE_CATEGORY_LABELS.GENERAL;
          const att = notice.attachment;
          const isCloudSynced = att ? isCloudSyncedMedia(att) : false;
          const noticeDate = new Date(Number(notice.updatedAtMs || Date.now()));
          const monthShort = isNaN(noticeDate.getTime())
            ? "NEW"
            : noticeDate.toLocaleString("en-US", { month: "short" }).toUpperCase();
          const dayNum = isNaN(noticeDate.getTime())
            ? "--"
            : String(noticeDate.getDate()).padStart(2, "0");

          const attHtml = att
            ? `<div style="margin-top: 10px; padding: 10px 12px; border-radius: 12px; border: 1px solid #D5E2F2; background: #F7FAFE; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
                <div style="min-width: 0; flex: 1 1 200px;">
                  <div style="font-weight: 700; color: #0B2545; font-size: 13px; word-break: break-word;">${escapeHtml(att.title || att.fileName || "Notice Attachment")}</div>
                  <div style="font-size: 11.5px; color: #526780; margin-top: 2px;">
                    ${escapeHtml(att.type || "DOCUMENT")} &bull; ${escapeHtml(att.fileSizeFormatted || "Attachment")} ${isCloudSynced ? "&bull; Cloud Synced" : "&bull; Local Cached"}
                  </div>
                </div>
                <button type="button" class="isceb-pill-cta gold-text" data-action="open-notice-attachment" data-notice-id="${escapeHtml(notice.id)}">Open / Download ${ISCEB_THIN_ICONS.chevronRight}</button>
              </div>`
            : "";

          const adminControls = isAdmin
            ? `<div style="display: flex; gap: 6px; flex-wrap: wrap;">
                <button type="button" class="btn btn-outline btn-sm" style="border-radius: 999px;" data-action="toggle-pin-notice" data-notice-id="${escapeHtml(notice.id)}">${notice.isPinned ? "Unpin" : "Pin Top"}</button>
                <button type="button" class="btn btn-outline btn-sm" style="border-radius: 999px;" data-action="edit-notice" data-notice-id="${escapeHtml(notice.id)}">Edit</button>
                <button type="button" class="btn btn-danger btn-sm" style="border-radius: 999px;" data-action="delete-notice" data-notice-id="${escapeHtml(notice.id)}">Delete</button>
              </div>`
            : "";

          return `
            <div class="isceb-clean-card ${notice.isPinned ? "is-pinned" : ""}">
              <div style="display: flex; align-items: flex-start; gap: 12px;">
                <div class="isceb-navy-badge" style="min-width: 56px; width: 56px;">
                  <span class="badge-top">${escapeHtml(monthShort)}</span>
                  <span class="badge-num">${escapeHtml(dayNum)}</span>
                </div>
                <div style="min-width: 0; flex: 1;">
                  <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; flex-wrap: wrap; margin-bottom: 4px;">
                    <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                      <span class="badge ${catMeta.badgeClass}">${escapeHtml(catMeta.label)}</span>
                      ${notice.isPinned ? `<span class="badge badge-navy" style="border: 1px solid var(--gold); color: var(--gold-soft);">PINNED</span>` : ""}
                    </div>
                    <span class="isceb-chevron-btn" style="width: 30px; height: 30px;" aria-hidden="true">${ISCEB_THIN_ICONS.chevronRight}</span>
                  </div>
                  <h3 style="margin: 0 0 4px; color: #0B2545; font-size: 15.5px; font-weight: 800; line-height: 1.35;">${escapeHtml(notice.title)}</h3>
                  ${notice.message ? `<p style="margin: 0; font-size: 13.2px; line-height: 1.6; color: #4A5F78; white-space: pre-line;">${escapeHtml(notice.message)}</p>` : ""}
                  ${attHtml}
                  <div style="margin-top: 10px; padding-top: 8px; border-top: 1px solid #E5EEF9; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
                    <span style="font-size: 11.5px; color: #64748B;">Posted by <strong>${escapeHtml(notice.createdByName || "ISCEB Administration")}</strong> &bull; ${escapeHtml(formatNoticeTimestamp(notice.updatedAtMs))}</span>
                    ${adminControls}
                  </div>
                </div>
              </div>
            </div>
          `;
        })
        .join("")
    : `<div class="isceb-clean-card" style="text-align: center; padding: 28px;">
        <h3 style="margin: 0 0 6px; color: #0B2545;">No Notices Found</h3>
        <p style="margin: 0; color: #526780; font-size: 13.5px;">Official announcements, exam updates, and downloadable circular files will appear here automatically.</p>
      </div>`;

  return `
    ${renderPageHeroBannerHtml({
      title: "Notice Board",
      subtitle: "Latest Updates & Important Notices",
      iconSvg: ISCEB_THIN_ICONS.megaphone,
      actionsHtml: `<button type="button" class="btn btn-gold btn-sm" id="openNoticeComposerBtn" data-action="open-notice-composer" style="border-radius: 999px; font-weight: 800;">+ Write / Upload Notice</button>`
    })}
    <div class="isceb-pill-row" role="tablist" aria-label="Notice category filter">
      ${filterButtons}
    </div>
    ${cardsHtml}
  `;
}

function openNoticeComposerModal(editNoticeId = "") {
  if (!isAdminUser()) {
    openModal(
      "Admin Access Required",
      `<div style="display: grid; gap: 12px; font-size: 13.5px;">
        <p style="margin: 0; color: var(--muted);">Only verified ISCEB Administrators can write, upload, or delete official notices. Sign in with your Admin credentials on Admin Governance to post notices.</p>
        <button type="button" class="btn btn-primary" data-modal-action="go-admin-from-notice">Open Admin Login</button>
      </div>`
    );
    return;
  }

  const existing = editNoticeId ? (state.notices || []).find((n) => n.id === editNoticeId) : null;
  noticeComposerPickedFile = null;
  noticeComposerRemoveAttachment = false;

  const existingAtt = existing?.attachment || null;
  const existingHttpUrl =
    existingAtt && /^https?:\/\//i.test(String(existingAtt.url || "").trim()) ? existingAtt.url.trim() : "";

  openModal(
    existing ? "Edit Institutional Notice" : "Write / Upload Notice",
    `<form id="noticeComposerForm" data-notice-id="${escapeHtml(existing?.id || "")}" style="display: grid; gap: 10px;">
      <label style="display: grid; gap: 4px; font-size: 12.5px; font-weight: 700; color: var(--navy);">
        Notice Headline / Title *
        <input type="text" id="noticeTitleInput" class="input" placeholder="e.g., Final Exam Schedule & Circular" value="${escapeHtml(existing?.title || "")}" required />
      </label>

      <label style="display: grid; gap: 4px; font-size: 12.5px; font-weight: 700; color: var(--navy);">
        Category
        <select id="noticeCategoryInput" class="input">
          <option value="GENERAL" ${(!existing || existing.category === "GENERAL") ? "selected" : ""}>General Notice</option>
          <option value="SCHEDULE" ${existing?.category === "SCHEDULE" ? "selected" : ""}>Class Schedule</option>
          <option value="EXAM" ${existing?.category === "EXAM" ? "selected" : ""}>Exam &amp; Assessment</option>
          <option value="URGENT" ${existing?.category === "URGENT" ? "selected" : ""}>Urgent Circular</option>
        </select>
      </label>

      <label style="display: grid; gap: 4px; font-size: 12.5px; font-weight: 700; color: var(--navy);">
        Write Full Notice Message
        <textarea id="noticeMessageInput" class="textarea" rows="4" placeholder="Write notice details, instructions, dates, or circular summary...">${escapeHtml(existing?.message || "")}</textarea>
      </label>

      <label style="display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; color: var(--navy); cursor: pointer;">
        <input type="checkbox" id="noticePinnedInput" ${existing?.isPinned ? "checked" : ""} />
        Pin this notice to the top of the Notice Board
      </label>

      <div style="border-top: 1px solid var(--border); padding-top: 10px; display: grid; gap: 8px;">
        <div style="font-size: 12.5px; font-weight: 700; color: var(--navy);">Upload Notice File (PDF, Image, Word — up to 18 MB Cloud Sync)</div>
        <input type="file" id="noticeFileInput" class="input" accept=".pdf,image/*,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv" />
        <div id="noticePickedFilePreview" style="font-size: 12px; color: var(--muted);">
          ${
            existingAtt
              ? `Attached: <strong>${escapeHtml(existingAtt.title || existingAtt.fileName)}</strong> (${escapeHtml(existingAtt.fileSizeFormatted || "File")}) <button type="button" class="btn btn-outline btn-sm" style="margin-left: 6px; color: var(--err);" data-modal-action="remove-notice-attachment">Remove</button>`
              : "No file selected yet."
          }
        </div>
        <input type="text" id="noticeAttTitleInput" class="input" placeholder="Attachment Display Label (optional)" value="${escapeHtml(existingAtt?.title || "")}" />
        <input type="url" id="noticeRemoteUrlInput" class="input" placeholder="Or paste HTTPS file / circular link (optional)" value="${escapeHtml(existingHttpUrl)}" />
      </div>

      <button type="submit" class="btn btn-primary" id="noticeSubmitBtn">
        ${existing ? "Save Notice Changes" : "Publish Notice"}
      </button>
    </form>`
  );
}

function getDiscussionRoleBadgeHtml(role) {
  const upper = String(role || "STUDENT").toUpperCase();
  if (upper === "ADMIN") {
    return `<span class="badge badge-gold">ADMIN</span>`;
  }
  if (upper === "TEACHER") {
    return `<span class="badge" style="background: #DBEAFE; color: #1D4ED8;">TEACHER</span>`;
  }
  return `<span class="badge" style="background: #E2E8F0; color: var(--navy);">STUDENT</span>`;
}

function renderDiscussionBox() {
  const user = getActiveUser();
  const isGuest = isGuestUser() && !cloudUser && !isAdminUser();
  const effectiveUid = cloudUser?.uid || user.id;
  const allThreads = normalizeDiscussions(state.discussions);
  const q = String(discussionSearchQuery || "").trim().toLowerCase();

  const filtered = allThreads.filter((thread) => {
    const matchesStatus =
      discussionStatusFilter === "ALL" ||
      (discussionStatusFilter === "OPEN" && !thread.isResolved) ||
      (discussionStatusFilter === "ANSWERED" && (thread.isResolved || (thread.replies || []).length > 0));
    const matchesQuery =
      !q ||
      thread.title.toLowerCase().includes(q) ||
      thread.question.toLowerCase().includes(q) ||
      thread.moduleTag.toLowerCase().includes(q) ||
      thread.authorName.toLowerCase().includes(q) ||
      (thread.replies || []).some(
        (r) => r.body.toLowerCase().includes(q) || r.authorName.toLowerCase().includes(q)
      );
    return matchesStatus && matchesQuery;
  });

  const filtersHtml = [
    { key: "ALL", label: "All Topics" },
    { key: "OPEN", label: "Needs Answer" },
    { key: "ANSWERED", label: "Answered" }
  ]
    .map(
      (f) => `<button type="button" class="isceb-pill-tab ${discussionStatusFilter === f.key ? "active" : ""}" data-action="filter-discussion-status" data-status="${f.key}">${escapeHtml(f.label)}</button>`
    )
    .join("");

  const totalReplies = allThreads.reduce((acc, t) => acc + (t.replies?.length || 0), 0);

  const activityAllowed = canActiveUserRecordActivity();
  const isPendingStu = isPendingStudentApproval();

  const cardsHtml = filtered.length
    ? filtered
        .map((thread) => {
          const isSeed = thread.id.startsWith("thread-isceb-welcome");
          const canModerate = activityAllowed && !isSeed && (isAdminUser() || user.role === "TEACHER" || thread.authorUid === effectiveUid || thread.authorUid === user.id);
          const repliesHtml = (thread.replies || []).length
            ? thread.replies
                .map((reply) => {
                  const canDeleteReply =
                    activityAllowed &&
                    !reply.id.startsWith("reply-isceb-welcome") &&
                    (isAdminUser() || user.role === "TEACHER" || reply.authorUid === effectiveUid || reply.authorUid === user.id);
                  return `
                    <div style="background: #FFFFFF; border: 1px solid #D8E4F3; border-radius: 12px; padding: 10px 12px; display: grid; gap: 4px;">
                      <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                          <strong style="font-size: 12.5px; color: #0B2545;">${escapeHtml(reply.authorName)}</strong>
                          ${getDiscussionRoleBadgeHtml(reply.authorRole)}
                        </div>
                        <div style="display: flex; align-items: center; gap: 6px;">
                          <span style="font-size: 11px; color: #64748B;">${escapeHtml(new Date(reply.timestampMs).toLocaleString())}</span>
                          ${
                            canDeleteReply
                              ? `<button type="button" class="btn btn-outline btn-sm" style="border-radius: 999px; color: var(--err); padding: 2px 10px;" data-action="delete-discussion-reply" data-thread-id="${escapeHtml(thread.id)}" data-reply-id="${escapeHtml(reply.id)}">Delete</button>`
                              : ""
                          }
                        </div>
                      </div>
                      <div style="font-size: 13.5px; color: #1E293B; white-space: pre-wrap; line-height: 1.55;">${escapeHtml(reply.body)}</div>
                    </div>
                  `;
                })
                .join("")
            : `<div style="font-size: 12.5px; color: #64748B; font-style: italic;">No answers yet — any approved student or instructor can answer below!</div>`;

          const replyBoxHtml = isGuest
            ? `<div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 12px; background: #FEF3C7; border: 1px solid #FDE68A; border-radius: 12px; flex-wrap: wrap;">
                <span style="font-size: 12.5px; color: #0B2545; font-weight: 600;">Register or sign in as a student to post an answer.</span>
                <button type="button" class="isceb-pill-cta gold-text" data-action="go-profile-for-discussion">Register / Sign In ${ISCEB_THIN_ICONS.chevronRight}</button>
              </div>`
            : isPendingStu
            ? `<div style="padding: 10px 12px; background: #FFFBEB; border: 1px solid #F59E0B; border-radius: 12px; font-size: 12px; color: #92400E; font-weight: 700;">
                Pending ISCEB Admin Approval — Asking &amp; answering unlock once Admin approves your registration.
              </div>`
            : `<form class="discussion-reply-form" data-thread-id="${escapeHtml(thread.id)}" style="display: flex; gap: 8px; align-items: flex-end; flex-wrap: wrap;">
                <textarea class="textarea discussion-reply-input" rows="2" placeholder="Write your answer or peer explanation..." style="flex: 1 1 260px; min-height: 46px; border-radius: 12px; border-color: #C9D8EC; background: #FFFFFF;" required></textarea>
                <button type="submit" class="isceb-pill-cta gold-text" style="min-height: 46px; padding: 0 18px;">${ISCEB_THIN_ICONS.send} Post Answer</button>
              </form>`;

          return `
            <div class="isceb-qa-card" style="display: grid; gap: 10px;">
              <div style="display: flex; align-items: flex-start; gap: 12px;">
                <div class="isceb-navy-disc" style="width: 44px; height: 44px;">${ISCEB_THIN_ICONS.user}</div>
                <div style="min-width: 0; flex: 1;">
                  <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; flex-wrap: wrap;">
                    <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                      <span class="badge" style="background: #E8F1FC; color: #0E3160; border: 1px solid #C9D8EC;">${escapeHtml(thread.moduleTag)}</span>
                      ${getDiscussionRoleBadgeHtml(thread.authorRole)}
                      <span class="isceb-status-soft ${thread.isResolved ? "done" : "pending"}" style="padding: 3px 9px; font-size: 10.5px;">
                        ${thread.isResolved ? "Answered" : "Open Question"}
                      </span>
                    </div>
                    ${
                      canModerate
                        ? `<div style="display: flex; gap: 6px; flex-wrap: wrap;">
                            <button type="button" class="btn btn-outline btn-sm" style="border-radius: 999px;" data-action="toggle-resolve-discussion" data-thread-id="${escapeHtml(thread.id)}">
                              ${thread.isResolved ? "Re-open" : "Mark Answered"}
                            </button>
                            <button type="button" class="btn btn-outline btn-sm" style="border-radius: 999px; color: var(--err);" data-action="delete-discussion-thread" data-thread-id="${escapeHtml(thread.id)}">Delete</button>
                          </div>`
                        : ""
                    }
                  </div>
                  <h3 style="margin: 6px 0 4px; color: #0B2545; font-size: 15.5px; font-weight: 800;">Q: ${escapeHtml(thread.title)}</h3>
                  <p style="margin: 0 0 5px; font-size: 13.5px; color: #334155; white-space: pre-wrap; line-height: 1.55;">${escapeHtml(thread.question)}</p>
                  <div style="font-size: 11.5px; color: #64748B;">Asked by <strong>${escapeHtml(thread.authorName)}</strong> &bull; ${escapeHtml(new Date(thread.timestampMs).toLocaleString())}</div>
                </div>
              </div>

              <div style="border-top: 1px solid #DCE7F5; padding-top: 10px; display: grid; gap: 8px;">
                <div style="font-size: 12px; font-weight: 800; color: #0B2545;">
                  Answers &amp; Peer Discussion (${(thread.replies || []).length})
                </div>
                ${repliesHtml}
                ${replyBoxHtml}
              </div>
            </div>
          `;
        })
        .join("")
    : `<div class="isceb-clean-card" style="text-align: center; padding: 28px;">
        <h3 style="margin: 0 0 6px; color: #0B2545;">No Discussions Found</h3>
        <p style="margin: 0; color: #526780; font-size: 13.5px;">Ask a question so fellow approved students and instructors can discuss it with you.</p>
      </div>`;

  return `
    ${renderPendingApprovalBanner("the Discussion Box")}
    ${renderPageHeroBannerHtml({
      title: "Questions & Answers",
      subtitle: `Ask, Answer and Learn Together • ${allThreads.length} Topics • ${totalReplies} Replies`,
      iconSvg: ISCEB_THIN_ICONS.chat,
      actionsHtml: isGuest
        ? `<button type="button" class="btn btn-gold btn-sm" data-action="go-profile-for-discussion" style="border-radius: 999px; font-weight: 800;">Register to Ask / Answer</button>`
        : isPendingStu
        ? `<span class="badge badge-warn">Posting Locked Until Admin Approval</span>`
        : `<button type="button" class="btn btn-gold btn-sm" id="openAskDiscussionBtn" data-action="open-ask-discussion" style="border-radius: 999px; font-weight: 800;">+ Ask a Question</button>`
    })}

    <div class="isceb-pill-row" role="tablist" aria-label="Discussion filter">
      ${filtersHtml}
    </div>

    <div style="position: relative; margin-bottom: 14px;">
      <span style="position: absolute; left: 13px; top: 50%; transform: translateY(-50%); color: #64748B; display: inline-flex; pointer-events: none;">${ISCEB_THIN_ICONS.search}</span>
      <input type="search" id="discussionSearchInput" class="input" style="padding-left: 38px; border-radius: 999px; border-color: #C9D8EC; background: #FFFFFF;" placeholder="Search questions, replies, or module tags..." value="${escapeHtml(discussionSearchQuery)}" />
    </div>

    ${cardsHtml}
  `;
}

function openAskDiscussionModal() {
  const user = getActiveUser();
  if (isGuestUser(user) && !isAdminUser()) {
    openModal(
      "Student Sign-In Required",
      `<div style="display: grid; gap: 12px; font-size: 13.5px;">
        <p style="margin: 0; color: var(--muted);">Register as a student on the Profile tab (or sign in with Google) and get Admin Panel approval to ask questions and reply.</p>
        <button type="button" class="btn btn-primary" data-modal-action="go-profile-from-discussion">Open Student Profile &amp; Registration</button>
      </div>`
    );
    return;
  }
  if (!canActiveUserRecordActivity(user)) {
    showToast(getActivityBlockedMessage("posting in Discussion Box"), true);
    return;
  }

  const tagOptions = [
    "General SCM",
    ...(state.modules || []).slice(0, 12).map((m) => `Module ${m.number}`),
    "Exam & Quiz",
    "Assignment"
  ]
    .map((tag) => `<option value="${escapeHtml(tag)}">${escapeHtml(tag)}</option>`)
    .join("");

  openModal(
    "Ask a Question in Discussion Box",
    `<form id="discussionQuestionForm" style="display: grid; gap: 10px;">
      <label style="display: grid; gap: 4px; font-size: 12.5px; font-weight: 700; color: var(--navy);">
        Module / Topic
        <select id="discussionModuleTagInput" class="input">${tagOptions}</select>
      </label>

      <label style="display: grid; gap: 4px; font-size: 12.5px; font-weight: 700; color: var(--navy);">
        Question Headline *
        <input type="text" id="discussionTitleInput" class="input" placeholder="e.g., How to calculate safety stock with variable lead time?" required />
      </label>

      <label style="display: grid; gap: 4px; font-size: 12.5px; font-weight: 700; color: var(--navy);">
        Question Details *
        <textarea id="discussionBodyInput" class="textarea" rows="4" placeholder="Explain what topic or slide you want classmates or mentors to help with..." required></textarea>
      </label>

      <div style="font-size: 12px; color: var(--muted);">
        Posting as <strong>${escapeHtml(user.fullName || cloudUser?.displayName || "ISCEB Student")}</strong> (${escapeHtml(user.role || "STUDENT")})
      </div>

      <button type="submit" class="btn btn-primary" id="discussionQuestionSubmitBtn">Post Question</button>
    </form>`
  );
}

function renderAboutIsceb() {
  const about = normalizeAboutIsceb(state.aboutIsceb);
  const overviewParagraphs = String(about.overview || "")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const websiteDisplay = about.officialWebsite || "isceb.com";
  const websiteHref = /^https?:\/\//i.test(websiteDisplay)
    ? websiteDisplay
    : `https://${websiteDisplay}`;

  return `
    <div class="card card-navy" style="margin-bottom: 16px;">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap;">
        <div style="display: flex; align-items: center; gap: 14px; min-width: 0; flex: 1 1 240px;">
          <img src="./isceb-logo.webp" alt="ISCEB Logo" style="width: 58px; height: 58px; border-radius: 14px; background: #fff; padding: 4px; object-fit: contain; flex-shrink: 0; border: 2px solid var(--gold);" />
          <div style="min-width: 0;">
            <span class="badge badge-gold">${escapeHtml(about.tagline || "Connect. Learn. Achieve.")}</span>
            <h2 style="margin: 6px 0 4px; color: #fff; font-size: 20px; line-height: 1.25;">${escapeHtml(about.organizationName)}</h2>
            <p style="margin: 0; font-size: 12.5px; color: #CBD5E1;">${escapeHtml(about.establishedLabel)}</p>
          </div>
        </div>
        ${
          isAdminUser()
            ? `<button type="button" class="btn btn-gold btn-sm" data-action="edit-about-isceb">Edit About ISCEB</button>`
            : ""
        }
      </div>
    </div>

    <div class="card about-card-sapphire" style="margin-bottom: 16px;">
      <div class="about-section-header">
        <span class="about-section-icon" aria-hidden="true">01</span>
        <div>
          <span class="badge badge-sapphire">WHO WE ARE</span>
          <h3 style="margin: 4px 0 0; color: #123363; font-size: 18px;">Who We Are</h3>
        </div>
      </div>
      <div style="display: grid; gap: 10px;">
        ${overviewParagraphs
          .map(
            (para) =>
              `<p style="margin: 0; font-size: 14px; line-height: 1.65; color: #243752;">${escapeHtml(para)}</p>`
          )
          .join("")}
      </div>
    </div>

    <div class="two-col-grid" style="margin-bottom: 16px;">
      <div class="card about-card-emerald" style="margin-bottom: 0;">
        <div class="about-section-header">
          <span class="about-section-icon emerald" aria-hidden="true">02</span>
          <div>
            <span class="badge badge-emerald">OUR MISSION</span>
            <h3 style="margin: 4px 0 0; color: #0B554E; font-size: 17px;">Our Mission</h3>
          </div>
        </div>
        <p style="margin: 0; font-size: 13.8px; line-height: 1.65; color: #20423E; white-space: pre-line;">${escapeHtml(about.mission)}</p>
      </div>
      <div class="card about-card-gold" style="margin-bottom: 0;">
        <div class="about-section-header">
          <span class="about-section-icon gold" aria-hidden="true">03</span>
          <div>
            <span class="badge badge-imperial-gold">OUR VISION</span>
            <h3 style="margin: 4px 0 0; color: #6E4F07; font-size: 17px;">Our Vision</h3>
          </div>
        </div>
        <p style="margin: 0; font-size: 13.8px; line-height: 1.65; color: #473712; white-space: pre-line;">${escapeHtml(about.vision)}</p>
      </div>
    </div>

    <div class="card about-card-indigo" style="margin-bottom: 16px;">
      <div class="about-section-header">
        <span class="about-section-icon indigo" aria-hidden="true">04</span>
        <div>
          <span class="badge badge-indigo">OUR CORE VALUES</span>
          <h3 style="margin: 4px 0 0; color: #2A387A; font-size: 18px;">Our Core Values</h3>
        </div>
      </div>
      <div class="about-option-grid">
        ${about.coreValues
          .map(
            (val, idx) => {
              const tileAccents = ["gold-accent", "sapphire-accent", "emerald-accent", "terracotta-accent"];
              const accentClass = tileAccents[idx % tileAccents.length];
              return `
              <div class="about-option-tile ${accentClass}">
                <div class="about-option-title">
                  <span class="about-option-num">${idx + 1}</span>
                  <span>${escapeHtml(val.title)}</span>
                </div>
                ${
                  val.description
                    ? `<p class="about-option-desc">${escapeHtml(val.description)}</p>`
                    : ""
                }
              </div>
            `;
            }
          )
          .join("")}
      </div>
    </div>

    <div class="card about-card-ocean" style="margin-bottom: 16px;">
      <div class="about-section-header">
        <span class="about-section-icon ocean" aria-hidden="true">05</span>
        <div>
          <span class="badge badge-ocean">FOCUS AREAS</span>
          <h3 style="margin: 4px 0 0; color: #054B75; font-size: 18px;">Focus Areas</h3>
        </div>
      </div>
      ${
        about.focusAreasIntro
          ? `<p style="margin: 0 0 12px; font-size: 13.8px; line-height: 1.6; color: #204258;">${escapeHtml(about.focusAreasIntro)}</p>`
          : ""
      }
      <div class="about-option-grid">
        ${about.focusAreas
          .map(
            (area, idx) => {
              const focusAccents = ["ocean-accent", "gold-accent", "emerald-accent", "indigo-accent"];
              const accentClass = focusAccents[idx % focusAccents.length];
              return `
              <div class="about-option-tile ${accentClass}">
                <div class="about-option-title">
                  <span class="about-option-num">${String(idx + 1).padStart(2, "0")}</span>
                  <span>${escapeHtml(area.title)}</span>
                </div>
                ${
                  area.description
                    ? `<p class="about-option-desc">${escapeHtml(area.description)}</p>`
                    : ""
                }
              </div>
            `;
            }
          )
          .join("")}
      </div>
      <div style="display: flex; gap: 10px; flex-wrap: wrap; margin-top: 14px;">
        <button type="button" class="btn btn-primary btn-sm" data-nav="courses" style="background: linear-gradient(135deg, #0369A1 0%, #0C4A6E 100%); border-color: #0369A1;">Explore 12 Modules &amp; 48 Lectures</button>
      </div>
    </div>

    <div class="card about-card-terracotta" style="margin-bottom: 16px;">
      <div class="about-section-header">
        <span class="about-section-icon terracotta" aria-hidden="true">06</span>
        <div>
          <span class="badge badge-terracotta">OUR TEAM</span>
          <h3 style="margin: 4px 0 0; color: #7C302A; font-size: 18px;">Our Team</h3>
        </div>
      </div>
      <p style="margin: 0 0 14px; font-size: 14px; line-height: 1.65; color: #4A2E2B; white-space: pre-line;">${escapeHtml(about.teamSummary)}</p>
      <div style="display: flex; gap: 10px; flex-wrap: wrap;">
        <button type="button" class="btn btn-outline btn-sm about-team-btn" data-nav="directory">View ISCEB Leadership &amp; Members (${state.members.length})</button>
      </div>
    </div>

    <div class="card about-touch-card" style="margin-bottom: 16px;">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap;">
        <div>
          <span class="badge badge-gold">GET IN TOUCH</span>
          <h3 style="margin: 8px 0 2px; color: #FFFFFF; font-size: 19px;">Get In Touch</h3>
          <p style="margin: 0; font-size: 12.5px; color: #CBD5E1;">Connect directly with ISCEB admissions, administration &amp; student support.</p>
        </div>
        <span class="badge badge-navy" style="background: rgba(255,255,255,0.12); color: #F8FAFC; border: 1px solid rgba(255,255,255,0.2);">${escapeHtml(about.headquarters || "Dhaka, Bangladesh")}</span>
      </div>

      <div class="about-touch-grid">
        <div class="about-touch-group">
          <div class="about-touch-label">Email Us</div>
          ${about.contactEmails
            .map(
              (email) => `
                <a class="about-touch-link" href="mailto:${escapeHtml(email)}">
                  <span>${escapeHtml(email)}</span>
                  <span style="font-size: 11px; color: var(--gold);">EMAIL ↗</span>
                </a>
              `
            )
            .join("")}
        </div>

        <div class="about-touch-group">
          <div class="about-touch-label">Call Us Via</div>
          ${about.contactPhones
            .map((phone) => {
              const dialHref = phone.replace(/[^\d+]/g, "");
              return `
                <a class="about-touch-link" href="tel:${escapeHtml(dialHref)}">
                  <span>${escapeHtml(phone)}</span>
                  <span style="font-size: 11px; color: var(--gold);">CALL ↗</span>
                </a>
              `;
            })
            .join("")}
        </div>

        <div class="about-touch-group">
          <div class="about-touch-label">Official Portals</div>
          <a class="about-touch-link" href="${escapeHtml(websiteHref)}" target="_blank" rel="noopener noreferrer">
            <span>${escapeHtml(websiteDisplay)}</span>
            <span style="font-size: 11px; color: var(--gold);">WEB ↗</span>
          </a>
          <div class="about-touch-link" style="cursor: default;">
            <span>${escapeHtml(about.registryWebsite || "www.scmglobal.org")}</span>
            <span style="font-size: 11px; color: #CBD5E1;">PORTAL</span>
          </div>
        </div>
      </div>
    </div>
  `;
}

function openEditAboutIscebModal() {
  if (!isAdminUser()) {
    showToast("Admin sign-in required to edit About ISCEB.", true);
    return;
  }
  const about = normalizeAboutIsceb(state.aboutIsceb);
  openModal(
    "Edit About ISCEB",
    `<form id="aboutIscebEditForm" style="display: grid; gap: 10px;">
      <label style="font-size: 12px; font-weight: 700;">Organization Full Name
        <input type="text" id="aboutOrgName" class="input" value="${escapeHtml(about.organizationName)}" required />
      </label>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
        <label style="font-size: 12px; font-weight: 700;">Tagline / Motto
          <input type="text" id="aboutTagline" class="input" value="${escapeHtml(about.tagline)}" required />
        </label>
        <label style="font-size: 12px; font-weight: 700;">Subtitle / Header Label
          <input type="text" id="aboutEstLabel" class="input" value="${escapeHtml(about.establishedLabel)}" />
        </label>
      </div>
      <label style="font-size: 12px; font-weight: 700;">Who We Are (Separate paragraphs with a blank line)
        <textarea id="aboutOverview" class="textarea" rows="4" required>${escapeHtml(about.overview)}</textarea>
      </label>
      <label style="font-size: 12px; font-weight: 700;">Our Mission
        <textarea id="aboutMission" class="textarea" rows="3" required>${escapeHtml(about.mission)}</textarea>
      </label>
      <label style="font-size: 12px; font-weight: 700;">Our Vision
        <textarea id="aboutVision" class="textarea" rows="3" required>${escapeHtml(about.vision)}</textarea>
      </label>
      <label style="font-size: 12px; font-weight: 700;">Our Core Values (one per line: Title: Description)
        <textarea id="aboutCoreValues" class="textarea" rows="5">${escapeHtml(formatAboutItemsForTextarea(about.coreValues, ": "))}</textarea>
      </label>
      <label style="font-size: 12px; font-weight: 700;">Focus Areas Intro
        <input type="text" id="aboutFocusIntro" class="input" value="${escapeHtml(about.focusAreasIntro || "")}" />
      </label>
      <label style="font-size: 12px; font-weight: 700;">Focus Areas (one per line: Title – Description)
        <textarea id="aboutFocusAreas" class="textarea" rows="6">${escapeHtml(formatAboutItemsForTextarea(about.focusAreas, " – "))}</textarea>
      </label>
      <label style="font-size: 12px; font-weight: 700;">Our Team
        <textarea id="aboutTeamSummary" class="textarea" rows="3">${escapeHtml(about.teamSummary || "")}</textarea>
      </label>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
        <label style="font-size: 12px; font-weight: 700;">Headquarters / Location
          <input type="text" id="aboutHQ" class="input" value="${escapeHtml(about.headquarters)}" />
        </label>
        <label style="font-size: 12px; font-weight: 700;">Official Website
          <input type="text" id="aboutWeb" class="input" value="${escapeHtml(about.officialWebsite)}" />
        </label>
      </div>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
        <label style="font-size: 12px; font-weight: 700;">Contact Emails (one per line)
          <textarea id="aboutEmail" class="textarea" rows="3">${escapeHtml((about.contactEmails || []).join("\n"))}</textarea>
        </label>
        <label style="font-size: 12px; font-weight: 700;">Contact Phones (one per line)
          <textarea id="aboutPhone" class="textarea" rows="3">${escapeHtml((about.contactPhones || []).join("\n"))}</textarea>
        </label>
      </div>
      <button type="submit" class="btn btn-gold" style="margin-top: 6px; width: 100%;">Save &amp; Publish About ISCEB to Cloud</button>
    </form>`
  );
}

function resetDesktopAdminOtpState(targetAdminId = "") {
  if (adminOtpCooldownTimer) {
    clearInterval(adminOtpCooldownTimer);
    adminOtpCooldownTimer = null;
  }
  try {
    adminOtpRecaptchaVerifier?.clear?.();
  } catch (_) {}
  adminOtpRecaptchaVerifier = null;
  adminOtpState = {
    targetAdminId,
    officialDisplay: targetAdminId ? officialAdminPhoneDisplay(targetAdminId) : "",
    officialE164: targetAdminId ? officialAdminPhoneE164(targetAdminId) : "",
    enteredPhone: "",
    confirmationResult: null,
    verifiedPhoneE164: "",
    isSending: false,
    isVerifying: false,
    cooldownSeconds: 0,
    statusMessage: "",
    errorMessage: "",
    allowSetupFallback: false,
    showBackupReset: false
  };
}

function getOrInitDesktopOtpAuth(fb) {
  if (!fb?.appMod || !fb?.authMod) return null;
  const otpAppName = "isceb-admin-otp-verifier";
  const existing = fb.appMod.getApps().find((a) => a.name === otpAppName);
  const otpApp = existing || fb.appMod.initializeApp(FIREBASE_WEB_OPTIONS, otpAppName);
  return fb.authMod.getAuth(otpApp);
}

async function sendDesktopAdminPhoneOtp(adminId) {
  const expectedDisplay = officialAdminPhoneDisplay(adminId);
  const expectedMasked = officialAdminPhoneMaskedHint(adminId) || expectedDisplay;
  const expectedE164 = officialAdminPhoneE164(adminId);
  const inputEl = document.getElementById("deskAdminPhoneInput");
  const enteredRaw = String(inputEl ? inputEl.value : adminOtpState.enteredPhone || "").trim();

  if (!expectedE164) {
    adminOtpState = {
      ...adminOtpState,
      targetAdminId: adminId,
      enteredPhone: enteredRaw,
      errorMessage: "No fixed official phone number is configured for this administrator."
    };
    render();
    return;
  }

  if (!enteredRaw) {
    adminOtpState = {
      ...adminOtpState,
      targetAdminId: adminId,
      officialDisplay: expectedDisplay,
      officialE164: expectedE164,
      enteredPhone: "",
      errorMessage: `Enter your assigned official mobile number (${expectedMasked}) first.`
    };
    showToast(adminOtpState.errorMessage, true);
    render();
    return;
  }

  if (normalizePhoneToE164(enteredRaw) !== expectedE164) {
    adminOtpState = {
      ...adminOtpState,
      targetAdminId: adminId,
      officialDisplay: expectedDisplay,
      officialE164: expectedE164,
      enteredPhone: enteredRaw,
      errorMessage: `Entered number does not match ${expectedMasked} for this administrator. OTP can only be sent to their assigned official number.`
    };
    showToast(adminOtpState.errorMessage, true);
    render();
    return;
  }

  adminOtpState = {
    ...adminOtpState,
    targetAdminId: adminId,
    officialDisplay: expectedDisplay,
    officialE164: expectedE164,
    enteredPhone: enteredRaw,
    isSending: true,
    errorMessage: "",
    statusMessage: `Sending SMS verification code to ${expectedMasked}...`
  };
  render();

  try {
    const fb = await initFirebaseSdk();
    const otpAuth = getOrInitDesktopOtpAuth(fb);
    if (!otpAuth || typeof fb?.authMod?.signInWithPhoneNumber !== "function" || typeof fb?.authMod?.RecaptchaVerifier !== "function") {
      throw new Error("Firebase Phone Auth SDK is unavailable offline.");
    }

    const host = document.getElementById("adminOtpRecaptchaContainer");
    if (!host) {
      throw new Error("OTP verification container is not mounted. Try clicking Send SMS OTP again.");
    }
    try {
      adminOtpRecaptchaVerifier?.clear?.();
    } catch (_) {}
    host.innerHTML = "";
    adminOtpRecaptchaVerifier = new fb.authMod.RecaptchaVerifier(otpAuth, host, {
      size: "invisible"
    });

    const confirmation = await fb.authMod.signInWithPhoneNumber(otpAuth, expectedE164, adminOtpRecaptchaVerifier);
    if (adminOtpCooldownTimer) clearInterval(adminOtpCooldownTimer);
    adminOtpState = {
      ...adminOtpState,
      targetAdminId: adminId,
      officialDisplay: expectedDisplay,
      officialE164: expectedE164,
      enteredPhone: enteredRaw,
      confirmationResult: confirmation,
      isSending: false,
      cooldownSeconds: 60,
      errorMessage: "",
      statusMessage: `SMS OTP sent to ${expectedMasked}. Enter the 6-digit code below.`
    };
    adminOtpCooldownTimer = setInterval(() => {
      if (adminOtpState.cooldownSeconds > 0) {
        adminOtpState = { ...adminOtpState, cooldownSeconds: adminOtpState.cooldownSeconds - 1 };
        const resendBtn = document.getElementById("deskSendAdminOtpBtn");
        if (resendBtn) {
          resendBtn.disabled = adminOtpState.isSending || adminOtpState.cooldownSeconds > 0;
          resendBtn.textContent =
            adminOtpState.cooldownSeconds > 0
              ? `Resend OTP (${expectedMasked}) (${adminOtpState.cooldownSeconds}s)`
              : `Resend SMS OTP (${expectedMasked})`;
        }
      } else {
        clearInterval(adminOtpCooldownTimer);
        adminOtpCooldownTimer = null;
      }
    }, 1000);
    showToast(`OTP SMS sent to ${expectedMasked}.`);
  } catch (err) {
    try {
      adminOtpRecaptchaVerifier?.clear?.();
    } catch (_) {}
    adminOtpRecaptchaVerifier = null;
    const code = String(err?.code || "");
    const rawMsg = String(err?.message || err || "");
    let friendly = rawMsg;
    if (code === "auth/operation-not-allowed" || rawMsg.includes("OPERATION_NOT_ALLOWED")) {
      friendly = "Enable Phone Sign-In under Firebase Console -> Authentication -> Sign-in method.";
    } else if (code === "auth/billing-not-enabled" || rawMsg.includes("BILLING_NOT_ENABLED")) {
      friendly = "Firebase Phone Auth requires Blaze billing & Bangladesh (+880) SMS enabled in Firebase Console.";
    } else if (code === "auth/unauthorized-domain") {
      friendly = "Add this domain to Firebase Console -> Authentication -> Settings -> Authorized domains.";
    } else if (code === "auth/too-many-requests") {
      friendly = "Too many SMS OTP requests right now. Please wait a few minutes before retrying.";
    } else if (code === "auth/captcha-check-failed") {
      friendly = "Security reCAPTCHA check failed. Refresh the page and try again.";
    }
    adminOtpState = {
      ...adminOtpState,
      isSending: false,
      statusMessage: "",
      errorMessage: friendly
    };
    showToast(friendly, true);
  }
  render();
}

async function verifyDesktopAdminPhoneOtp(adminId) {
  const expectedDisplay = officialAdminPhoneDisplay(adminId);
  const expectedMasked = officialAdminPhoneMaskedHint(adminId) || expectedDisplay;
  const expectedE164 = officialAdminPhoneE164(adminId);
  const code = String(document.getElementById("deskAdminOtpCode")?.value || "").replace(/\D/g, "").trim();

  if (adminOtpState.targetAdminId !== adminId || !adminOtpState.confirmationResult) {
    adminOtpState = { ...adminOtpState, errorMessage: `Enter your mobile number and click 'Send Verification SMS (OTP)' for ${expectedMasked} first.` };
    render();
    return;
  }
  if (code.length < 6) {
    adminOtpState = { ...adminOtpState, errorMessage: `Enter the complete 6-digit OTP sent to ${expectedMasked}.` };
    render();
    return;
  }

  adminOtpState = { ...adminOtpState, isVerifying: true, errorMessage: "", statusMessage: "Verifying OTP code..." };
  render();

  try {
    const cred = await adminOtpState.confirmationResult.confirm(code);
    const verifiedNorm = normalizePhoneToE164(cred?.user?.phoneNumber || "");
    const fb = await initFirebaseSdk();
    const otpAuth = getOrInitDesktopOtpAuth(fb);
    if (otpAuth) {
      await otpAuth.signOut().catch(() => {});
    }
    if (verifiedNorm !== expectedE164) {
      throw new Error(`Verified phone number did not match ${expectedMasked}.`);
    }
    if (adminOtpCooldownTimer) {
      clearInterval(adminOtpCooldownTimer);
      adminOtpCooldownTimer = null;
    }
    adminOtpState = {
      ...adminOtpState,
      targetAdminId: adminId,
      officialDisplay: expectedDisplay,
      officialE164: expectedE164,
      confirmationResult: null,
      verifiedPhoneE164: expectedE164,
      isVerifying: false,
      cooldownSeconds: 0,
      errorMessage: "",
      statusMessage: `Verified official number ${expectedDisplay}. You can now set your new password below.`
    };
    showToast(`Verified ${expectedDisplay} via SMS OTP.`);
  } catch (err) {
    const codeStr = String(err?.code || "");
    let friendly = String(err?.message || err || "Invalid OTP verification code.");
    if (codeStr === "auth/invalid-verification-code") {
      friendly = `Incorrect 6-digit OTP code. Check the SMS sent to ${expectedMasked}.`;
    } else if (codeStr === "auth/code-expired") {
      friendly = "OTP code expired. Request a new verification SMS.";
    }
    adminOtpState = {
      ...adminOtpState,
      isVerifying: false,
      statusMessage: "",
      errorMessage: friendly
    };
    showToast(friendly, true);
  }
  render();
}

function renderDesktopAdminGoogleVerifyCardHtml(chosenSummary, cloudEmailMatches) {
  const expectedEmail = officialAdminEmail(chosenSummary.adminId);
  const connectedEmail = String(cloudUser?.email || "").trim();

  return `
    <div id="deskAdminGoogleVerifyCard" style="padding: 12px; border-radius: 10px; border: 1px solid ${cloudEmailMatches ? "#86EFAC" : "#F59E0B"}; background: ${cloudEmailMatches ? "#ECFDF5" : "#FFFBEB"}; display: grid; gap: 8px;">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
        <span style="font-size: 12px; font-weight: 800; color: var(--navy);">Step 1: Free Google Verification</span>
        <span class="badge ${cloudEmailMatches ? "badge-ok" : "badge-gold"}">${cloudEmailMatches ? "VERIFIED" : "FREE • NO CARD"}</span>
      </div>
      <div style="font-size: 11.5px; color: #334155;">
        Official account: <strong>${escapeHtml(expectedEmail)}</strong>
      </div>
      ${
        cloudEmailMatches
          ? `<div style="font-size: 12px; font-weight: 700; color: #166534;">✓ Verified via Google (${escapeHtml(connectedEmail)}). Set your new password below.</div>`
          : `${
              connectedEmail
                ? `<div style="font-size: 11px; font-weight: 700; color: #B45309;">Currently signed in as ${escapeHtml(connectedEmail)}. Switch to ${escapeHtml(expectedEmail)} to unlock.</div>`
                : ""
            }
            <button type="button" id="deskAdminVerifyGoogleBtn" class="btn btn-primary" data-action="trigger-google-auth">
              ${connectedEmail ? "Switch Google Account to Verify" : "Verify via Official Google Account (Free)"}
            </button>`
      }
    </div>
  `;
}

let devOneTimeCodeState = {
  targetAdminId: "",
  enteredCode: "",
  verified: false,
  isChecking: false,
  statusMessage: "",
  errorMessage: ""
};
let lastIssuedOneTimeCodeValue = "";

function renderDesktopDeveloperOneTimeCodeCardHtml(chosenSummary) {
  const adminId = chosenSummary.adminId;
  const isSame = devOneTimeCodeState.targetAdminId === adminId;
  const isVerified = isSame && devOneTimeCodeState.verified === true;
  const enteredVal = isSame ? devOneTimeCodeState.enteredCode || "" : "";

  return `
    <div id="deskDevOneTimeCodeCard" style="padding: 12px; border-radius: 10px; border: 1.5px solid ${isVerified ? "#86EFAC" : "#93C5FD"}; background: ${isVerified ? "#ECFDF5" : "#F0F7FF"}; display: grid; gap: 8px;">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
        <span style="font-size: 12px; font-weight: 800; color: var(--navy);">Option 2: Developer-Issued One-Time Code (OTP)</span>
        <span class="badge ${isVerified ? "badge-ok" : "badge-gold"}">${isVerified ? "VERIFIED" : "FREE • NO CARD"}</span>
      </div>
      <div style="font-size: 11.5px; color: #334155; line-height: 1.45;">
        Ask Developer (<strong>Md. Nafiul Islam Nahin</strong>) to generate a free single-use One-Time Code from the Developer Admin Panel and share it with you. Enter it below to unlock setting your new private password — no mobile SMS or card required.
      </div>
      ${
        isVerified
          ? `<div style="font-size: 12px; font-weight: 700; color: #166534;">✓ Developer One-Time Code verified! Create your new private password below.</div>`
          : `<label style="font-size: 12px; font-weight: 700;">One-Time Code from Developer
              <input
                type="text"
                id="deskDevOneTimeCodeInput"
                class="input"
                value="${escapeHtml(enteredVal)}"
                placeholder="e.g. ABCD-EFGH-JKLM"
                autocomplete="off"
                style="letter-spacing: 0.08em; text-transform: uppercase;"
              />
            </label>
            <button type="button" id="deskVerifyDevOtpBtn" class="btn btn-primary" data-action="verify-dev-one-time-code" ${devOneTimeCodeState.isChecking ? "disabled" : ""}>
              ${devOneTimeCodeState.isChecking ? "Checking One-Time Code..." : "Verify One-Time Code"}
            </button>
            ${
              !cloudUser
                ? `<div style="font-size: 11px; color: #475569;">Checking from a separate phone or PC? Tap <strong>Verify Google</strong> above once (any Gmail works) to sync the code from Cloud Firestore for free.</div>`
                : ""
            }`
      }
      ${
        isSame && devOneTimeCodeState.statusMessage
          ? `<div style="font-size: 11.5px; font-weight: 700; color: ${isVerified ? "#166534" : "var(--navy)"};">${escapeHtml(devOneTimeCodeState.statusMessage)}</div>`
          : ""
      }
      ${
        isSame && devOneTimeCodeState.errorMessage
          ? `<div style="font-size: 11.5px; font-weight: 700; color: #B91C1C; background: #FEF2F2; border: 1px solid #FECACA; border-radius: 8px; padding: 8px;">${escapeHtml(devOneTimeCodeState.errorMessage)}</div>`
          : ""
      }
    </div>
  `;
}

function renderDesktopAdminOtpCardHtml(chosenSummary) {
  const adminId = chosenSummary.adminId;
  const officialDisplay = chosenSummary.mobileNumber || officialAdminPhoneDisplay(adminId);
  const officialMasked = officialAdminPhoneMaskedHint(adminId) || officialDisplay;
  const officialE164 = chosenSummary.e164Phone || officialAdminPhoneE164(adminId);
  const isSameTarget = adminOtpState.targetAdminId === adminId;
  const isVerified = isSameTarget && Boolean(adminOtpState.verifiedPhoneE164) && adminOtpState.verifiedPhoneE164 === officialE164;
  const hasCodeSent = isSameTarget && Boolean(adminOtpState.confirmationResult);
  const cooldown = isSameTarget ? Number(adminOtpState.cooldownSeconds || 0) : 0;

  return `
    <details style="padding: 10px 12px; border-radius: 10px; border: 1px dashed #CBD5E1; background: #F8FAFC;">
      <summary style="cursor: pointer; font-size: 11.5px; font-weight: 700; color: #475569;">Optional: Official Mobile SMS OTP (Requires Firebase Blaze Plan)</summary>
      <div style="margin-top: 10px; display: grid; gap: 8px;">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
        <span style="font-size: 12px; font-weight: 800; color: var(--navy);">Optional: Official Mobile SMS OTP</span>
        <span class="badge ${isVerified ? "badge-ok" : "badge-navy"}">${isVerified ? "VERIFIED" : "BLAZE SMS"}</span>
      </div>
      <div style="padding: 8px 10px; border-radius: 8px; background: #FFFFFF; border: 1px solid #CBD5E1;">
        <div id="deskAdminFixedPhoneHint" style="font-family: monospace; font-weight: 800; color: var(--navy); font-size: 13px;">Assigned Official Number: ${escapeHtml(officialMasked)}</div>
        <div style="font-size: 11px; color: var(--muted); margin-top: 3px;">
          Enter ${escapeHtml(chosenSummary.fullName)}'s exact registered mobile number below — OTP can only be sent to that official number (requires Firebase Blaze SMS).
        </div>
      </div>
      <label style="font-size: 12px; font-weight: 700;">Enter Official Mobile Number
        <input
          type="tel"
          id="deskAdminPhoneInput"
          class="input"
          value="${escapeHtml(isSameTarget ? (adminOtpState.enteredPhone || "") : "")}"
          placeholder="017XX-XXXXXX"
          autocomplete="tel"
          ${isVerified ? "disabled" : ""}
        />
      </label>
      <div id="adminOtpRecaptchaContainer" style="min-height: 1px;"></div>
      ${
        isVerified
          ? `<div style="font-size: 12px; font-weight: 700; color: #166534;">✓ Verified ${escapeHtml(officialDisplay)} via Firebase SMS OTP.</div>`
          : `<button
              type="button"
              id="deskSendAdminOtpBtn"
              class="btn btn-outline"
              data-action="send-admin-otp"
              ${adminOtpState.isSending || cooldown > 0 ? "disabled" : ""}
            >
              ${
                adminOtpState.isSending
                  ? "Sending Verification SMS..."
                  : cooldown > 0
                    ? `Resend OTP (${escapeHtml(officialMasked)}) (${cooldown}s)`
                    : hasCodeSent
                      ? `Resend SMS OTP (${escapeHtml(officialMasked)})`
                      : "Send Verification SMS (OTP)"
              }
            </button>
            ${
              hasCodeSent
                ? `<div style="display: grid; gap: 8px;">
                    <label style="font-size: 12px; font-weight: 700;">Enter 6-Digit SMS OTP Code
                      <input type="text" id="deskAdminOtpCode" class="input" inputmode="numeric" maxlength="6" placeholder="6-digit OTP" autocomplete="one-time-code" />
                    </label>
                    <button type="button" class="btn btn-gold" data-action="verify-admin-otp" ${adminOtpState.isVerifying ? "disabled" : ""}>
                      ${adminOtpState.isVerifying ? "Verifying OTP..." : "Verify OTP Code"}
                    </button>
                  </div>`
                : ""
            }`
      }
      ${
        isSameTarget && adminOtpState.statusMessage
          ? `<div style="font-size: 11.5px; font-weight: 700; color: ${isVerified ? "#166534" : "var(--navy)"};">${escapeHtml(adminOtpState.statusMessage)}</div>`
          : ""
      }
      ${
        isSameTarget && adminOtpState.errorMessage
          ? `<div style="font-size: 11.5px; font-weight: 700; color: #B91C1C; background: #FEF2F2; border: 1px solid #FECACA; border-radius: 8px; padding: 8px;">${escapeHtml(adminOtpState.errorMessage)}</div>`
          : ""
      }
      </div>
    </details>
  `;
}

function renderAdmin() {
  const summaries = desktopAdminAuth.getSummaries();
  const anyConfigured = desktopAdminAuth.isAnyAdminConfigured();

  if (!isAdminUser()) {
    const chosenSummary = summaries.find((s) => s.adminId === selectedLoginAdminId) || summaries[0];
    // FAIL-CLOSED: Always default to single-field Password Sign In on every device.
    // Never auto-open "New Password / Set Password" when local storage is empty.
    const canExplicitlySetup = !chosenSummary.lockedAccount && chosenSummary.isCloudClaimed === false;
    const effectiveMode =
      desktopAdminAuthMode === "setup" && canExplicitlySetup
        ? "setup"
        : desktopAdminAuthMode === "reset"
          ? "reset"
          : "login";
    const needsInvite = anyConfigured && !chosenSummary.lockedAccount;
    const isSameOtpTarget = adminOtpState.targetAdminId === chosenSummary.adminId;
    const isPhoneVerified =
      isSameOtpTarget &&
      Boolean(adminOtpState.verifiedPhoneE164) &&
      adminOtpState.verifiedPhoneE164 === (chosenSummary.e164Phone || officialAdminPhoneE164(chosenSummary.adminId));
    const chosenMaskedPhone = officialAdminPhoneMaskedHint(chosenSummary.adminId) || chosenSummary.mobileNumber || officialAdminPhoneDisplay(chosenSummary.adminId);
    const chosenEmail = officialAdminEmail(chosenSummary.adminId);
    const cloudEmailMatches = Boolean(
      cloudUser?.emailVerified &&
        cloudUser?.email &&
        chosenEmail &&
        cloudUser.email.toLowerCase() === chosenEmail.toLowerCase()
    );
    const isDevOtpVerified = devOneTimeCodeState.targetAdminId === chosenSummary.adminId && devOneTimeCodeState.verified === true;
    const setupUnlocked = cloudEmailMatches || isPhoneVerified || isDevOtpVerified;
    const resetUnlocked = cloudEmailMatches || isPhoneVerified || isDevOtpVerified || (isSameOtpTarget && adminOtpState.showBackupReset);

    return `
      <div class="two-col-grid">
        <div class="card">
          <span class="badge badge-navy">ISCEB Administrator Portal</span>
          <h2 style="margin: 8px 0 4px; color: var(--navy);">Select Administrator Account</h2>
          <p style="margin: 0 0 12px; color: var(--muted); font-size: 12.5px;">
            Protected single-password login across all devices. Creating a new password on another device is disabled once an account is claimed.
          </p>
          <div id="desktopAdminOrderList" style="display: grid; gap: 10px;">
            ${summaries
              .map((adm, idx) => {
                const isSelected = adm.adminId === selectedLoginAdminId;
                const photo = adm.adminId === ADMIN_AMIRUL_ID ? "./admin-amirul.webp" : "./admin-nafiul.webp";
                const maskedHint = officialAdminPhoneMaskedHint(adm.adminId) || adm.mobileNumber || officialAdminPhoneDisplay(adm.adminId);
                return `
                  <div class="list-item ${isSelected ? "selected" : ""}" data-action="select-login-admin" data-admin-id="${escapeHtml(adm.adminId)}" style="display: flex; align-items: center; gap: 12px; margin-bottom: 0; border: 1.5px solid ${idx === 0 ? "var(--gold)" : "var(--dev-royal)"}; background: ${idx === 0 ? "#FFFDF7" : "var(--dev-royal-bg)"};">
                    <img src="${photo}" alt="${escapeHtml(adm.fullName)}" class="portrait-avatar" style="width: 56px; height: 56px; border: 2.5px solid ${idx === 0 ? "var(--gold)" : "var(--dev-royal)"};" />
                    <div style="flex: 1;">
                      <div style="font-weight: 800; color: var(--navy); font-size: 14px;">${idx + 1}. ${escapeHtml(adm.fullName)}</div>
                      <div style="font-size: 12px; ${idx === 0 ? "font-weight: 700; color: var(--gold-dark);" : ""}" class="${idx === 0 ? "" : "dev-accent-text"}">${escapeHtml(adm.designation)}</div>
                      <div style="font-size: 11.5px; color: var(--muted);">${escapeHtml(adm.subRole)}</div>
                      <div style="font-size: 11px; font-weight: 700; color: var(--navy); margin-top: 2px;">Registered SMS: ${escapeHtml(maskedHint)}</div>
                    </div>
                    <span class="badge ${adm.lockedAccount ? "badge-ok" : "badge-navy"}">${adm.lockedAccount ? "Active" : "Locked"}</span>
                  </div>
                `;
              })
              .join("")}
          </div>
        </div>

        <div class="card">
          <span class="badge ${effectiveMode === "setup" ? "badge-gold" : "badge-navy"}">
            ${effectiveMode === "setup" ? "First-Time Admin Password Setup" : effectiveMode === "reset" ? "Verified Password Reset / Format" : "Administrator Sign In"}
          </span>
          <h3 style="margin: 8px 0 10px; color: var(--navy);">${escapeHtml(chosenSummary.fullName)}</h3>

          ${
            effectiveMode === "setup"
              ? `<div style="display: grid; gap: 10px;">
                  ${renderDesktopAdminGoogleVerifyCardHtml(chosenSummary, cloudEmailMatches)}
                  ${!cloudEmailMatches ? renderDesktopDeveloperOneTimeCodeCardHtml(chosenSummary) : ""}
                  ${!cloudEmailMatches && !isDevOtpVerified ? renderDesktopAdminOtpCardHtml(chosenSummary) : ""}
                  <form id="desktopAdminSetupForm" style="display: grid; gap: 10px;">
                    ${
                      needsInvite && !cloudEmailMatches && !isPhoneVerified && !isDevOtpVerified
                        ? `<label style="font-size: 12px; font-weight: 700;">Or Single-Use Co-Admin Invite Code
                            <input type="text" id="deskAdminInviteCode" class="input" placeholder="e.g. ABCD-EFGH-JKLM" autocomplete="off" />
                          </label>`
                        : ""
                    }
                    <div style="font-size: 12px; font-weight: 700; padding: 8px 10px; border-radius: 8px; background: ${setupUnlocked ? "#ECFDF5" : "#F8FAFC"}; color: ${setupUnlocked ? "#166534" : "#475569"}; border: 1px solid ${setupUnlocked ? "#86EFAC" : "#E2E8F0"};">
                      ${
                        setupUnlocked
                          ? "Step 2 Unlocked: Create an 8+ character private password with uppercase, lowercase, number, and symbol."
                          : "Step 2 Locked: Verify via your official Google account or enter the Developer One-Time Code above to set your password."
                      }
                    </div>
                    <label style="font-size: 12px; font-weight: 700;">New Private Password
                      <input type="password" id="deskSetupPw" class="input" autocomplete="new-password" ${setupUnlocked || needsInvite ? "" : "disabled"} required />
                    </label>
                    <label style="font-size: 12px; font-weight: 700;">Confirm Password
                      <input type="password" id="deskSetupConfirmPw" class="input" autocomplete="new-password" ${setupUnlocked || needsInvite ? "" : "disabled"} required />
                    </label>
                    <button type="submit" class="btn btn-gold" ${setupUnlocked || needsInvite ? "" : "disabled"}>Configure Password & Sign In</button>
                    <button type="button" class="btn btn-outline" data-action="set-admin-auth-mode" data-mode="login">Back to Password Sign In</button>
                  </form>
                </div>`
              : effectiveMode === "reset"
                ? `<div style="display: grid; gap: 10px;">
                    ${renderDesktopAdminGoogleVerifyCardHtml(chosenSummary, cloudEmailMatches)}
                    ${!cloudEmailMatches ? renderDesktopDeveloperOneTimeCodeCardHtml(chosenSummary) : ""}
                    ${!cloudEmailMatches && !isDevOtpVerified ? renderDesktopAdminOtpCardHtml(chosenSummary) : ""}
                    <form id="desktopAdminResetForm" style="display: grid; gap: 10px;">
                      <div style="font-size: 12px; font-weight: 700; padding: 8px 10px; border-radius: 8px; background: ${resetUnlocked ? "#ECFDF5" : "#F8FAFC"}; color: ${resetUnlocked ? "#166534" : "#475569"}; border: 1px solid ${resetUnlocked ? "#86EFAC" : "#E2E8F0"};">
                        ${
                          resetUnlocked
                            ? "Identity Confirmed: Set your new strong password below. From now on, sign in with only this password."
                            : `Step 2 Locked: Verify via Google (${escapeHtml(chosenEmail)}) or enter the free One-Time Code from Developer above.`
                        }
                      </div>
                      <label style="font-size: 12px; font-weight: 700;">New Password
                        <input type="password" id="deskResetNewPw" class="input" autocomplete="new-password" ${resetUnlocked ? "" : "disabled"} required />
                      </label>
                      <label style="font-size: 12px; font-weight: 700;">Confirm New Password
                        <input type="password" id="deskResetConfirmPw" class="input" autocomplete="new-password" ${resetUnlocked ? "" : "disabled"} required />
                      </label>
                      ${
                        !isPhoneVerified && !cloudEmailMatches
                          ? `<div style="padding-top: 4px; border-top: 1px solid #E2E8F0; display: grid; gap: 8px;">
                              ${
                                adminOtpState.showBackupReset
                                  ? `<label style="font-size: 12px; font-weight: 700;">Backup One-Time Recovery Key
                                      <input type="text" id="deskResetRecoveryCode" class="input" placeholder="e.g. ABCD-EFGH-JKLM" autocomplete="off" />
                                    </label>`
                                  : `<button type="button" class="btn btn-outline btn-sm" data-action="toggle-admin-backup-reset">Backup: Use One-Time Recovery Key</button>`
                              }
                            </div>`
                          : `<input type="hidden" id="deskResetRecoveryCode" value="" />`
                      }
                      <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                        <button type="submit" class="btn btn-gold" ${resetUnlocked ? "" : "disabled"}>Reset & Format Password</button>
                        <button type="button" class="btn btn-outline" data-action="set-admin-auth-mode" data-mode="login">Back to Sign In</button>
                      </div>
                    </form>
                  </div>`
                : `<form id="desktopAdminLoginForm" style="display: grid; gap: 10px;">
                    ${
                      chosenSummary.lockoutRemainingSeconds > 0
                        ? `<div class="badge badge-err">Locked for ${chosenSummary.lockoutRemainingSeconds}s after repeated failed attempts</div>`
                        : ""
                    }
                    <label style="font-size: 12px; font-weight: 700;">Administrator Password
                      <input type="password" id="deskLoginPw" class="input" value="" autocomplete="current-password" required />
                    </label>
                    ${
                      !chosenSummary.configured
                        ? `<div style="padding: 10px; border-radius: 10px; background: ${cloudEmailMatches ? "#ECFDF5" : "#F8FAFC"}; border: 1px solid ${cloudEmailMatches ? "#86EFAC" : "#CBD5E1"}; display: grid; gap: 8px;">
                            <div style="font-size: 12px; font-weight: 700; color: ${cloudEmailMatches ? "#166534" : "#334155"};">
                              ${
                                chosenSummary.isCloudClaimed === true && cloudEmailMatches
                                  ? "Cloud account verified. Enter your existing single password above."
                                  : chosenSummary.isCloudClaimed === true
                                    ? `This account is already locked with a password. Verify with Google (${escapeHtml(chosenEmail)}) once on this device to sync your existing password.`
                                    : chosenSummary.isCloudClaimed === false
                                      ? `No cloud password found yet for ${escapeHtml(chosenSummary.fullName)}.`
                                      : `New device detected. Verify with Google (${escapeHtml(chosenEmail)}) once to sync your existing password.`
                              }
                            </div>
                            ${
                              !cloudEmailMatches
                                ? `<button type="button" class="btn btn-outline btn-sm" id="deskAdminVerifyGoogleBtn" data-action="trigger-google-auth">Verify Google (Sync Existing Password)</button>`
                                : ""
                            }
                            ${
                              canExplicitlySetup
                                ? `<button type="button" class="btn btn-gold btn-sm" data-action="set-admin-auth-mode" data-mode="setup">First-Time Password Setup</button>`
                                : ""
                            }
                          </div>`
                        : ""
                    }
                    <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                      <button type="submit" class="btn btn-primary">Verify & Sign In</button>
                      <button type="button" class="btn btn-outline" data-action="set-admin-auth-mode" data-mode="reset">Reset / Set Password (Google / One-Time Code)</button>
                    </div>
                  </form>`
          }
        </div>
      </div>
    `;
  }

  const user = getActiveUser();
  const coAdminSummary = summaries.find((s) => s.adminId !== user.id);
  const allAccountsForAlert = getMergedRegisteredStudentsForAdmin();
  const pendingApprovalAlertCount = allAccountsForAlert.filter(
    (u) => (u.role || "STUDENT") === "STUDENT" && !isApprovedStudentUser(u)
  ).length;

  const pendingCertApprovalsCount = getMergedCertificatesForAdmin().filter(
    (c) => c.status === "PENDING_SIGNATURES" || c.status === "PARTIALLY_SIGNED"
  ).length;

  return `
    ${
      pendingApprovalAlertCount > 0
        ? `<div class="card" style="margin-bottom: 16px; background: #FFFBEB; border: 1.5px solid #F59E0B;">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
              <div>
                <span class="badge badge-warn">PENDING STUDENT APPROVALS (${pendingApprovalAlertCount})</span>
                <h3 style="margin: 6px 0 4px; color: var(--navy); font-size: 16px;">${pendingApprovalAlertCount} registered student(s) awaiting ISCEB Admin approval</h3>
                <p style="margin: 0; font-size: 12.5px; color: #78350F;">They cannot record coursework progress, complete tasks, or generate certificates until approved.</p>
              </div>
              <button type="button" class="btn btn-gold btn-sm" data-action="jump-to-pending-approvals">Review Pending Queue</button>
            </div>
          </div>`
        : ""
    }
    ${
      pendingCertApprovalsCount > 0
        ? `<div class="card" style="margin-bottom: 16px; background: #FFFDF4; border: 1.5px solid #D97706;">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
              <div>
                <span class="badge badge-warn">CERTIFICATE APPROVAL NOTIFICATIONS (${pendingCertApprovalsCount})</span>
                <h3 style="margin: 6px 0 4px; color: var(--navy); font-size: 16px;">${pendingCertApprovalsCount} certificate(s) awaiting Md. Amirul Islam's approval</h3>
                <p style="margin: 0; font-size: 12.5px; color: #78350F;">Approving once attaches both Hasina Akter Khan &amp; Md. Amirul Islam signatures and marks the diploma VALID.</p>
              </div>
              <button type="button" class="btn btn-primary btn-sm" data-action="jump-to-cert-approvals">Review Approvals</button>
            </div>
          </div>`
        : ""
    }
    <div class="card" style="margin-bottom: 16px;">
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 12px;">
        <div>
          <span class="badge badge-ok">Verified Admin Session</span>
          <h3 style="margin: 6px 0 0; color: var(--navy);">Signed in as ${escapeHtml(user.fullName)} (${escapeHtml(user.designation)})</h3>
        </div>
        <button type="button" class="btn btn-danger btn-sm" data-action="admin-logout">Sign Out Admin</button>
      </div>
      <div id="desktopAdminLeadershipHierarchy" style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px;">
        <div style="display: flex; align-items: center; gap: 12px; padding: 10px; border: 1.5px solid var(--gold); border-radius: 12px; background: #FFFDF7;">
          <img src="./admin-amirul.webp" alt="Md. Amirul Islam" class="portrait-avatar" style="width: 56px; height: 56px; border: 2.5px solid var(--gold);" />
          <div>
            <div style="font-weight: 800; color: var(--navy); font-size: 14px;">1. ${escapeHtml(state.founderProfile.name)}</div>
            <div style="font-size: 12px; font-weight: 700; color: var(--gold-dark);">${escapeHtml(state.founderProfile.designation)} • ${escapeHtml(state.founderProfile.additionalRole)}</div>
            <div style="font-size: 11.5px; color: var(--muted);">${escapeHtml(state.founderProfile.professionalIdentity)}</div>
          </div>
        </div>
        <div style="display: flex; align-items: center; gap: 12px; padding: 10px; border: 1.5px solid var(--dev-royal); border-radius: 12px; background: var(--dev-royal-bg);">
          <img src="./admin-nafiul.webp" alt="Md. Nafiul Islam Nahin" class="portrait-avatar" style="width: 56px; height: 56px; border: 2.5px solid var(--dev-royal);" />
          <div>
            <div style="font-weight: 800; color: var(--navy); font-size: 14px;">2. ${escapeHtml(state.developerProfile.name)}</div>
            <div style="font-size: 12px;" class="dev-accent-text">${escapeHtml(state.developerProfile.designation)}</div>
            <div style="font-size: 11.5px; color: var(--muted);">${escapeHtml(state.developerProfile.contactEmail)}</div>
          </div>
        </div>
      </div>
    </div>

    ${renderAdminDualSignatureQueueCard()}

    <div class="two-col-grid">
      <form id="adminPublishForm" class="card">
        <span class="badge badge-navy">Admin OTA & Firestore Publisher</span>
        <h3 style="margin: 8px 0 12px; color: var(--navy);">Publish Live Curriculum & APK Metadata</h3>
        <div style="display: grid; gap: 10px;">
          <label style="font-size: 12px; font-weight: 700;">Curriculum Version Tag
            <input type="text" id="admVerTag" class="input" value="${escapeHtml(state.manifest.versionTag || "v1.6.0")}" required />
          </label>
          <label style="font-size: 12px; font-weight: 700;">Curriculum Build Code
            <input type="number" id="admVerCode" class="input" value="${Number(state.manifest.versionCode || 106) + 1}" required />
          </label>
          <label style="font-size: 12px; font-weight: 700;">Release Notes
            <textarea id="admNotes" class="textarea" rows="3">${escapeHtml(state.manifest.releaseNotes || "")}</textarea>
          </label>
          <label style="font-size: 12px; font-weight: 700;">Global Student Announcement Banner
            <input type="text" id="admAnnouncement" class="input" value="${escapeHtml(state.manifest.announcement || "")}" />
          </label>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
            <label style="font-size: 12px; font-weight: 700;">Latest APK Version Name
              <input type="text" id="admApkVerName" class="input" value="${escapeHtml(remoteVersionInfo?.versionName || state.manifest.latestApkVersionName || "1.6")}" required />
            </label>
            <label style="font-size: 12px; font-weight: 700;">Latest APK Version Code
              <input type="number" id="admApkVerCode" class="input" value="${Number(remoteVersionInfo?.versionCode || state.manifest.latestApkVersionCode || 7)}" required />
            </label>
          </div>
          <label style="font-size: 12px; font-weight: 700;">Official APK Download URL
            <input type="url" id="admApkUrl" class="input" value="${escapeHtml(remoteVersionInfo?.apkUrl || state.manifest.apkDownloadUrl || FIREBASE_CONFIG.apkDownloadUrl)}" required />
          </label>
        </div>
        <div style="margin-top: 14px; display: flex; gap: 8px; flex-wrap: wrap;">
          <button type="submit" class="btn btn-gold">Publish Update (${escapeHtml(cloudUser ? "Push Live to Firestore" : "Save Locally")})</button>
          ${!cloudUser ? `<button type="button" class="btn btn-outline" data-action="trigger-google-auth">Sign in Google (Cloud Sync)</button>` : ""}
        </div>
      </form>

      <div class="card">
        <span class="badge badge-gold">Admin Security & Cloud Diagnostics</span>
        <h3 style="margin: 8px 0 12px; color: var(--navy);">Credentials & Co-Admin Onboarding</h3>
        ${
          coAdminSummary && user.id === ADMIN_NAFIUL_ID
            ? `<div style="margin-bottom: 14px; padding: 12px; border: 1.5px solid #93C5FD; border-radius: 10px; background: #F0F7FF; display: grid; gap: 8px;">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
                  <div style="font-size: 12.5px; font-weight: 700; color: var(--navy);">Issue Free One-Time Code for ${escapeHtml(coAdminSummary.fullName)}</div>
                  <span class="badge badge-gold">FREE • NO CARD</span>
                </div>
                <div style="font-size: 11.5px; color: #334155; line-height: 1.4;">Generate a single-use 24-hour One-Time Code (OTP) and share it with ${escapeHtml(coAdminSummary.fullName)}. Once used to set a new password, it expires immediately.</div>
                <button type="button" class="btn btn-primary btn-sm" data-action="generate-coadmin-invite" data-admin-id="${escapeHtml(coAdminSummary.adminId)}">Generate One-Time Login / Reset Code</button>
              </div>`
            : ""
        }
        ${
          lastIssuedSecretNotice && (!lastIssuedOneTimeCodeValue || user.id === ADMIN_NAFIUL_ID)
            ? `<div style="margin-bottom: 12px; padding: 10px; background: var(--ok-bg); border: 1px solid #86EFAC; border-radius: 10px; font-size: 12px; color: #166534; display: grid; gap: 6px;">
                <div>${escapeHtml(lastIssuedSecretNotice)}</div>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                  ${lastIssuedOneTimeCodeValue && user.id === ADMIN_NAFIUL_ID ? `<button type="button" class="btn btn-gold btn-sm" data-action="copy-issued-secret">Copy One-Time Code</button>` : ""}
                  <button type="button" class="btn btn-outline btn-sm" data-action="clear-issued-secret">Clear / Hide</button>
                </div>
              </div>`
            : ""
        }
        <form id="desktopAdminChangePasswordForm" style="display: grid; gap: 8px; margin-bottom: 14px;">
          <div style="font-size: 12.5px; font-weight: 700; color: var(--navy);">Change Your Own Password</div>
          <input type="password" id="deskChangeCurrentPw" class="input" placeholder="Current Password" autocomplete="current-password" required />
          <input type="password" id="deskChangeNewPw" class="input" placeholder="New Strong Password" autocomplete="new-password" required />
          <input type="password" id="deskChangeConfirmPw" class="input" placeholder="Confirm New Password" autocomplete="new-password" required />
          <button type="submit" class="btn btn-outline btn-sm">Update My Admin Password</button>
        </form>
        <div style="margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border); display: grid; gap: 8px;">
          <div style="font-size: 12.5px; font-weight: 800; color: var(--navy);">Certificate & Demo Diploma Controls</div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button type="button" class="btn btn-sm ${state.settings.certificatesEnabled !== false ? "btn-primary" : "btn-outline"}" data-action="toggle-certificates-enabled">
              Official Certificates: ${state.settings.certificatesEnabled !== false ? "Enabled" : "Disabled"}
            </button>
            <button type="button" class="btn btn-sm ${state.settings.demoCertificateEnabled !== false ? "btn-gold" : "btn-outline"}" data-action="toggle-demo-cert-enabled">
              Demo Certificate Preview: ${state.settings.demoCertificateEnabled !== false ? "Enabled" : "Disabled"}
            </button>
            <button type="button" class="btn btn-outline btn-sm" data-action="admin-preview-demo-cert">
              Open & Print Demo Certificate
            </button>
          </div>
          <div style="font-size: 11.5px; color: var(--muted);">
            Signatories — Left: <strong>${escapeHtml(state.settings.leftSignerName || "Hasina Akter Khan")}</strong> (${escapeHtml(state.settings.leftSignerTitle || "Chairman & CEO")}) • Right: <strong>${escapeHtml(state.settings.authorizedSignerName || "Md. Amirul Islam")}</strong> (${escapeHtml(state.settings.authorizedSignerTitle || "Founder of ISCEB")})
          </div>
        </div>

        <div style="margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border); display: grid; gap: 8px;">
          <div style="font-size: 12.5px; font-weight: 800; color: var(--navy);">App Install Counter (Android &amp; Web PWA)</div>
          <div style="font-size: 11.5px; color: var(--muted);">
            ${
              appInstallStats
                ? `Total Signed-in Installs: <strong>${appInstallStats.totalInstalls}</strong> • Android APK: <strong>${appInstallStats.androidInstalls}</strong> • Installed PWA: <strong>${appInstallStats.pwaInstalls}</strong> • Browser: <strong>${appInstallStats.webInstalls}</strong>`
                : "No cloud install count synced yet. Tap Refresh to count unique signed-in installations."
            }
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button type="button" class="btn btn-outline btn-sm" data-action="refresh-install-stats">Refresh Install Count</button>
          </div>
        </div>

        <div style="margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border); display: grid; gap: 8px;">
          <div style="font-size: 12.5px; font-weight: 800; color: var(--navy);">Exams, MCQ Questions &amp; Deadlined Assignments</div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button type="button" class="btn btn-primary btn-sm" data-action="admin-create-exam">+ Create Exam &amp; Questions</button>
            <button type="button" class="btn btn-gold btn-sm" data-action="admin-create-assignment">+ Create Assignment &amp; Deadline</button>
            <button type="button" class="btn btn-outline btn-sm" data-nav="exams">Manage All (${state.exams.length} Exams / ${state.assignments.length} Tasks)</button>
          </div>
        </div>

        <div style="display: grid; gap: 6px; font-size: 12.5px; color: #334155; border-top: 1px solid var(--border); padding-top: 10px; margin-top: 12px;">
          <div><strong>Firebase Project:</strong> ${escapeHtml(FIREBASE_CONFIG.projectId)}</div>
          <div><strong>Firestore DB:</strong> ${escapeHtml(FIREBASE_CONFIG.databaseId)}</div>
          <div><strong>Google Cloud Auth:</strong> ${escapeHtml(cloudUser ? cloudUser.email : "Not signed in")}</div>
          <div><strong>Hosted version.json:</strong> ${remoteVersionInfo ? `v${escapeHtml(remoteVersionInfo.versionName)} (Build ${escapeHtml(remoteVersionInfo.versionCode)}) • ${formatBytes(remoteVersionInfo.fileSizeBytes)}` : "Pending fetch..."}</div>
        </div>
      </div>
    </div>

    ${renderAdminRegisteredStudentsCard()}
  `;
}

function getMergedRegisteredStudentsForAdmin() {
  const byKey = new Map();
  for (const row of cloudRegisteredUsers || []) {
    const key = String(row.email || row.uid || row.studentId).trim().toLowerCase();
    if (key) byKey.set(key, { ...row, source: "CLOUD" });
  }
  for (const loc of state.customStudents || []) {
    const key = String(loc.email || loc.id || loc.studentId).trim().toLowerCase();
    if (!key) continue;
    if (!byKey.has(key)) {
      byKey.set(key, { ...loc, source: "LOCAL" });
    }
  }
  return Array.from(byKey.values());
}

function renderAdminStudentCardItem(stu) {
  const initials = String(stu.fullName || "S")
    .split(" ")
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const uidKey = stu.uid || stu.id || "";
  const isStu = (stu.role || "STUDENT") === "STUDENT";
  const isApproved = isApprovedStudentUser(stu);
  const isSuspended = String(stu.accountStatus || "").toUpperCase() === "SUSPENDED";
  const cloudProg = stu.uid ? (cloudProgressByStudentUid.get(stu.uid) || []) : [];
  const localProgMap = !stu.uid && stu.id ? (state.progressByUser[stu.id] || {}) : {};
  const progRows = cloudProg.length
    ? cloudProg
    : Object.entries(localProgMap).map(([cid, p]) => ({
        classId: cid,
        status: p.completed ? "COMPLETED" : "IN_PROGRESS",
        activeLearningSeconds: Number(p.activeSeconds || 0),
        idleExcludedSeconds: Number(p.idleExcludedSeconds || 0),
        quizPassed: Boolean(p.quizPassed)
      }));
  const totalClasses = state.classes.length || 48;
  const completedCount = progRows.filter((p) => p.status === "COMPLETED").length;
  const pct = totalClasses > 0 ? Math.round((completedCount / totalClasses) * 100) : 0;
  const totalActiveSec = progRows.reduce((s, p) => s + Number(p.activeLearningSeconds || 0), 0);
  const totalIdleSec = progRows.reduce((s, p) => s + Number(p.idleExcludedSeconds || 0), 0);
  const quizzesPassed = progRows.filter((p) => p.quizPassed).length;
  const stuExams = stu.uid
    ? (cloudExamAttemptsByStudentUid.get(stu.uid) || [])
    : (stu.id ? (state.examAttemptsByUser[stu.id] || []) : []);
  const passedExamsCount = new Set(stuExams.filter((a) => a.isPassed || a.passed).map((a) => a.examId)).size;
  const avgExamPct = stuExams.length
    ? Math.round(stuExams.reduce((s, a) => s + Number(a.percentage || 0), 0) / stuExams.length)
    : 0;

  return `
    <div class="registered-student-card" style="${isStu && !isApproved ? "border: 1.5px solid #F59E0B; background: #FFFDF7;" : ""}">
      <div class="flex-header-between" style="align-items: flex-start;">
        <div style="display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1 1 220px;">
          ${
            stu.photoUrl
              ? `<img src="${escapeHtml(stu.photoUrl)}" alt="${escapeHtml(stu.fullName)}" class="portrait-avatar" style="width: 46px; height: 46px; border: 2px solid var(--gold); flex-shrink: 0; object-fit: cover; object-position: center 20%;" />`
              : `<div style="width: 46px; height: 46px; border-radius: 50%; background: var(--navy); color: var(--gold); display: grid; place-items: center; font-weight: 800; font-size: 14px; flex-shrink: 0;">${escapeHtml(initials || "S")}</div>`
          }
          <div style="min-width: 0; flex: 1;">
            <div style="font-weight: 800; color: var(--navy); font-size: 14.5px; word-break: normal; overflow-wrap: break-word;">${escapeHtml(stu.fullName)}</div>
            <div style="font-size: 12px; color: var(--gold-dark); font-weight: 700;">${escapeHtml(stu.studentId || "ID Pending")} • ${escapeHtml(stu.organization || "ISCEB Applicant")}</div>
          </div>
        </div>
        <div style="display: flex; gap: 6px; flex-wrap: wrap;">
          <span class="badge ${stu.source === "CLOUD" ? "badge-ok" : "badge-warn"}">${stu.source === "CLOUD" ? "Cloud Synced" : "Local Device"}</span>
          <span class="badge ${isApproved ? "badge-gold" : isSuspended ? "badge-err" : "badge-warn"}">${
            isStu
              ? (isApproved ? "APPROVED STUDENT" : isSuspended ? "SUSPENDED" : "PENDING APPROVAL")
              : `${escapeHtml(stu.role || "STAFF")} • ${escapeHtml(stu.accountStatus || "ACTIVE")}`
          }</span>
        </div>
      </div>
      <div style="font-size: 12px; color: #334155; overflow-wrap: anywhere;">
        <strong>Email:</strong> ${escapeHtml(stu.email || "—")}${stu.mobileNumber ? ` &nbsp;•&nbsp; <strong>Mobile:</strong> ${escapeHtml(stu.mobileNumber)}` : ""}
      </div>
      <div style="font-size: 11.5px; color: var(--muted);">
        <strong>Program:</strong> ${escapeHtml(stu.enrolledProgram || GUEST_USER.enrolledProgram)}
      </div>
      ${
        stu.source !== "CLOUD"
          ? `<div style="font-size: 11px; color: #92400E; background: #FEF3C7; border: 1px solid #FCD34D; border-radius: 8px; padding: 6px 8px; margin-top: 6px;">
              ${
                ["www.mdnafiulislam@gmail.com", "amirul.islam@isceb.org"].includes(String(stu.email || "").trim().toLowerCase())
                  ? "Local test record using an Admin email — kept on this device only so it never overwrites your Admin account."
                  : "Saved on this device only (not yet on PC/Cloud). Tap Sync to Cloud below or have the student sign in with Google."
              }
            </div>`
          : ""
      }
      ${
        isStu
          ? `<div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 6px;">
              ${
                stu.source !== "CLOUD" && !["www.mdnafiulislam@gmail.com", "amirul.islam@isceb.org"].includes(String(stu.email || "").trim().toLowerCase())
                  ? `<button type="button" class="btn btn-primary btn-sm" data-action="admin-push-local-student-cloud" data-id="${escapeHtml(stu.id || "")}" data-email="${escapeHtml(stu.email || "")}">Sync to Cloud (Show on PC)</button>`
                  : ""
              }
              ${
                !isApproved
                  ? `<button type="button" class="btn btn-gold btn-sm" data-action="admin-approve-student" data-uid="${escapeHtml(stu.uid || "")}" data-id="${escapeHtml(stu.id || "")}" data-email="${escapeHtml(stu.email || "")}" data-name="${escapeHtml(stu.fullName || "")}">Approve Student</button>`
                  : ""
              }
              ${
                !isSuspended
                  ? `<button type="button" class="btn btn-outline btn-sm" style="color: var(--err); border-color: rgba(185,28,28,0.35);" data-action="admin-reject-student" data-uid="${escapeHtml(stu.uid || "")}" data-id="${escapeHtml(stu.id || "")}" data-email="${escapeHtml(stu.email || "")}" data-name="${escapeHtml(stu.fullName || "")}">${isApproved ? "Suspend Access" : "Reject"}</button>`
                  : ""
              }
            </div>`
          : ""
      }
      ${
        isStu && isApproved
          ? `<div style="margin-top: 8px; padding: 9px 10px; border-radius: 10px; background: #F8FAFC; border: 1px solid #E2E8F0; display: grid; gap: 6px;">
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
                <span style="font-size: 12px; font-weight: 700; color: var(--navy);">Completed: ${completedCount}/${totalClasses} (${pct}%) • Quizzes: ${quizzesPassed}</span>
                <button type="button" class="btn btn-outline btn-sm" data-action="admin-view-student-progress" data-uid="${escapeHtml(uidKey)}" data-name="${escapeHtml(stu.fullName)}">Learning Report</button>
              </div>
              <div style="font-size: 11.5px; color: #334155;">
                <strong>Active Study:</strong> ${formatSeconds(totalActiveSec)}${totalIdleSec > 0 ? ` &nbsp;•&nbsp; <span style="color:#B45309;">Idle Ignored: ${formatSeconds(totalIdleSec)}</span>` : ""}
              </div>
              <div style="font-size: 11.5px; color: #334155;">
                <strong>Exams:</strong> ${passedExamsCount} Passed${stuExams.length ? ` (${stuExams.length} attempt${stuExams.length > 1 ? "s" : ""}, Avg ${avgExamPct}%)` : " • No attempts yet"}
              </div>
            </div>`
          : ""
      }
    </div>
  `;
}

function renderAdminRegisteredStudentsCard() {
  const allAccounts = getMergedRegisteredStudentsForAdmin();
  const studentAccounts = allAccounts.filter((u) => (u.role || "STUDENT") === "STUDENT");
  const pendingCount = studentAccounts.filter((u) => !isApprovedStudentUser(u)).length;
  const approvedCount = studentAccounts.filter((u) => isApprovedStudentUser(u)).length;
  const cloudCount = studentAccounts.filter((u) => u.source === "CLOUD").length;
  const q = String(adminStudentSearch || "").trim().toLowerCase();
  const filtered = q
    ? allAccounts.filter((u) =>
        `${u.fullName || ""} ${u.studentId || ""} ${u.email || ""} ${u.mobileNumber || ""} ${u.organization || ""}`
          .toLowerCase()
          .includes(q)
      )
    : allAccounts;
  const pendingAccounts = filtered.filter((u) => (u.role || "STUDENT") === "STUDENT" && !isApprovedStudentUser(u));
  const approvedStudentAccounts = filtered.filter((u) => (u.role || "STUDENT") === "STUDENT" && isApprovedStudentUser(u));
  const staffAccounts = filtered.filter((u) => (u.role || "STUDENT") !== "STUDENT");

  return `
    <div class="card" id="adminRegisteredStudentsCard" style="margin-top: 16px;">
      <div class="flex-header-between" style="margin-bottom: 12px;">
        <div>
          <span class="badge badge-navy">ISCEB Student Governance</span>
          <h3 style="margin: 6px 0 2px; color: var(--navy);">Student Approvals &amp; Official ISCEB Student List</h3>
          <div style="font-size: 12px; color: var(--muted);">
            Newly registered students enter Pending Approval first. Approve a student to add them to the official ISCEB Student List and unlock coursework progress, exams, and certificates.
          </div>
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button type="button" class="btn btn-primary btn-sm" data-action="refresh-cloud-users">Refresh Cloud Roster</button>
          ${!cloudUser ? `<button type="button" class="btn btn-gold btn-sm" data-action="trigger-google-auth">Sign in Google (Cloud Sync)</button>` : ""}
        </div>
      </div>

      <div class="stats-grid" style="margin-bottom: 12px;">
        <div class="stat-card">
          <div class="stat-label">Approved ISCEB Students</div>
          <div class="stat-value">${approvedCount}</div>
          <div class="stat-sub">Official Active List</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Pending Approvals</div>
          <div class="stat-value" style="color: ${pendingCount > 0 ? "#B45309" : "var(--navy)"};">${pendingCount}</div>
          <div class="stat-sub">Awaiting Admin Action</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Cloud Synced</div>
          <div class="stat-value">${cloudCount}</div>
          <div class="stat-sub">All Devices (Firestore)</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">All Directory Users</div>
          <div class="stat-value">${allAccounts.length}</div>
          <div class="stat-sub">${cloudUsersLoadedAt ? "Live Synced" : "Local Snapshot"}</div>
        </div>
      </div>

      ${
        cloudUsersAccessNote
          ? `<div style="margin-bottom: 12px; padding: 10px 12px; border-radius: 10px; background: var(--warn-bg); color: var(--warn); font-size: 12px; font-weight: 600;">${escapeHtml(cloudUsersAccessNote)}</div>`
          : ""
      }

      <div style="margin-bottom: 12px;">
        <input type="search" id="adminStudentSearchInput" class="input" placeholder="Search registered students by name, Student ID, email, or phone..." value="${escapeHtml(adminStudentSearch)}" />
      </div>

      <div id="adminPendingApprovalsSection" style="margin-bottom: 16px;">
        <h4 style="margin: 0 0 8px; color: var(--navy); font-size: 14px;">Pending Student Approvals (${pendingAccounts.length})</h4>
        ${
          pendingAccounts.length === 0
            ? `<div style="padding: 12px; border: 1px dashed var(--border); border-radius: 10px; color: var(--muted); font-size: 12.5px;">No pending or suspended student registrations.</div>`
            : `<div class="registered-student-grid">${pendingAccounts.map(renderAdminStudentCardItem).join("")}</div>`
        }
      </div>

      <div style="margin-bottom: 16px;">
        <h4 style="margin: 0 0 8px; color: var(--navy); font-size: 14px;">Approved ISCEB Students List (${approvedStudentAccounts.length})</h4>
        ${
          approvedStudentAccounts.length === 0
            ? `<div style="padding: 12px; border: 1px dashed var(--border); border-radius: 10px; color: var(--muted); font-size: 12.5px;">No approved students yet. Approve a pending student above to add them to the official ISCEB Student List.</div>`
            : `<div class="registered-student-grid">${approvedStudentAccounts.map(renderAdminStudentCardItem).join("")}</div>`
        }
      </div>

      ${
        staffAccounts.length > 0
          ? `<div>
              <h4 style="margin: 0 0 8px; color: var(--navy); font-size: 14px;">Faculty &amp; Other Accounts (${staffAccounts.length})</h4>
              <div class="registered-student-grid">${staffAccounts.map(renderAdminStudentCardItem).join("")}</div>
            </div>`
          : ""
      }
    </div>
  `;
}

function renderProfile() {
  const user = getActiveUser();
  const stats = getOverallStats();
  const apkUrl = remoteVersionInfo?.apkUrl || state.manifest.apkDownloadUrl || resolveHostingUrl("downloads/ISCEB-latest.apk");
  const apkPageUrl = resolveHostingUrl("apk.html");
  const apkVersionLabel = remoteVersionInfo
    ? `v${remoteVersionInfo.versionName} (Build ${remoteVersionInfo.versionCode})`
    : `v${state.manifest.latestApkVersionName || "1.6"} (Build ${state.manifest.latestApkVersionCode || 7})`;
  const pwaVerText = pwaBuildInfo?.buildId
    ? `Live Web Build ${pwaBuildInfo.buildId}`
    : `Curriculum ${state.manifest.versionTag || "v1.6.0"} • Auto-Sync Active`;
  const hasCert = Boolean(state.certificatesByUser[user.id]);
  const presetStudents = getStudentSwitcherUsers(AVAILABLE_USERS);
  const customStudents = Array.isArray(state.customStudents) ? state.customStudents : [];

  const identitySection = isGuestUser()
    ? `
      <div class="card card-navy">
        <div style="font-size: 16px; font-weight: 800; color: #fff;">Student Account Sign-In &amp; Enrollment</div>
        <p style="margin: 6px 0 12px; font-size: 12.5px; color: #C0D2E5;">
          Sign in once with your Google account or register directly below. Your name appears on your official PGD Diploma &amp; certificates.
        </p>
        <button type="button" id="profileGoogleSignInBtn" class="btn btn-gold" data-action="trigger-google-auth" style="width: 100%; font-weight: 800;">
          Continue with Google Account Sync
        </button>

        <div class="profile-reg-inner">
          <div class="flex-header-between" style="position: relative; z-index: 1;">
            <div>
              <div class="profile-reg-title">Direct Student Registration</div>
              <div class="profile-reg-subtitle">Requires ISCEB Admin Panel approval to unlock coursework progress &amp; certificates</div>
            </div>
            <div style="display: flex; align-items: center; gap: 10px;">
              <label for="profilePhotoInput" id="profilePhotoPreviewWrap" class="droplet-avatar-orb" title="Select profile photo">
                ${pendingStudentPhotoDataUrl ? `<img id="profilePhotoPreviewImg" src="${escapeHtml(pendingStudentPhotoDataUrl)}" alt="Profile Preview" style="width: 100%; height: 100%; object-fit: cover;" />` : `<span style="position: relative; z-index: 1;">PGD</span>`}
              </label>
              <label for="profilePhotoInput" class="droplet-photo-btn">Photo</label>
              <input type="file" id="profilePhotoInput" accept="image/*" style="display: none;" />
            </div>
          </div>

          <form id="studentRegisterForm" style="display: grid; gap: 11px; position: relative; z-index: 1;">
            <input type="text" id="regStudentName" class="input droplet-input" placeholder="Full Name (printed on diploma)" required />
            <input type="email" id="regStudentEmail" class="input droplet-input" placeholder="Registered Email Address" required />
            <input type="tel" id="regStudentMobile" class="input droplet-input" placeholder="Mobile Number (optional)" />
            <input type="text" id="regStudentOrg" class="input droplet-input" placeholder="Company / Organization (optional)" />
            <label class="droplet-field-label">
              Enrolled Course / PGD Program
              <input type="text" id="regStudentProgram" class="input droplet-input" value="${escapeHtml(GUEST_USER.enrolledProgram)}" required />
            </label>
            <button type="submit" class="droplet-submit-btn">
              Submit Registration for Admin Approval
            </button>
            <div style="font-size: 11px; color: #1E4976; text-align: center; line-height: 1.35;">
              Tip: Use <strong>Continue with Google Account Sync</strong> above so your registration appears instantly on the Admin PC &amp; all devices.
            </div>
          </form>
        </div>
      </div>
    `
    : `
      <div class="card card-navy">
        <div class="profile-hero-header">
          <div class="profile-hero-identity">
            ${
              isAdminUser()
                ? `<img src="${escapeHtml(user.photoUrl || (user.id === ADMIN_AMIRUL_ID ? "./admin-amirul.webp" : "./admin-nafiul.webp"))}" alt="${escapeHtml(user.fullName)}" class="portrait-avatar" style="width: 60px; height: 60px; object-fit: cover; object-position: center 20%; border: 2px solid var(--gold); flex-shrink: 0;" />`
                : `<label for="signedInStudentPhotoInput" title="${user.photoUrl ? "Change Profile Photo" : "Add Profile Photo"}" style="cursor: pointer; position: relative; flex-shrink: 0; display: inline-block;">
                    ${
                      user.photoUrl
                        ? `<img src="${escapeHtml(user.photoUrl)}" alt="${escapeHtml(user.fullName)}" class="portrait-avatar" style="width: 60px; height: 60px; object-fit: cover; object-position: center 20%; border: 2px solid var(--gold); display: block;" />`
                        : `<div style="width: 60px; height: 60px; border-radius: 50%; background: var(--gold); color: var(--navy-dark); display: grid; place-items: center; font-weight: 800; font-size: 19px;">${escapeHtml(user.fullName.split(" ").filter(Boolean).map((p) => p[0]).slice(0, 2).join("").toUpperCase())}</div>`
                    }
                    <span style="position: absolute; right: -2px; bottom: -2px; width: 22px; height: 22px; border-radius: 50%; background: var(--navy-dark); color: var(--gold); border: 1.5px solid var(--gold); display: grid; place-items: center; font-size: 11px; font-weight: 800; line-height: 1;" aria-hidden="true">+</span>
                  </label>
                  <input type="file" id="signedInStudentPhotoInput" accept="image/*" style="display: none;" />`
            }
            <div class="profile-hero-meta">
              <span class="badge ${isAdminUser() || isApprovedStudentUser(user) ? "badge-gold" : "badge-warn"}">${
                isAdminUser()
                  ? "VERIFIED ADMINISTRATOR"
                  : isApprovedStudentUser(user)
                  ? "APPROVED ISCEB STUDENT • ACTIVE"
                  : String(user.accountStatus || "").toUpperCase() === "SUSPENDED"
                  ? "ACCOUNT INACTIVE / NOT APPROVED"
                  : "PENDING ISCEB ADMIN APPROVAL"
              }</span>
              <h2 class="profile-hero-name">${escapeHtml(user.fullName)}</h2>
              <div class="profile-hero-line" style="color: #E2E8F0;">${escapeHtml(user.studentId || user.designation || "PGD Candidate")} • ${escapeHtml(user.organization || "ISCEB")}</div>
              <div class="profile-hero-line" style="font-size: 12px; color: #B0C2D6; margin-top: 2px;">${escapeHtml(user.email || "")}${user.mobileNumber ? ` • ${escapeHtml(user.mobileNumber)}` : ""}</div>
            </div>
          </div>
          <div class="profile-hero-actions">
            ${!isAdminUser() ? `<label for="signedInStudentPhotoInput" class="btn btn-outline btn-sm" style="cursor: pointer; background: rgba(212,175,55,0.16); color: #F4E2A3; border-color: rgba(212,175,55,0.45);">${user.photoUrl ? "Change Photo" : "Add Photo"}</label>` : ""}
            ${!isAdminUser() ? `<button type="button" class="btn btn-gold btn-sm" data-action="open-edit-student-modal">Edit Profile</button>` : ""}
            <button type="button" class="btn btn-outline btn-sm" data-action="${isAdminUser() ? "admin-logout" : "student-signout"}" style="background: rgba(255,255,255,0.1); color: #fff; border-color: rgba(255,255,255,0.3);">
              Sign Out
            </button>
          </div>
        </div>
        <div style="margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.16); font-size: 12px; color: #F4E2A3;">
          Program: ${escapeHtml(user.enrolledProgram || GUEST_USER.enrolledProgram)}
        </div>
        ${
          isPendingStudentApproval(user)
            ? `<div style="margin-top: 10px; padding: 10px 12px; border-radius: 10px; background: rgba(245,158,11,0.18); border: 1px solid rgba(245,158,11,0.55); font-size: 12px; color: #FEF3C7; line-height: 1.45;">
                <strong>Admin Approval Required:</strong> You are registered, but not yet listed as an approved ISCEB student. Class videos/PDFs are viewable, while progress, tasks, exams, Q&amp;A posting, and certificate generation stay locked until an ISCEB Admin approves you.
              </div>`
            : ""
        }
        ${
          !isAdminUser() && !cloudUser
            ? `<div style="margin-top: 8px; padding: 8px 10px; border-radius: 8px; background: rgba(255,255,255,0.08); font-size: 11.5px; color: #CBD5E1;">
                Saved on this device. Connect <strong>Google Cloud Auto-Sync</strong> below so your profile &amp; progress sync to Admin roster.
              </div>`
            : ""
        }
      </div>

      <div class="stats-grid" style="margin-bottom: 0;">
        <div class="stat-card">
          <div class="stat-label">Lessons Completed</div>
          <div class="stat-value">${stats.completedCount} / ${stats.totalClasses}</div>
          <div class="stat-sub">Part 1 &amp; Part 2</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Course Progress</div>
          <div class="stat-value">${stats.percent}%</div>
          <div class="stat-sub">${formatSeconds(stats.totalSeconds)} studied</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Exams Passed</div>
          <div class="stat-value">${stats.passedExamsCount} / ${state.exams.length}</div>
          <div class="stat-sub">Avg Score: ${stats.avgExam}%</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Certificates</div>
          <div class="stat-value">${hasCert && stats.certEligible ? "Issued" : stats.certEligible ? "Eligible" : "Locked"}</div>
          <div class="stat-sub">${hasCert && stats.certEligible ? escapeHtml(state.certificatesByUser[user.id].serial) : "PGD in SCM"}</div>
        </div>
      </div>
    `;

  return `
    <div class="profile-portal-stack">
      <div class="card">
        <div class="profile-action-row">
          <div style="display: flex; align-items: center; gap: 12px;">
            <img src="./isceb-logo.webp" alt="ISCEB" style="width: 48px; height: 36px; object-fit: contain; background: #fff; border-radius: 8px; padding: 2px; border: 1px solid var(--border);" />
            <div>
              <div style="font-weight: 800; color: var(--navy); font-size: 15px;">ISCEB • Institute of Supply Chain Excellence Bangladesh</div>
              <div style="font-size: 12px; color: var(--muted);">Student Learning, Diploma Credentialing &amp; Live Auto-Sync Portal</div>
            </div>
          </div>
          <span class="badge ${isAdminUser() ? "badge-navy" : isGuestUser(user) ? "badge-warn" : isPendingStudentApproval(user) ? "badge-warn" : "badge-ok"}">${isAdminUser() ? "Admin Mode" : isGuestUser(user) ? "Guest Preview" : isPendingStudentApproval(user) ? "Pending Approval" : "Approved Student"}</span>
        </div>
      </div>

      ${identitySection}

      <div class="card">
        <div class="profile-action-row">
          <div style="display: flex; align-items: center; gap: 12px; flex: 1 1 200px; min-width: 0;">
            <div class="profile-icon-box">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96z"/></svg>
            </div>
            <div style="min-width: 0;">
              <div style="font-weight: 800; color: var(--navy); font-size: 14.5px;">Google Cloud Auto-Sync</div>
              <div style="font-size: 12px; color: var(--muted);">
                ${cloudUser ? `Connected as ${escapeHtml(cloudUser.email)}` : "Sign in with Google for automatic live syllabus &amp; progress sync across phones"}
              </div>
            </div>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            ${
              cloudUser
                ? `<button type="button" class="btn btn-primary btn-sm" data-action="profile-sync-now">Sync Now</button>
                   <button type="button" class="btn btn-outline btn-sm" data-action="google-signout">Disconnect</button>`
                : `<button type="button" class="btn btn-primary btn-sm" data-action="trigger-google-auth">Sign in with Google</button>`
            }
          </div>
        </div>
      </div>

      <div class="card">
        <div class="profile-action-row">
          <div style="display: flex; align-items: center; gap: 12px; flex: 1 1 200px; min-width: 0;">
            <div class="profile-icon-box">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z"/></svg>
            </div>
            <div style="min-width: 0;">
              <div style="font-weight: 800; color: var(--navy); font-size: 14.5px;">Administrator Management Mode</div>
              <div style="font-size: 12px; color: var(--muted);">Protected with per-admin cryptographic authentication</div>
            </div>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            ${
              isAdminUser()
                ? `<button type="button" class="btn btn-primary btn-sm" data-nav="admin">Open Admin Panel</button>
                   <button type="button" class="btn btn-outline btn-sm" data-action="admin-logout">Logout</button>`
                : `<button type="button" class="btn btn-primary btn-sm" data-nav="admin">Login</button>`
            }
          </div>
        </div>
      </div>

      <div class="card">
        <div class="flex-header-between" style="margin-bottom: 10px;">
          <div style="display: flex; align-items: center; gap: 12px;">
            <div class="profile-icon-box" style="background: #FEF3C7; color: #92400E;">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M17 1H7c-1.1 0-2 .9-2 2v18c0 1.1.9 2 2 2h10c1.1 0 2-.9 2-2V3c0-1.1-.9-2-2-2zm0 18H7V5h10v14zm-4-7h2.5L12 16.5 8.5 12H11V8h2v4z"/></svg>
            </div>
            <div>
              <div style="font-weight: 800; color: var(--navy); font-size: 14.5px;">App Updates &amp; Online APK</div>
              <div style="font-size: 12px; color: var(--muted);">${escapeHtml(pwaVerText)} • APK ${escapeHtml(apkVersionLabel)}</div>
            </div>
          </div>
          <a href="${escapeHtml(apkPageUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm" style="white-space: nowrap;">
            Web Page
          </a>
        </div>

        <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px;">
          ${
            !isRunningStandalone()
              ? `<button type="button" class="btn btn-gold btn-sm" data-action="trigger-pwa-install">${deferredInstallPrompt ? "Install App (No Badge)" : "Install Guide"}</button>`
              : ""
          }
          <button type="button" class="btn btn-outline btn-sm" data-action="check-pwa-update-now">Auto-Update / Check Latest</button>
          <a href="${escapeHtml(apkUrl)}" download="ISCEB-latest.apk" class="btn btn-primary btn-sm">Download Latest APK</a>
          <button type="button" class="btn btn-outline btn-sm" data-action="export-workspace-json">Backup Workspace JSON</button>
          <label for="importWorkspaceJsonInput" class="btn btn-outline btn-sm" style="cursor: pointer;">Restore JSON Backup</label>
          <input type="file" id="importWorkspaceJsonInput" accept="application/json,.json" style="display: none;" />
        </div>
      </div>

      <div class="card">
        <div style="font-weight: 800; color: var(--navy); font-size: 14px; margin-bottom: 8px;">Quick Student Account Switcher</div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          ${[...customStudents, ...presetStudents]
            .map(
              (s) => `
                <button type="button" class="btn btn-sm ${!isAdminUser() && state.activeUserId === s.id ? "btn-gold" : "btn-outline"}" data-action="quick-switch-student" data-student-id="${escapeHtml(s.id)}">
                  ${escapeHtml(s.fullName)}
                </button>
              `
            )
            .join("")}
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--border);">
          <button type="button" class="btn btn-outline btn-sm" data-nav="directory">ISCEB Members (${state.members.length})</button>
          <button type="button" class="btn btn-outline btn-sm" data-nav="exams">Exams &amp; Assignments</button>
          <button type="button" class="btn btn-outline btn-sm" data-nav="learning">Diploma &amp; Certificate</button>
        </div>
      </div>

      <div class="card">
        <div class="flex-header-between" style="margin-bottom: 8px;">
          <div>
            <div style="font-weight: 800; color: var(--navy); font-size: 14px;">Privacy Policy &amp; Account Data</div>
            <div style="font-size: 12px; color: var(--muted);">Review our data practices or permanently delete your student account &amp; data</div>
          </div>
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <a href="../privacy.html" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">Privacy Policy</a>
          <a href="../delete-account.html" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">Account Deletion Guide</a>
          ${
            !isGuestUser() && !isAdminUser()
              ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete-student-account">Delete My Account &amp; Data</button>`
              : ""
          }
        </div>
      </div>
    </div>
  `;
}

function render() {
  updateChromeBadges();

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === state.currentView);
  });
  document.querySelectorAll("#mobileBottomNav .bottom-nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === state.currentView);
  });

  const titles = {
    dashboard: ["Executive SCM Dashboard", "Institute of Supply Chain Excellence Bangladesh (ISCEB) — Desktop Workspace"],
    courses: ["All 12 Modules & 48 Lectures", "Part 1: Basic Level (1–28) & Part 2: Advance Level (29–48)"],
    exams: ["Timed Examinations & Assignments", "Official Module Assessments, 100-Mark Final Exam & Capstone Study"],
    learning: ["My Learning & Official PGD Certificate", "Academic Readiness, Printable Executive Diploma & Serial Verification"],
    directory: ["ISCEB Leadership & Directory", "Founder, App Developer & Verified Faculty Members"],
    about: ["About ISCEB", "Who We Are, Mission, Vision, Core Values, Focus Areas & Contact"],
    notices: ["Notice Board", "Official ISCEB Circulars, Announcements & Uploaded Files"],
    discussions: ["Discussion Box", "Open Student Q&A, Peer Answers & Topic Discussions"],
    profile: ["Student Profile & Credentialing", "Direct Registration, Google Cloud Sync & Online APK Updates"],
    admin: ["Admin Governance & Cloud Publishing", "Live Curriculum OTA Sync & APK Release Metadata"]
  };
  const [t, sub] = titles[state.currentView] || titles.dashboard;
  document.getElementById("pageTitle").textContent = t;
  document.getElementById("pageSubtitle").textContent = sub;

  const container = document.getElementById("mainContent");
  if (state.currentView === "courses") container.innerHTML = renderCourses();
  else if (state.currentView === "exams") container.innerHTML = renderExams();
  else if (state.currentView === "notices") container.innerHTML = renderNoticeBoard();
  else if (state.currentView === "discussions") container.innerHTML = renderDiscussionBox();
  else if (state.currentView === "learning") container.innerHTML = renderLearning();
  else if (state.currentView === "directory") container.innerHTML = renderDirectory();
  else if (state.currentView === "about") container.innerHTML = renderAboutIsceb();
  else if (state.currentView === "profile") container.innerHTML = renderProfile();
  else if (state.currentView === "admin") container.innerHTML = renderAdmin();
  else container.innerHTML = renderDashboard();

  const currentViewKey = `${state.currentView}:${state.currentView === "courses" && courseDetailOpen ? state.selectedClassId : ""}`;
  if (currentViewKey !== lastRenderedViewKey) {
    lastRenderedViewKey = currentViewKey;
    resetViewportScrollTop();
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(resetViewportScrollTop);
    }
  }
}

function openAdminStudentProgressModal(uidKey, studentName) {
  const cloudProg = cloudProgressByStudentUid.get(uidKey) || [];
  const localMap = !cloudProg.length ? (state.progressByUser[uidKey] || {}) : {};
  const progRows = cloudProg.length
    ? cloudProg
    : Object.entries(localMap).map(([cid, p]) => ({
        classId: cid,
        status: p.completed ? "COMPLETED" : "IN_PROGRESS",
        activeLearningSeconds: Number(p.activeSeconds || 0),
        idleExcludedSeconds: Number(p.idleExcludedSeconds || 0),
        visitedPdfPages: p.visitedPdfPages || [],
        totalPdfPages: Number(p.totalPdfPages || 0),
        maxPlaybackPercent: Number(p.maxPlaybackPercent || 0),
        quizScore: p.quizScore,
        quizPassed: Boolean(p.quizPassed),
        lastActiveTimeMs: Number(p.lastActiveTimeMs || 0)
      }));
  const examRows = cloudProg.length || cloudExamAttemptsByStudentUid.has(uidKey)
    ? (cloudExamAttemptsByStudentUid.get(uidKey) || [])
    : (state.examAttemptsByUser[uidKey] || []);

  const totalActive = progRows.reduce((s, r) => s + Number(r.activeLearningSeconds || 0), 0);
  const totalIdle = progRows.reduce((s, r) => s + Number(r.idleExcludedSeconds || 0), 0);
  const completedCount = progRows.filter((r) => r.status === "COMPLETED").length;
  const quizPassedCount = progRows.filter((r) => r.quizPassed).length;

  const sortedLectures = progRows
    .filter((r) => Number(r.activeLearningSeconds || 0) > 0 || Number(r.idleExcludedSeconds || 0) > 0 || r.status === "COMPLETED" || r.quizScore !== null || (r.visitedPdfPages || []).length > 0 || Number(r.maxPlaybackPercent || 0) > 0)
    .sort((a, b) => Number(b.lastActiveTimeMs || 0) - Number(a.lastActiveTimeMs || 0));

  const lectureRowsHtml = sortedLectures.length
    ? sortedLectures
        .map((r) => {
          const cls = state.classes.find((c) => c.id === r.classId);
          const label = cls ? `Lecture ${cls.lectureCode}: ${cls.title}` : r.classId;
          const seenPages = Array.isArray(r.visitedPdfPages) ? r.visitedPdfPages.length : 0;
          const totalPages = Number(r.totalPdfPages || 0);
          const mediaInfo = [];
          if (totalPages > 0 || seenPages > 0) mediaInfo.push(`PDF ${seenPages}${totalPages ? `/${totalPages}` : ""} pages`);
          if (Number(r.maxPlaybackPercent || 0) > 0) mediaInfo.push(`Media ${Math.round(Number(r.maxPlaybackPercent))}%`);
          if (r.quizScore !== null && r.quizScore !== undefined) mediaInfo.push(`Quiz ${r.quizScore}%${r.quizPassed ? " ✓" : ""}`);
          return `<div style="padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; background: #fff; display: grid; gap: 4px;">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
              <strong style="font-size: 13px; color: var(--navy);">${escapeHtml(label)}</strong>
              <span class="badge ${r.status === "COMPLETED" ? "badge-ok" : "badge-warn"}">${escapeHtml(r.status || "IN_PROGRESS")}</span>
            </div>
            <div style="font-size: 12px; color: #334155;">
              Active Study: <strong>${formatSeconds(r.activeLearningSeconds)}</strong>${Number(r.idleExcludedSeconds || 0) > 0 ? ` • <span style="color:#B45309;">Idle Ignored: ${formatSeconds(r.idleExcludedSeconds)}</span>` : ""}
            </div>
            ${mediaInfo.length ? `<div style="font-size: 11.5px; color: var(--muted);">${escapeHtml(mediaInfo.join(" • "))}</div>` : ""}
          </div>`;
        })
        .join("")
    : `<div style="padding: 12px; border: 1px dashed var(--border); border-radius: 10px; font-size: 12.5px; color: var(--muted);">No lecture study logs recorded yet for this student.</div>`;

  const examRowsHtml = examRows.length
    ? examRows
        .slice()
        .sort((a, b) => Number(b.submittedTimeMs || b.timestamp || 0) - Number(a.submittedTimeMs || a.timestamp || 0))
        .map((a) => {
          const ex = state.exams.find((e) => e.id === a.examId);
          const passed = Boolean(a.isPassed || a.passed);
          const score = a.scoreMarks ?? a.scoredMarks ?? 0;
          const total = a.totalMarks ?? 0;
          return `<div style="padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; background: #fff; display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
            <div>
              <strong style="font-size: 13px; color: var(--navy);">${escapeHtml(ex?.title || a.examId)}</strong>
              <div style="font-size: 11.5px; color: var(--muted);">Score: ${score}/${total} (${a.percentage || 0}%)${a.isAutoSubmittedOnTimeout ? " • Auto-submitted on Time Up" : ""}</div>
            </div>
            <span class="badge ${passed ? "badge-ok" : "badge-err"}">${passed ? "PASSED" : "FAILED"}</span>
          </div>`;
        })
        .join("")
    : `<div style="padding: 12px; border: 1px dashed var(--border); border-radius: 10px; font-size: 12.5px; color: var(--muted);">No exams submitted yet.</div>`;

  openModal(
    `Learning Report — ${studentName || "Student"}`,
    `<div style="display: grid; gap: 14px;">
      <div class="stats-grid">
        <div class="stat-card"><div class="stat-label">Completed</div><div class="stat-value">${completedCount}/${state.classes.length || 48}</div></div>
        <div class="stat-card"><div class="stat-label">Active Study</div><div class="stat-value" style="font-size:18px;">${formatSeconds(totalActive)}</div></div>
        <div class="stat-card"><div class="stat-label">Idle Ignored</div><div class="stat-value" style="font-size:18px; color:#B45309;">${formatSeconds(totalIdle)}</div></div>
        <div class="stat-card"><div class="stat-label">Quizzes Passed</div><div class="stat-value">${quizPassedCount}</div></div>
      </div>
      <div>
        <h4 style="margin: 0 0 8px; color: var(--navy);">Lecture Study &amp; Anti-Cheat Engagement</h4>
        <div style="display: grid; gap: 8px; max-height: 280px; overflow-y: auto;">${lectureRowsHtml}</div>
      </div>
      <div>
        <h4 style="margin: 0 0 8px; color: var(--navy);">Examination Submissions</h4>
        <div style="display: grid; gap: 8px;">${examRowsHtml}</div>
      </div>
    </div>`
  );
}

function openExamModal(examId) {
  if (!canActiveUserRecordActivity()) {
    showToast(getActivityBlockedMessage("timed exams"), true);
    return;
  }
  const exam = state.exams.find((e) => e.id === examId);
  if (!exam) return;
  if (isExamExpired(exam) && !isAdminUser()) {
    showToast(`Examination window closed on ${formatDeadlineLabel(exam.openUntilMs)} (Time Up).`, true);
    return;
  }
  const durationSec = Math.max(60, Number(exam.durationMinutes || 20) * 60);
  const cutoffSec = exam.openUntilMs
    ? Math.max(10, Math.floor((Number(exam.openUntilMs) - Date.now()) / 1000))
    : durationSec;
  let remainingSec = Math.min(durationSec, cutoffSec);
  examModalSession = { exam, remainingSec, startTimeMs: Date.now() };

  const m0 = Math.floor(remainingSec / 60);
  const s0 = String(remainingSec % 60).padStart(2, "0");

  const html = `
    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; background: var(--navy); color: #fff; padding: 10px 14px; border-radius: 10px; margin-bottom: 14px;">
      <span>${(exam.questions || []).length} Questions • ${exam.totalMarks} Total Marks • Auto-submits at 00:00</span>
      <strong id="examTimerBadge" style="color: ${remainingSec <= 60 ? "#FCA5A5" : "var(--gold)"}; font-family: monospace;">Time Left: ${m0}:${s0}</strong>
    </div>
    <form id="activeExamForm">
      ${(exam.questions || [])
        .map(
          (q, idx) => `
        <div style="margin-bottom: 14px; padding-bottom: 10px; border-bottom: 1px solid var(--border);">
          <div style="font-weight: 700; color: var(--navy); margin-bottom: 6px;">${idx + 1}. ${escapeHtml(q.question)} (${q.marks} Marks)</div>
          ${(q.options || [])
            .map(
              (opt, oIdx) => `
            <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px; font-size: 13.5px; cursor: pointer;">
              <input type="radio" name="eq_${idx}" value="${oIdx}" />
              <span>${escapeHtml(opt)}</span>
            </label>
          `
            )
            .join("")}
        </div>
      `
        )
        .join("")}
      <button type="submit" class="btn btn-gold" style="width: 100%;">Submit Examination</button>
    </form>
  `;
  openModal(exam.title, html);

  examCountdownInterval = setInterval(() => {
    remainingSec -= 1;
    const badge = document.getElementById("examTimerBadge");
    if (badge) {
      const m = Math.floor(Math.max(0, remainingSec) / 60);
      const s = String(Math.max(0, remainingSec) % 60).padStart(2, "0");
      badge.textContent = `Time Left: ${m}:${s}`;
      if (remainingSec <= 60) {
        badge.style.color = "#FCA5A5";
      }
    }
    if (remainingSec <= 0) {
      submitActiveExam(true);
    }
  }, 1000);
}

function submitActiveExam(isAutoTimeout = false) {
  if (!examModalSession) return;
  if (!canActiveUserRecordActivity()) {
    closeModal();
    showToast(getActivityBlockedMessage("submitting timed exams"), true);
    return;
  }
  const { exam, startTimeMs } = examModalSession;
  const form = document.getElementById("activeExamForm");
  let scored = 0;
  const studentAnswers = {};
  (exam.questions || []).forEach((q, idx) => {
    const selected = form?.querySelector(`input[name="eq_${idx}"]:checked`)?.value;
    studentAnswers[String(idx)] = selected !== undefined ? Number(selected) : -1;
    if (selected !== undefined && Number(selected) === Number(q.correctOptionIndex)) {
      scored += Number(q.marks || 0);
    }
  });
  const totalMarks = Number(exam.totalMarks || 0) || (exam.questions || []).reduce((s, q) => s + Number(q.marks || 0), 0) || 1;
  const pct = totalMarks > 0 ? Math.round((scored / totalMarks) * 100) : 0;
  const passed = pct >= (exam.passingPercentage || 60);
  const uid = getActiveUser().id;
  if (!state.examAttemptsByUser[uid]) state.examAttemptsByUser[uid] = [];
  const attemptRecord = {
    examId: exam.id,
    moduleId: exam.moduleId || "mod-1",
    studentAnswers,
    scoredMarks: scored,
    totalMarks,
    percentage: pct,
    passed,
    startTimeMs: startTimeMs || Date.now(),
    isAutoSubmittedOnTimeout: Boolean(isAutoTimeout),
    timestamp: Date.now()
  };
  state.examAttemptsByUser[uid].push(attemptRecord);
  saveState();
  syncExamAttemptToFirestore(attemptRecord);
  closeModal();
  const prefix = isAutoTimeout ? "Time Up! Exam auto-submitted" : "Exam submitted";
  showToast(`${prefix}: ${scored}/${totalMarks} (${pct}%) — ${passed ? "PASSED" : "Try Again"}`, !passed);
  render();
}

async function runAppUpdateCheck() {
  showToast("Checking GitHub Pages for latest ISCEB app update...");
  await fetchVersionJson();
  let swTriggeredUpdate = false;
  if ("serviceWorker" in navigator) {
    try {
      const reg = window.__iscebSwRegistration || (await navigator.serviceWorker.getRegistration("./"));
      if (reg) {
        await reg.update();
        if (reg.waiting) {
          swTriggeredUpdate = true;
          reg.waiting.postMessage({ type: "SKIP_WAITING" });
          showToast("New ISCEB update ready — applying update now...");
          return;
        }
        if (reg.installing) {
          swTriggeredUpdate = true;
          showToast("Downloading latest ISCEB update...");
          await new Promise((resolve) => {
            const worker = reg.installing;
            const timer = setTimeout(resolve, 6000);
            worker.addEventListener("statechange", () => {
              if (worker.state === "installed" || worker.state === "redundant") {
                clearTimeout(timer);
                resolve();
              }
            });
          });
          if (reg.waiting) {
            reg.waiting.postMessage({ type: "SKIP_WAITING" });
            showToast("Applying new ISCEB update...");
            return;
          }
        }
      }
    } catch (_) {}
  }

  const verRes = await fetch(`./pwa-version.json?t=${Date.now()}`, { cache: "no-store" }).catch(() => null);
  if (verRes && verRes.ok) {
    const info = await verRes.json().catch(() => null);
    if (info && info.buildId) {
      const prevBuild = localStorage.getItem("isceb_pwa_build_id");
      pwaBuildInfo = info;
      localStorage.setItem("isceb_pwa_build_id", info.buildId);
      if ((prevBuild && prevBuild !== info.buildId) || swTriggeredUpdate) {
        if ("caches" in window) {
          try {
            const keys = await caches.keys();
            await Promise.all(keys.filter((k) => k.startsWith("isceb-")).map((k) => caches.delete(k)));
          } catch (_) {}
        }
        showToast(`Applying ISCEB Build ${info.buildId}...`);
        setTimeout(() => window.location.reload(), 350);
        return;
      }
      showToast(`ISCEB Live PWA is up to date (Build ${info.buildId}).`);
      render();
      return;
    }
  }
  showToast("ISCEB Live PWA update check completed.");
}

function resizePhotoFileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 200;
        const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        let out = canvas.toDataURL("image/jpeg", 0.8);
        for (const q of [0.65, 0.5, 0.35]) {
          if (out.length <= 75000) break;
          out = canvas.toDataURL("image/jpeg", q);
        }
        resolve(out);
      };
      img.onerror = () => resolve(String(reader.result || ""));
      img.src = String(reader.result || "");
    };
    reader.onerror = () => reject(new Error("Could not read image"));
    reader.readAsDataURL(file);
  });
}

function setupListeners() {
  ["pointerdown", "touchstart", "keydown", "scroll", "wheel"].forEach((evt) => {
    window.addEventListener(evt, noteStudentInteraction, { passive: true });
  });
  window.addEventListener("pagehide", () => {
    autoLogoutAdminOnExit();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      autoLogoutAdminOnExit("Admin session ended automatically on return.");
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (verifiedAdminSessionId && !isUploadingAdminMedia) {
        adminHiddenAtMs = Date.now();
      }
      if (activeNewTabMediaSession) {
        activeNewTabMediaSession.didLeaveTab = true;
      }
      return;
    }
    if (!document.hidden) {
      if (
        verifiedAdminSessionId &&
        adminHiddenAtMs > 0 &&
        !isUploadingAdminMedia &&
        Date.now() - adminHiddenAtMs >= ADMIN_BACKGROUND_AUTO_LOGOUT_MS
      ) {
        autoLogoutAdminOnExit("Admin Panel auto-logged out for security.");
      }
      adminHiddenAtMs = 0;
      noteStudentInteraction();
      if (typeof activeMediaEngagementFlushFn === "function") {
        activeMediaEngagementFlushFn(true);
      }
      if (activeNewTabMediaSession) {
        const awaySec = Math.round((Date.now() - Number(activeNewTabMediaSession.startedAtMs || 0)) / 1000);
        activeNewTabMediaSession = null;
        if (awaySec >= 8 && activeMediaEngagementClassId) {
          showToast(`External PDF reading (${formatSeconds(awaySec)}) counted as Active Study!`);
        }
      }
      if (activeMediaEngagementClassId) {
        refreshModalEngagementLabel(activeMediaEngagementClassId);
      }
    }
  });

  const select = document.getElementById("accountSwitcher");
  syncAccountSwitcherOptions();
  select?.addEventListener("change", (e) => {
    const picked = e.target.value;
    const validIds = [GUEST_USER.id, ...getAllSelectableStudents().map((u) => u.id)];
    if (!validIds.includes(picked)) return;
    if (isAdminUser()) {
      desktopAdminAuth.clearSession();
      verifiedAdminSessionId = null;
      clearSensitiveAdminNotices();
    }
    state.activeUserId = picked;
    saveState();
    render();
  });

  const sidebarEl = document.getElementById("appSidebar");
  const drawerBackdropEl = document.getElementById("drawerBackdrop");
  const openMobileDrawer = () => {
    sidebarEl?.classList.add("drawer-open");
    drawerBackdropEl?.classList.add("open");
  };
  const closeMobileDrawer = () => {
    sidebarEl?.classList.remove("drawer-open");
    drawerBackdropEl?.classList.remove("open");
  };

  document.getElementById("mobileMenuToggleBtn")?.addEventListener("click", () => {
    if (sidebarEl?.classList.contains("drawer-open")) closeMobileDrawer();
    else openMobileDrawer();
  });
  drawerBackdropEl?.addEventListener("click", closeMobileDrawer);

  document.getElementById("navList").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-view]");
    if (!btn) return;
    state.currentView = btn.dataset.view;
    if (btn.dataset.view === "courses") courseDetailOpen = false;
    saveState();
    closeMobileDrawer();
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  });

  document.getElementById("mobileBottomNav")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-view]");
    if (!btn) return;
    state.currentView = btn.dataset.view;
    if (btn.dataset.view === "courses") courseDetailOpen = false;
    saveState();
    closeMobileDrawer();
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  });

  window.addEventListener("popstate", () => {
    if (state.currentView === "courses" && courseDetailOpen) {
      courseDetailOpen = false;
      render();
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  });

  document.getElementById("mobileVerifyBtn")?.addEventListener("click", () => {
    state.currentView = "learning";
    saveState();
    closeMobileDrawer();
    render();
    setTimeout(() => {
      const inp = document.getElementById("verifyCertInput");
      if (inp) {
        inp.scrollIntoView({ behavior: "smooth", block: "center" });
        inp.focus();
      }
    }, 60);
  });

  document.getElementById("mobileCloudSyncBtn")?.addEventListener("click", () => {
    if (cloudUser) syncFromCloudFirestore(false);
    else signInWithGoogleCloud();
  });

  document.getElementById("mobileAdminLoginPill")?.addEventListener("click", () => {
    state.currentView = "admin";
    saveState();
    closeMobileDrawer();
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  });

  document.getElementById("androidApkPortalLink")?.addEventListener("click", () => {
    closeMobileDrawer();
  });

  document.getElementById("modalCloseBtn").addEventListener("click", closeModal);
  document.getElementById("syncNowBtn").addEventListener("click", () => syncFromCloudFirestore(false));
  document.getElementById("googleSignInBtn").addEventListener("click", signInWithGoogleCloud);

  const triggerResumeSync = () => {
    const now = Date.now();
    if (now - lastAutoResumeSyncMs < 8000) return;
    lastAutoResumeSyncMs = now;
    if (cloudUser) {
      syncFromCloudFirestore(true);
    }
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") triggerResumeSync();
  });
  window.addEventListener("online", triggerResumeSync);

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    const btn = document.getElementById("installPwaBtn");
    if (btn) btn.style.display = "inline-flex";
    render();
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    try { localStorage.setItem("isceb_pwa_installed", "1"); } catch (_) {}
    const btn = document.getElementById("installPwaBtn");
    if (btn) btn.style.display = "none";
    showToast("ISCEB App installed! Future GitHub updates will auto-sync silently.");
    recordAppInstallToFirestore().then(() => fetchAppInstallStatsFromFirestore(false)).catch(() => {});
    render();
  });

  document.getElementById("installPwaBtn").addEventListener("click", triggerPwaInstall);

  const checkPwaUpdateBtn = document.getElementById("checkPwaUpdateBtn");
  if (checkPwaUpdateBtn) {
    checkPwaUpdateBtn.addEventListener("click", runAppUpdateCheck);
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", (event) => {
      if (event.data && event.data.type === "ISCEB_PWA_UPDATED") {
        const statusEl = document.getElementById("sidebarPwaStatus");
        if (statusEl && event.data.buildId && event.data.buildId !== "__ISCEB_SW_BUILD__") {
          statusEl.textContent = `PWA Build: ${event.data.buildId}`;
        }
      }
    });
  }

  document.getElementById("mainContent").addEventListener("click", (e) => {
    const navTarget = e.target.closest("[data-nav]");
    if (navTarget) {
      state.currentView = navTarget.dataset.nav;
      if (navTarget.dataset.nav === "courses") courseDetailOpen = false;
      saveState();
      render();
      resetViewportScrollTop();
      return;
    }

    const partBtn = e.target.closest("[data-part]");
    if (partBtn) {
      state.partFilter = partBtn.dataset.part;
      saveState();
      render();
      return;
    }

    const actBtn = e.target.closest("[data-action]");
    if (!actBtn) return;
    const action = actBtn.dataset.action;

    if (action === "continue-class") {
      const targetId = actBtn.dataset.classId;
      if (isClassLockedForGuest(targetId)) {
        showToast("Guest Preview includes only the first 3 demo classes. Sign in or register on Profile to unlock all classes.", true);
        return;
      }
      state.selectedClassId = targetId;
      state.currentView = "courses";
      courseDetailOpen = true;
      try { window.history.pushState({ iscebClass: state.selectedClassId }, ""); } catch (_) {}
      saveState();
      render();
      window.scrollTo({ top: 0, behavior: "instant" });
    } else if (action === "select-class") {
      const targetId = actBtn.dataset.classId;
      if (isClassLockedForGuest(targetId)) {
        showToast("Guest Preview includes only the first 3 demo classes. Sign in or register on Profile to unlock all classes.", true);
        return;
      }
      state.selectedClassId = targetId;
      courseDetailOpen = true;
      try { window.history.pushState({ iscebClass: state.selectedClassId }, ""); } catch (_) {}
      saveState();
      render();
      window.scrollTo({ top: 0, behavior: "instant" });
    } else if (action === "back-to-modules") {
      courseDetailOpen = false;
      render();
      window.scrollTo({ top: 0, behavior: "instant" });
    } else if (action === "open-personal-attachment") {
      const cid = actBtn.dataset.classId;
      const attId = actBtn.dataset.attId;
      const att = (getClassProgress(cid).localAttachments || []).find((a) => a.id === attId);
      if (att) {
        openSyncedCloudMedia(
          {
            id: att.id,
            title: att.name,
            fileName: att.name,
            fileSizeBytes: att.size,
            fileSizeFormatted: formatBytes(att.size),
            type: String(att.name || "").toLowerCase().endsWith(".pdf") ? "PDF" : "DOCUMENT"
          },
          { classId: cid }
        );
      }
    } else if (action === "promote-personal-attachment-to-cloud") {
      promotePersonalAttachmentToCloud(actBtn.dataset.classId, actBtn.dataset.attId);
    } else if (action === "signin-and-open-pending-media") {
      closeModal();
      signInWithGoogleCloud();
    } else if (action === "refresh-install-stats") {
      if (!cloudUser) {
        signInWithGoogleCloud();
      } else {
        recordAppInstallToFirestore().then(() => fetchAppInstallStatsFromFirestore(true));
      }
    } else if (action === "sync-local-media-to-cloud") {
      syncPendingLocalClassMediaToCloud(actBtn.dataset.classId);
    } else if (action === "toggle-complete-class") {
      if (!canActiveUserRecordActivity()) {
        showToast(getActivityBlockedMessage("recording class completion"), true);
        return;
      }
      const cid = actBtn.dataset.classId;
      const cls = state.classes.find((c) => c.id === cid);
      const cur = getClassProgress(cid);
      if (!cur.completed && !isAdminUser() && cls) {
        const ver = getLectureVerificationStatus(cls, cur);
        if (!ver.readyToComplete) {
          const missing = [];
          if (!ver.materialOk) missing.push(ver.materialLabel);
          if (!ver.quizOk) missing.push("Pass Lesson Mastery Check (2 Questions)");
          showToast(`Complete verification first: ${missing.join(" + ")}`, true);
          return;
        }
      }
      const nextCompleted = !cur.completed;
      updateClassProgress(cid, {
        completed: nextCompleted,
        completionTimestamp: nextCompleted ? Date.now() : null
      });
      syncStudentClassProgressToFirestore(cid);
      showToast(nextCompleted ? "Lecture verified & marked complete!" : "Completion status cleared.");
      render();
    } else if (action === "toggle-study-timer") {
      if (!canActiveUserRecordActivity()) {
        showToast(getActivityBlockedMessage("study progress tracking"), true);
        return;
      }
      const cid = actBtn.dataset.classId;
      if (activeTimerInterval && activeTimerInterval._classId === cid) {
        clearInterval(activeTimerInterval);
        activeTimerInterval = null;
        syncStudentClassProgressToFirestore(cid);
        showToast("Study timer paused & synced.");
        render();
      } else {
        if (activeTimerInterval) clearInterval(activeTimerInterval);
        noteStudentInteraction();
        let lastStudyTickMs = Date.now();
        let ticksSinceSync = 0;
        activeTimerInterval = setInterval(() => {
          const now = Date.now();
          const rawDeltaSec = Math.floor((now - lastStudyTickMs) / 1000);
          if (rawDeltaSec <= 0) return;
          lastStudyTickMs += rawDeltaSec * 1000;
          const deltaSec = Math.min(1800, Math.max(1, rawDeltaSec));

          // Avoid double-counting if modal media engagement session is already ticking for this same class
          const modalAlreadyCounting = activeMediaEngagementClassId === cid && Boolean(activeMediaEngagementTimer);
          const activeNow = isUserActivelyStudyingNow(false, cid);
          if (!modalAlreadyCounting) {
            const cur = getClassProgress(cid);
            if (activeNow) {
              updateClassProgress(cid, { activeSeconds: Number(cur.activeSeconds || 0) + deltaSec });
            } else {
              updateClassProgress(cid, { idleExcludedSeconds: Number(cur.idleExcludedSeconds || 0) + deltaSec });
            }
          }
          const latest = getClassProgress(cid);
          const clsObj = state.classes.find((c) => c.id === cid);
          const lbl = document.getElementById("lectureStudyLoggedLabel");
          if (lbl && clsObj) {
            const idleStr = latest.idleExcludedSeconds > 0 ? ` • Idle Ignored: ${formatSeconds(latest.idleExcludedSeconds)}` : "";
            lbl.textContent = `Duration: ${clsObj.durationMinutes} mins • Study Logged: ${formatSeconds(latest.activeSeconds)}${!activeNow ? " (Paused — Idle)" : ""}${idleStr}`;
          }
          const pill = document.getElementById("lectureVerStudyPill");
          if (pill) {
            pill.textContent = `Active Study: ${formatSeconds(latest.activeSeconds)}${latest.idleExcludedSeconds ? ` (${formatSeconds(latest.idleExcludedSeconds)} idle ignored)` : ""}`;
          }
          ticksSinceSync += deltaSec;
          if (ticksSinceSync >= 15) {
            ticksSinceSync = 0;
            syncStudentClassProgressToFirestore(cid);
          }
        }, 1000);
        activeTimerInterval._classId = cid;
        showToast("Anti-idle study timer started (pauses after 45s inactivity).");
        render();
      }
    } else if (action === "save-notes") {
      if (!canActiveUserRecordActivity()) {
        showToast(getActivityBlockedMessage("saving study notes"), true);
        return;
      }
      const cid = actBtn.dataset.classId;
      const notes = document.getElementById("lectureNotesBox")?.value || "";
      updateClassProgress(cid, { localNotes: notes });
      showToast("Lecture study notes saved locally on PC.");
    } else if (action === "start-exam") {
      openExamModal(actBtn.dataset.examId);
    } else if (action === "admin-create-exam") {
      openAdminExamBuilderModal("");
    } else if (action === "admin-edit-exam") {
      openAdminExamBuilderModal(actBtn.dataset.examId);
    } else if (action === "admin-delete-exam") {
      if (!isAdminUser()) return;
      const exId = actBtn.dataset.examId;
      const target = state.exams.find((x) => x.id === exId);
      state.exams = state.exams.filter((x) => x.id !== exId);
      syncAssessmentsToCloudIfConnected(`Deleted exam: ${target?.title || exId}`);
    } else if (action === "admin-create-assignment") {
      openAdminAssignmentBuilderModal("");
    } else if (action === "admin-edit-assignment") {
      openAdminAssignmentBuilderModal(actBtn.dataset.asgId);
    } else if (action === "admin-delete-assignment") {
      if (!isAdminUser()) return;
      const asgId = actBtn.dataset.asgId;
      const target = state.assignments.find((x) => x.id === asgId);
      state.assignments = state.assignments.filter((x) => x.id !== asgId);
      syncAssessmentsToCloudIfConnected(`Deleted assignment: ${target?.title || asgId}`);
    } else if (action === "admin-publish-assessments-now") {
      if (!isAdminUser()) return;
      if (!cloudUser) {
        signInWithGoogleCloud();
      } else {
        pushCurriculumToFirestore({
          versionTag: state.manifest.versionTag || "v1.6.0",
          versionCode: Number(state.manifest.versionCode || 106) + 1,
          releaseNotes: "Published live exams, MCQ questions & deadlined assignments",
          announcement: state.manifest.announcement || "",
          apkVersionName: state.manifest.latestApkVersionName || "1.6",
          apkVersionCode: state.manifest.latestApkVersionCode || 7,
          apkUrl: state.manifest.apkDownloadUrl || FIREBASE_CONFIG.apkDownloadUrl,
          skipPendingSync: true
        });
      }
    } else if (action === "open-assignment") {
      if (!canActiveUserRecordActivity()) {
        showToast(getActivityBlockedMessage("assignments"), true);
        return;
      }
      const asg = state.assignments.find((a) => a.id === actBtn.dataset.asgId);
      if (!asg) return;
      const uid = getActiveUser().id;
      const prev = state.assignmentSubmissionsByUser[uid]?.[asg.id]?.text || "";
      const expired = isAssignmentExpired(asg);
      const deadlineBanner = asg.dueDateMs
        ? `<div style="margin-bottom: 10px; padding: 8px 12px; border-radius: 8px; font-size: 12.5px; font-weight: 700; background: ${expired ? "#FEE2E2" : "#FFFBEB"}; color: ${expired ? "#991B1B" : "#92400E"}; border: 1px solid ${expired ? "#FCA5A5" : "#FCD34D"};">
            ${expired ? `Time Up • Submissions closed on ${escapeHtml(formatDeadlineLabel(asg.dueDateMs))}` : `Submission Deadline: ${escapeHtml(formatDeadlineLabel(asg.dueDateMs))} (${escapeHtml(formatRemainingDeadlineBadge(asg.dueDateMs))})`}
          </div>`
        : "";
      openModal(
        asg.title,
        `${deadlineBanner}
         <p style="font-size: 13px; color: var(--navy); font-weight: 600;">${escapeHtml(asg.topicDescription)}</p>
         ${asg.instructions ? `<p style="font-size: 12px; color: var(--muted);">${escapeHtml(asg.instructions)}</p>` : ""}
         ${asg.referenceUrl ? `<p style="font-size: 12px;"><a href="${escapeHtml(asg.referenceUrl)}" target="_blank" rel="noopener noreferrer" style="color: var(--navy); font-weight: 700;">Download / Open Reference Sheet &rsaquo;</a></p>` : ""}
         <form id="submitAssignmentForm" data-asg-id="${escapeHtml(asg.id)}">
           <textarea id="asgSubmissionText" class="textarea" rows="6" placeholder="Write or paste your executive SCM analysis (${asg.maxMarks} Marks)..." ${expired ? "disabled" : ""}>${escapeHtml(prev)}</textarea>
           <button type="submit" class="btn btn-primary" style="margin-top: 12px; width: 100%;" ${expired ? "disabled" : ""}>
             ${expired ? "Submissions Closed (Time Up)" : "Submit Assignment"}
           </button>
         </form>`
      );
    } else if (action === "grade-assignment") {
      const asg = state.assignments.find((a) => a.id === actBtn.dataset.asgId);
      if (!asg) return;
      openModal(
        `Grade: ${asg.title}`,
        `<form id="gradeAssignmentForm" data-asg-id="${escapeHtml(asg.id)}">
           <label style="font-size: 12.5px; font-weight: 700;">Award Marks (Max ${asg.maxMarks})
             <input type="number" id="asgGradeValue" class="input" min="0" max="${asg.maxMarks}" value="${asg.maxMarks}" required />
           </label>
           <button type="submit" class="btn btn-gold" style="margin-top: 12px; width: 100%;">Save Grade</button>
         </form>`
      );
    } else if (action === "issue-certificate") {
      if (state.settings.certificatesEnabled === false) {
        showToast("Official certificate generation is currently disabled by Administrator.", true);
        return;
      }
      const stats = getOverallStats();
      if (!stats.certEligible) {
        showToast(`Certificate locked: ${stats.certMissingReasons.join(" • ")}`, true);
        return;
      }
      demoCertificateActive = false;
      const user = getActiveUser();
      const serial = `ISCEB-PGD-2026-${String(1000 + Math.floor(Math.random() * 8999))}`;
      const newCert = normalizeCertificateRecord({
        recipientName: user.fullName,
        studentName: user.fullName,
        studentId: user.studentId || "",
        studentCode: user.studentId || "",
        studentUid: cloudUser?.uid || user.id,
        serial,
        certificateId: serial,
        issuedDate: new Date().toISOString().slice(0, 10),
        issueTimestamp: Date.now(),
        completedClassesCount: stats.completedCount,
        totalRequiredClasses: stats.totalClasses,
        status: "PENDING_SIGNATURES",
        ceoSigned: false,
        founderSigned: false,
        ceoSignedBy: "",
        founderSignedBy: "",
        ceoSignedAtMs: 0,
        founderSignedAtMs: 0
      });
      state.certificatesByUser[user.id] = newCert;
      saveState();
      pushCertificateToFirestore(newCert).then((synced) => {
        showToast(
          `Unsigned certificate generated (${serial}) — sent to Admin Panel for Md. Amirul Islam's approval${synced ? " (Cloud Synced)." : "."}`
        );
        render();
      });
      render();
    } else if (action === "preview-demo-certificate") {
      demoCertificateActive = !demoCertificateActive;
      showToast(demoCertificateActive ? "Sample Certificate preview opened (for visual layout only)." : "Sample Certificate preview closed.");
      render();
    } else if (action === "toggle-certificates-enabled") {
      state.settings.certificatesEnabled = state.settings.certificatesEnabled === false;
      saveState();
      showToast(`Official Certificate generation ${state.settings.certificatesEnabled ? "enabled" : "disabled"}.`);
      render();
    } else if (action === "toggle-demo-cert-enabled") {
      state.settings.demoCertificateEnabled = state.settings.demoCertificateEnabled === false;
      saveState();
      showToast(`Demo Certificate preview ${state.settings.demoCertificateEnabled ? "enabled" : "disabled"}.`);
      render();
    } else if (action === "admin-preview-demo-cert") {
      demoCertificateActive = true;
      state.currentView = "learning";
      saveState();
      showToast("Opened Demo Certificate preview.");
      render();
    } else if (action === "refresh-cloud-certs") {
      fetchCloudCertificates(true).then(() => render());
    } else if (action === "jump-to-cert-approvals") {
      document.getElementById("adminCertApprovalsSection")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (action === "admin-approve-cert-both") {
      approveCertificateSignatureByAdmin(actBtn.dataset.serial);
    } else if (action === "admin-sign-cert-ceo" || action === "admin-sign-cert-founder") {
      approveCertificateSignatureByAdmin(actBtn.dataset.serial);
    } else if (action === "admin-toggle-cert-revoke") {
      toggleCertificateRevokeByAdmin(actBtn.dataset.serial);
    } else if (action === "download-certificate-pdf" || action === "zoom-certificate-pdf") {
      const activeUser = getActiveUser();
      const stats = getOverallStats();
      const issuedCert = stats.certEligible ? state.certificatesByUser[activeUser.id] : null;
      const adminDemoAllowed = Boolean(demoCertificateActive && isAdminUser());
      const certToExport = adminDemoAllowed
        ? {
            recipientName: "ISCEB Sample Candidate",
            serial: "ISCEB-DEMO-PGD-2026",
            issuedDate: new Date().toISOString().slice(0, 10),
            isDemo: true,
            ceoSigned: true,
            founderSigned: true,
            status: "VALID"
          }
        : issuedCert;
      if (!certToExport) {
        const lockReason = !stats.certEligible
          ? `Certificate PDF is locked: ${stats.certMissingReasons.join(" • ")}`
          : "Generate your Official PGD Certificate first.";
        showToast(lockReason, true);
        return;
      }
      exportLandscapeCertificatePdf(
        certToExport,
        {
          leftSignerName: state.settings.leftSignerName || "Hasina Akter Khan",
          leftSignerTitle: state.settings.leftSignerTitle || "Chairman & CEO",
          rightSignerName: state.settings.authorizedSignerName || "Md. Amirul Islam",
          rightSignerTitle: state.settings.authorizedSignerTitle || "Founder of ISCEB"
        },
        { previewOnly: action === "zoom-certificate-pdf" }
      );
    } else if (action === "verify-cert") {
      const serial = document.getElementById("verifyCertInput")?.value.trim();
      const out = document.getElementById("verifyCertResult");
      if (!out) return;
      const renderVerifyResult = (raw) => {
        const found = raw ? normalizeCertificateRecord(raw) : null;
        if (!found) {
          out.innerHTML = `<span class="badge badge-err">Not Found</span> No certificate matching <code>${escapeHtml(serial)}</code>.`;
          return;
        }
        const sigDetails = `CEO: ${found.ceoSigned ? "Signed ✓" : "Pending"} • Founder: ${found.founderSigned ? "Signed ✓" : "Pending"}`;
        if (found.status === "REVOKED") {
          out.innerHTML = `<span class="badge badge-err">Revoked</span> Certificate <strong>${escapeHtml(found.serial)}</strong> for <strong>${escapeHtml(found.recipientName)}</strong> is revoked.`;
        } else if (found.isFullySigned) {
          out.innerHTML = `<span class="badge badge-ok">Verified Valid (2/2 Signed)</span> Issued to <strong>${escapeHtml(found.recipientName)}</strong>${found.studentCode ? ` (${escapeHtml(found.studentCode)})` : ""} on ${escapeHtml(found.issuedDate)}.<br/><small style="color:#166534; font-weight:700;">${sigDetails}</small>`;
        } else {
          out.innerHTML = `<span class="badge badge-warn">${found.status === "PARTIALLY_SIGNED" ? "Partially Signed (1/2)" : "Pending Signatures (0/2)"} • Not Yet Valid</span> Generated for <strong>${escapeHtml(found.recipientName)}</strong> on ${escapeHtml(found.issuedDate)}.<br/><small style="color:#92400E; font-weight:700;">${sigDetails}</small>`;
        }
      };
      const localFound = getMergedCertificatesForAdmin().find((c) => c.serial === serial);
      if (localFound) {
        renderVerifyResult(localFound);
      } else if (cloudUser && serial) {
        out.innerHTML = `<span class="badge badge-navy">Checking Cloud Registry...</span>`;
        initFirebaseSdk().then(async (fb) => {
          try {
            const { doc, getDoc } = fb.fsMod;
            const snap = await getDoc(doc(fb.db, "certificates", serial));
            renderVerifyResult(snap.exists() ? { ...snap.data(), certificateId: snap.id } : null);
          } catch (_) {
            renderVerifyResult(null);
          }
        });
      } else {
        renderVerifyResult(null);
      }
    } else if (action === "open-cloud-media") {
      const cid = actBtn.dataset.classId;
      const cls = state.classes.find((c) => c.id === cid);
      const mid = actBtn.dataset.mediaId;
      const all = cls ? [cls.pdfMedia, cls.audioMedia, cls.videoMedia, ...(cls.attachments || [])].filter(Boolean) : [];
      const media = all.find((m) => (m.id || "") === mid) || all[0];
      openSyncedCloudMedia(media, { classId: cid });
    } else if (action === "delete-class-media") {
      if (!isAdminUser()) {
        showToast("Admin sign-in required to remove class materials.", true);
        return;
      }
      const cid = actBtn.dataset.classId;
      const mid = actBtn.dataset.mediaId;
      const cls = state.classes.find((c) => c.id === cid);
      if (!cls) return;
      if (mid) {
        recentlyDeletedMediaIds.set(mid, Date.now());
        recentlyUploadedMediaIds.delete(mid);
      }
      if (cls.pdfMedia?.id === mid) cls.pdfMedia = null;
      if (cls.audioMedia?.id === mid) cls.audioMedia = null;
      if (cls.videoMedia?.id === mid) cls.videoMedia = null;
      cls.attachments = (cls.attachments || []).filter((m) => (m.id || "") !== mid);
      saveState();
      if (cloudUser) {
        pushCurriculumToFirestore({
          versionTag: state.manifest.versionTag || "v1.6.0",
          versionCode: Number(state.manifest.versionCode || 105) + 1,
          releaseNotes: `Removed material from Lecture ${cls.lectureCode}`,
          announcement: state.manifest.announcement || "",
          apkVersionName: state.manifest.latestApkVersionName || "1.6",
          apkVersionCode: state.manifest.latestApkVersionCode || 7,
          apkUrl: state.manifest.apkDownloadUrl || FIREBASE_CONFIG.apkDownloadUrl,
          skipPendingSync: true
        });
      } else {
        showToast("Removed material locally. Connect Google Cloud Sync to update student devices.");
        render();
      }
    } else if (action === "edit-about-isceb") {
      openEditAboutIscebModal();
    } else if (action === "select-login-admin") {
      selectedLoginAdminId = actBtn.dataset.adminId;
      desktopAdminAuthMode = "login";
      resetDesktopAdminOtpState(selectedLoginAdminId);
      render();
    } else if (action === "set-admin-auth-mode") {
      desktopAdminAuthMode = actBtn.dataset.mode || "login";
      resetDesktopAdminOtpState(selectedLoginAdminId);
      render();
    } else if (action === "send-admin-otp") {
      sendDesktopAdminPhoneOtp(selectedLoginAdminId);
    } else if (action === "verify-admin-otp") {
      verifyDesktopAdminPhoneOtp(selectedLoginAdminId);
    } else if (action === "toggle-admin-backup-reset") {
      adminOtpState = { ...adminOtpState, targetAdminId: selectedLoginAdminId, showBackupReset: true };
      render();
    } else if (action === "admin-logout") {
      desktopAdminAuth.clearSession();
      verifiedAdminSessionId = null;
      clearSensitiveAdminNotices();
      showToast("Signed out of Administrator workspace.");
      render();
    } else if (action === "generate-coadmin-invite") {
      if (!isAdminUser() || getActiveUser().id !== ADMIN_NAFIUL_ID) {
        showToast("Only the signed-in Developer account can generate a One-Time Code.", true);
        return;
      }
      const targetId = actBtn.dataset.adminId;
      desktopAdminAuth.generateSecondAdminInvite(targetId, { allowReset: true }).then(async (res) => {
        if (res.ok) {
          lastIssuedOneTimeCodeValue = res.setupToken;
          const synced = await pushAdminOneTimeCodeToFirestore(res.cloudPayload);
          lastIssuedSecretNotice = `Private One-Time Code for ${res.targetAdminName}: ${res.setupToken}${synced ? " (Synced to Cloud — valid 24h, single-use)" : " (Saved locally — sign in Google Cloud Sync to share across devices)"}`;
          showToast(`One-Time Code generated inside your Developer panel for ${res.targetAdminName}.`);
        } else {
          showToast(res.error, true);
        }
        render();
      });
    } else if (action === "copy-issued-secret") {
      if (isAdminUser() && getActiveUser().id === ADMIN_NAFIUL_ID && lastIssuedOneTimeCodeValue) {
        navigator.clipboard?.writeText(lastIssuedOneTimeCodeValue).then(
          () => showToast("One-Time Code copied to clipboard."),
          () => showToast("Could not auto-copy — copy directly from the box above.", true)
        );
      }
    } else if (action === "clear-issued-secret") {
      clearSensitiveAdminNotices();
      showToast("Security code hidden from screen.");
      render();
    } else if (action === "verify-dev-one-time-code") {
      const entered = (document.getElementById("deskDevOneTimeCodeInput")?.value || "").trim().toUpperCase();
      devOneTimeCodeState = {
        targetAdminId: selectedLoginAdminId,
        enteredCode: entered,
        verified: false,
        isChecking: true,
        statusMessage: "",
        errorMessage: ""
      };
      render();
      (async () => {
        if (cloudUser) {
          await syncAdminOneTimeCodeFromCloud(selectedLoginAdminId).catch(() => {});
        }
        const v = await desktopAdminAuth.verifyDeveloperOneTimeCode(selectedLoginAdminId, entered);
        devOneTimeCodeState = {
          targetAdminId: selectedLoginAdminId,
          enteredCode: entered,
          verified: v.ok,
          isChecking: false,
          statusMessage: v.ok ? v.message : "",
          errorMessage: v.ok ? "" : v.error
        };
        showToast(v.ok ? v.message : v.error, !v.ok);
        render();
      })();
    } else if (action === "trigger-google-auth") {
      signInWithGoogleCloud();
    } else if (action === "refresh-cloud-users") {
      fetchCloudRegisteredUsers(true);
    } else if (action === "jump-to-pending-approvals") {
      document.getElementById("adminPendingApprovalsSection")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (action === "admin-push-local-student-cloud") {
      const targetId = actBtn.dataset.id || "";
      const targetEmail = String(actBtn.dataset.email || "").trim().toLowerCase();
      const stuObj = (state.customStudents || []).find(
        (s) => (targetId && s.id === targetId) || (targetEmail && String(s.email || "").trim().toLowerCase() === targetEmail)
      );
      if (stuObj) {
        pushLocalStudentToFirestoreByAdmin(stuObj, { silent: false });
      }
    } else if (action === "admin-approve-student" || action === "admin-reject-student") {
      adminSetStudentApproval({
        uid: actBtn.dataset.uid || "",
        localId: actBtn.dataset.id || "",
        email: actBtn.dataset.email || "",
        name: actBtn.dataset.name || "Student",
        approved: action === "admin-approve-student"
      });
    } else if (action === "admin-view-student-progress") {
      openAdminStudentProgressModal(actBtn.dataset.uid || "", actBtn.dataset.name || "Student");
    } else if (action === "profile-sync-now") {
      syncStudentAccountToFirestore(getActiveUser()).finally(() => syncFromCloudFirestore(false));
    } else if (action === "google-signout") {
      if (firebaseModules?.authMod && firebaseModules?.auth) {
        firebaseModules.authMod.signOut(firebaseModules.auth).then(() => {
          cloudUser = null;
          updateChromeBadges();
          render();
          showToast("Disconnected Google Cloud Sync.");
        }).catch(() => {});
      }
    } else if (action === "student-signout") {
      state.activeUserId = GUEST_USER.id;
      pendingStudentPhotoDataUrl = "";
      saveState();
      syncAccountSwitcherOptions();
      render();
      showToast("Signed out to Guest Preview.");
    } else if (action === "delete-student-account") {
      if (isGuestUser() || isAdminUser()) return;
      const targetUser = getActiveUser();
      const confirmed = window.confirm(
        `Permanently delete account "${targetUser.fullName}" (${targetUser.email || targetUser.id}) and all saved course progress, submissions, and personal certificates from this device and Cloud Sync?`
      );
      if (!confirmed) return;
      const targetId = targetUser.id;
      const cloudUid = cloudUser?.uid || targetUser.authUid || "";
      (async () => {
        if (cloudUser && cloudUid && firebaseModules?.firestoreMod && firebaseModules?.db) {
          try {
            const { collection, doc, getDocs, deleteDoc, query, where } = firebaseModules.firestoreMod;
            const db = firebaseModules.db;
            const progressSnap = await getDocs(collection(db, "users", cloudUid, "progress"));
            for (const d of progressSnap.docs) await deleteDoc(d.ref);
            const certSnap = await getDocs(collection(db, "users", cloudUid, "certificates"));
            for (const d of certSnap.docs) await deleteDoc(d.ref);
            const subSnap = await getDocs(query(collection(db, "submissions"), where("studentId", "==", cloudUid)));
            for (const d of subSnap.docs) await deleteDoc(d.ref);
            await deleteDoc(doc(db, "users", cloudUid));
            if (typeof firebaseModules.authMod?.deleteUser === "function") {
              await firebaseModules.authMod.deleteUser(cloudUser).catch(() => null);
            }
          } catch (_) {}
          try {
            await firebaseModules.authMod?.signOut?.(firebaseModules.auth);
          } catch (_) {}
          cloudUser = null;
        }
        state.customStudents = (state.customStudents || []).filter((s) => s.id !== targetId);
        if (state.progressByUser) delete state.progressByUser[targetId];
        if (state.examAttemptsByUser) delete state.examAttemptsByUser[targetId];
        if (state.assignmentSubmissionsByUser) delete state.assignmentSubmissionsByUser[targetId];
        if (state.certificatesByUser) delete state.certificatesByUser[targetId];
        state.activeUserId = GUEST_USER.id;
        pendingStudentPhotoDataUrl = "";
        saveState();
        updateChromeBadges();
        syncAccountSwitcherOptions();
        render();
        showToast("Your ISCEB account and personal data have been deleted.");
      })();
    } else if (action === "quick-switch-student") {
      const sid = actBtn.dataset.studentId;
      if (getAllSelectableStudents().some((s) => s.id === sid)) {
        if (isAdminUser()) {
          desktopAdminAuth.clearSession();
          verifiedAdminSessionId = null;
          clearSensitiveAdminNotices();
        }
        state.activeUserId = sid;
        saveState();
        syncAccountSwitcherOptions();
        render();
        showToast(`Switched active student to ${getActiveUser().fullName}.`);
      }
    } else if (action === "open-edit-student-modal") {
      const cur = getActiveUser();
      if (isGuestUser() || isAdminUser()) return;
      pendingEditStudentPhotoDataUrl = "";
      pendingEditStudentPhotoCleared = false;
      const initials = cur.fullName.split(" ").filter(Boolean).map((p) => p[0]).slice(0, 2).join("").toUpperCase() || "PGD";
      openModal(
        "Edit Student Profile",
        `<form id="editStudentProfileForm" style="display: grid; gap: 10px;">
          <div style="display: flex; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface-muted);">
            <div id="editStuPhotoPreviewWrap" data-initials="${escapeHtml(initials)}" style="width: 56px; height: 56px; border-radius: 50%; overflow: hidden; border: 2px solid var(--gold); background: var(--navy); color: var(--gold); display: grid; place-items: center; font-weight: 800; font-size: 18px; flex-shrink: 0;">
              ${cur.photoUrl ? `<img src="${escapeHtml(cur.photoUrl)}" alt="${escapeHtml(cur.fullName)}" style="width: 100%; height: 100%; object-fit: cover;" />` : `<span>${escapeHtml(initials)}</span>`}
            </div>
            <div style="min-width: 0; flex: 1;">
              <div style="font-size: 12.5px; font-weight: 700; color: var(--navy); margin-bottom: 6px;">Profile Photo</div>
              <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                <label for="editStuPhotoInput" class="btn btn-outline btn-sm" style="cursor: pointer;">${cur.photoUrl ? "Change Photo" : "Add Photo"}</label>
                <input type="file" id="editStuPhotoInput" accept="image/*" style="display: none;" />
                ${cur.photoUrl ? `<button type="button" class="btn btn-outline btn-sm" data-modal-action="clear-edit-student-photo">Remove Photo</button>` : ""}
              </div>
            </div>
          </div>
          <input type="text" id="editStuName" class="input" placeholder="Full Name" value="${escapeHtml(cur.fullName)}" required />
          <input type="email" id="editStuEmail" class="input" placeholder="Registered Email" value="${escapeHtml(cur.email || "")}" required />
          <input type="tel" id="editStuMobile" class="input" placeholder="Mobile Number" value="${escapeHtml(cur.mobileNumber || "")}" />
          <input type="text" id="editStuOrg" class="input" placeholder="Organization" value="${escapeHtml(cur.organization || "")}" />
          <input type="text" id="editStuProgram" class="input" placeholder="Enrolled PGD Program" value="${escapeHtml(cur.enrolledProgram || GUEST_USER.enrolledProgram)}" required />
          <button type="submit" class="btn btn-primary">Save Student Profile</button>
        </form>`
      );
    } else if (action === "check-pwa-update-now") {
      runAppUpdateCheck();
    } else if (action === "trigger-pwa-install") {
      triggerPwaInstall();
    } else if (action === "export-workspace-json") {
      const payload = {
        exportedAt: new Date().toISOString(),
        schemaVersion: 2,
        activeUserId: isAdminUser() ? GUEST_USER.id : state.activeUserId,
        customStudents: state.customStudents || [],
        progressByUser: state.progressByUser || {},
        examAttemptsByUser: state.examAttemptsByUser || {},
        assignmentSubmissionsByUser: state.assignmentSubmissionsByUser || {},
        certificatesByUser: state.certificatesByUser || {},
        settings: state.settings
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `isceb-workspace-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      showToast("Workspace JSON backup exported.");
    } else if (action === "view-member") {
      const member = state.members.find((m) => m.id === actBtn.dataset.memberId);
      if (member) {
        openModal(`ISCEB Member Profile`, renderMemberDetailHtml(member));
      }
    } else if (action === "add-member" || action === "edit-member") {
      const member = action === "edit-member" ? state.members.find((m) => m.id === actBtn.dataset.memberId) : null;
      pendingMemberPhotoDataUrl = "";
      pendingMemberPhotoCleared = false;
      const existingSrc = member ? getMemberPhotoSrc(member) : "";
      const initials = String(member?.fullName || "IM")
        .split(" ")
        .filter((w) => w && w.toLowerCase() !== "md.")
        .slice(0, 2)
        .map((w) => w[0].toUpperCase())
        .join("") || "IM";
      openModal(
        member ? "Edit ISCEB Member" : "Add ISCEB Member",
        `<form id="memberCrudForm" data-member-id="${escapeHtml(member?.id || "")}" style="display: grid; gap: 10px;">
          <div style="display: flex; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface-muted);">
            <div id="memPhotoPreviewWrap" data-initials="${escapeHtml(initials)}" style="width: 58px; height: 58px; border-radius: 50%; overflow: hidden; border: 2px solid var(--gold); background: var(--navy); color: var(--gold); display: grid; place-items: center; font-weight: 800; font-size: 18px; flex-shrink: 0;">
              ${existingSrc ? `<img src="${escapeHtml(existingSrc)}" alt="${escapeHtml(member?.fullName || "Member Photo")}" style="width: 100%; height: 100%; object-fit: cover; object-position: center 20%;" />` : `<span>${escapeHtml(initials)}</span>`}
            </div>
            <div style="min-width: 0; flex: 1;">
              <div style="font-size: 12.5px; font-weight: 700; color: var(--navy); margin-bottom: 6px;">Member Photo (JPG / PNG / WebP)</div>
              <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                <label id="memPhotoUploadLabel" for="memPhotoInput" class="btn btn-outline btn-sm" style="cursor: pointer;">${existingSrc ? "Change Photo" : "Upload Photo"}</label>
                <input type="file" id="memPhotoInput" accept="image/*" style="display: none;" />
                <button type="button" id="memPhotoRemoveBtn" class="btn btn-outline btn-sm" data-modal-action="clear-member-photo" style="${existingSrc ? "" : "display: none; "}color: var(--err); border-color: rgba(185,28,28,0.35);">Remove Photo</button>
              </div>
            </div>
          </div>
          <input type="text" id="memName" class="input" placeholder="Full Name" value="${escapeHtml(member?.fullName || "")}" required />
          <input type="text" id="memDesig" class="input" placeholder="Designation" value="${escapeHtml(member?.designation || "")}" required />
          <input type="text" id="memOrg" class="input" placeholder="Organization / Role in ISCEB" value="${escapeHtml(member?.roleInIsceb || "")}" />
          <input type="text" id="memContact" class="input" placeholder="Email / Contact" value="${escapeHtml(member?.contactInformation || "")}" />
          <textarea id="memBio" class="textarea" rows="3" placeholder="Biography">${escapeHtml(member?.biography || "")}</textarea>
          <button type="submit" class="btn btn-primary">Save Member Profile</button>
        </form>`
      );
    } else if (action === "delete-member") {
      state.members = state.members.filter((m) => m.id !== actBtn.dataset.memberId);
      saveState();
      showToast("Member removed from directory.");
      render();
      if (cloudUser && isAuthorizedCloudAdminEmail(cloudUser.email)) {
        pushCurriculumToFirestore({
          versionTag: state.manifest.versionTag || "v1.6.0",
          versionCode: Number(state.manifest.versionCode || 106) + 1,
          releaseNotes: "Removed member from ISCEB Directory",
          announcement: state.manifest.announcement || "",
          apkVersionName: state.manifest.latestApkVersionName || "1.6",
          apkVersionCode: state.manifest.latestApkVersionCode || 7,
          apkUrl: state.manifest.apkDownloadUrl || FIREBASE_CONFIG.apkDownloadUrl,
          skipPendingSync: true
        });
      }
    } else if (action === "move-member-up") {
      const idx = state.members.findIndex((m) => m.id === actBtn.dataset.memberId);
      if (idx > 0) {
        [state.members[idx - 1], state.members[idx]] = [state.members[idx], state.members[idx - 1]];
        state.members.forEach((m, i) => { m.displayOrder = i + 1; });
        saveState();
        render();
        if (cloudUser && isAuthorizedCloudAdminEmail(cloudUser.email)) {
          pushCurriculumToFirestore({
            versionTag: state.manifest.versionTag || "v1.6.0",
            versionCode: Number(state.manifest.versionCode || 106) + 1,
            releaseNotes: "Reordered ISCEB Members Directory",
            announcement: state.manifest.announcement || "",
            apkVersionName: state.manifest.latestApkVersionName || "1.6",
            apkVersionCode: state.manifest.latestApkVersionCode || 7,
            apkUrl: state.manifest.apkDownloadUrl || FIREBASE_CONFIG.apkDownloadUrl,
            skipPendingSync: true
          });
        }
      }
    } else if (action === "filter-notice-category") {
      noticeCategoryFilter = actBtn.dataset.category || "ALL";
      render();
    } else if (action === "open-notice-composer") {
      openNoticeComposerModal("");
    } else if (action === "edit-notice") {
      openNoticeComposerModal(actBtn.dataset.noticeId || "");
    } else if (action === "toggle-pin-notice") {
      if (!isAdminUser()) return;
      const nid = actBtn.dataset.noticeId;
      state.notices = normalizeNotices(
        (state.notices || []).map((n) =>
          n.id === nid ? { ...n, isPinned: !n.isPinned, updatedAtMs: Date.now() } : n
        )
      );
      saveState();
      updateChromeBadges();
      render();
      if (cloudUser && isAuthorizedCloudAdminEmail(cloudUser.email)) {
        pushCurriculumToFirestore({
          versionTag: state.manifest.versionTag || "v1.6.0",
          versionCode: Number(state.manifest.versionCode || 106) + 1,
          releaseNotes: "Updated Notice Board pin status",
          announcement: state.manifest.announcement || "",
          apkVersionName: state.manifest.latestApkVersionName || "1.6",
          apkVersionCode: state.manifest.latestApkVersionCode || 7,
          apkUrl: state.manifest.apkDownloadUrl || FIREBASE_CONFIG.apkDownloadUrl,
          skipPendingSync: true
        });
      } else {
        showToast("Notice pin status updated locally.");
      }
    } else if (action === "delete-notice") {
      if (!isAdminUser()) return;
      const nid = actBtn.dataset.noticeId;
      const target = (state.notices || []).find((n) => n.id === nid);
      if (!target) return;
      if (!window.confirm(`Delete notice "${target.title}"?`)) return;
      state.notices = (state.notices || []).filter((n) => n.id !== nid);
      saveState();
      updateChromeBadges();
      render();
      if (cloudUser && isAuthorizedCloudAdminEmail(cloudUser.email)) {
        pushCurriculumToFirestore({
          versionTag: state.manifest.versionTag || "v1.6.0",
          versionCode: Number(state.manifest.versionCode || 106) + 1,
          releaseNotes: `Deleted notice: ${target.title}`,
          announcement: state.manifest.announcement || "",
          apkVersionName: state.manifest.latestApkVersionName || "1.6",
          apkVersionCode: state.manifest.latestApkVersionCode || 7,
          apkUrl: state.manifest.apkDownloadUrl || FIREBASE_CONFIG.apkDownloadUrl,
          skipPendingSync: true
        });
      } else {
        showToast("Notice removed from Notice Board.");
      }
    } else if (action === "open-notice-attachment") {
      const nid = actBtn.dataset.noticeId;
      const target = (state.notices || []).find((n) => n.id === nid);
      if (target?.attachment) {
        openSyncedCloudMedia(target.attachment, { classId: "" });
      }
    } else if (action === "filter-discussion-status") {
      discussionStatusFilter = actBtn.dataset.status || "ALL";
      render();
    } else if (action === "open-ask-discussion") {
      openAskDiscussionModal();
    } else if (action === "go-profile-for-discussion") {
      state.currentView = "profile";
      saveState();
      render();
    } else if (action === "toggle-resolve-discussion") {
      const tid = actBtn.dataset.threadId;
      const target = (state.discussions || []).find((t) => t.id === tid);
      if (!target) return;
      const user = getActiveUser();
      const effectiveUid = cloudUser?.uid || user.id;
      const canToggle = isAdminUser() || user.role === "TEACHER" || target.authorUid === effectiveUid || target.authorUid === user.id;
      if (!canToggle) {
        showToast("Only the question author, Teacher, or Admin can update resolved status.", true);
        return;
      }
      const nextResolved = !target.isResolved;
      state.discussions = normalizeDiscussions(
        (state.discussions || []).map((t) =>
          t.id === tid ? { ...t, isResolved: nextResolved, updatedAtMs: Date.now() } : t
        )
      );
      saveState();
      updateChromeBadges();
      render();
      if (cloudUser && !tid.startsWith("thread-isceb-welcome")) {
        toggleDiscussionResolvedInFirestore(tid, nextResolved);
      }
      showToast(nextResolved ? "Marked discussion as answered." : "Re-opened discussion.");
    } else if (action === "delete-discussion-thread") {
      const tid = actBtn.dataset.threadId;
      const target = (state.discussions || []).find((t) => t.id === tid);
      if (!target) return;
      const user = getActiveUser();
      const effectiveUid = cloudUser?.uid || user.id;
      const canDelete = isAdminUser() || user.role === "TEACHER" || target.authorUid === effectiveUid || target.authorUid === user.id;
      if (!canDelete) {
        showToast("You can only delete your own questions.", true);
        return;
      }
      if (!window.confirm(`Delete question "${target.title}"?`)) return;
      state.discussions = (state.discussions || []).filter((t) => t.id !== tid);
      saveState();
      updateChromeBadges();
      render();
      if (cloudUser) {
        deleteDiscussionThreadInFirestore(tid);
      }
      showToast("Question removed from Discussion Box.");
    } else if (action === "delete-discussion-reply") {
      const tid = actBtn.dataset.threadId;
      const rid = actBtn.dataset.replyId;
      const target = (state.discussions || []).find((t) => t.id === tid);
      const reply = (target?.replies || []).find((r) => r.id === rid);
      if (!target || !reply) return;
      const user = getActiveUser();
      const effectiveUid = cloudUser?.uid || user.id;
      const canDelete = isAdminUser() || user.role === "TEACHER" || reply.authorUid === effectiveUid || reply.authorUid === user.id;
      if (!canDelete) {
        showToast("You can only delete your own answers.", true);
        return;
      }
      state.discussions = normalizeDiscussions(
        (state.discussions || []).map((t) =>
          t.id === tid
            ? { ...t, replies: (t.replies || []).filter((r) => r.id !== rid), updatedAtMs: Date.now() }
            : t
        )
      );
      saveState();
      updateChromeBadges();
      render();
      if (cloudUser) {
        deleteDiscussionReplyInFirestore(tid, rid);
      }
      showToast("Answer removed.");
    }
  });

  document.getElementById("mainContent").addEventListener("input", (e) => {
    if (e.target.id === "courseSearchInput") {
      state.searchQuery = e.target.value;
      saveState();
      render();
      const inp = document.getElementById("courseSearchInput");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    } else if (e.target.id === "discussionSearchInput") {
      discussionSearchQuery = e.target.value;
      render();
      const inp = document.getElementById("discussionSearchInput");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    } else if (e.target.id === "adminStudentSearchInput") {
      adminStudentSearch = e.target.value;
      render();
      const inp = document.getElementById("adminStudentSearchInput");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    }
  });

  document.getElementById("mainContent").addEventListener("change", (e) => {
    if (e.target.id === "attachLocalFileInput") {
      const cid = e.target.dataset.classId;
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      if (isAdminUser()) {
        handleAdminMediaFilesSelected(cid, "", [file]);
        return;
      }
      if (!canActiveUserRecordActivity()) {
        showToast(getActivityBlockedMessage("attaching personal study files"), true);
        return;
      }
      const attId = `att-${Date.now()}`;
      localAttachmentUrls.set(attId, URL.createObjectURL(file));
      saveMediaBlobToIdb(attId, file, { fileName: file.name, mimeType: file.type }).then(() => {
        const cur = getClassProgress(cid);
        updateClassProgress(cid, {
          localAttachments: [...(cur.localAttachments || []), { id: attId, name: file.name, size: file.size, type: file.type }]
        });
        showToast(`Attached ${file.name} and saved offline.`);
        render();
      });
    } else if (e.target.id === "profilePhotoInput") {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      resizePhotoFileToDataUrl(file).then((dataUrl) => {
        pendingStudentPhotoDataUrl = dataUrl;
        const wrap = document.getElementById("profilePhotoPreviewWrap");
        if (wrap && dataUrl) {
          wrap.innerHTML = `<img id="profilePhotoPreviewImg" src="${escapeHtml(dataUrl)}" alt="Profile Preview" style="width: 100%; height: 100%; object-fit: cover;" />`;
        }
        showToast("Profile photo attached.");
      }).catch(() => {
        showToast("Could not load selected photo.", true);
      });
    } else if (e.target.id === "signedInStudentPhotoInput") {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      const cur = getActiveUser();
      if (isGuestUser() || isAdminUser()) return;
      resizePhotoFileToDataUrl(file).then((dataUrl) => {
        if (!dataUrl) {
          showToast("Could not load selected photo.", true);
          return;
        }
        const existingIdx = (state.customStudents || []).findIndex((s) => s.id === cur.id);
        const updatedRecord = { ...cur, photoUrl: dataUrl };
        if (existingIdx >= 0) {
          state.customStudents[existingIdx] = updatedRecord;
        } else {
          state.customStudents = [updatedRecord, ...(state.customStudents || [])];
        }
        state.activeUserId = updatedRecord.id;
        saveState();
        syncAccountSwitcherOptions();
        showToast("Profile photo updated.");
        render();
        if (cloudUser) {
          syncStudentAccountToFirestore(updatedRecord);
        }
      }).catch(() => {
        showToast("Could not load selected photo.", true);
      });
    } else if (e.target.id === "importWorkspaceJsonInput") {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      file.text().then((raw) => {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") throw new Error("Invalid backup file");
        if (Array.isArray(parsed.customStudents)) {
          state.customStudents = parsed.customStudents;
        }
        if (parsed.progressByUser && typeof parsed.progressByUser === "object") {
          state.progressByUser = { ...state.progressByUser, ...parsed.progressByUser };
        }
        if (parsed.examAttemptsByUser && typeof parsed.examAttemptsByUser === "object") {
          state.examAttemptsByUser = { ...state.examAttemptsByUser, ...parsed.examAttemptsByUser };
        }
        if (parsed.assignmentSubmissionsByUser && typeof parsed.assignmentSubmissionsByUser === "object") {
          state.assignmentSubmissionsByUser = { ...state.assignmentSubmissionsByUser, ...parsed.assignmentSubmissionsByUser };
        }
        if (parsed.certificatesByUser && typeof parsed.certificatesByUser === "object") {
          state.certificatesByUser = { ...state.certificatesByUser, ...parsed.certificatesByUser };
        }
        if (parsed.activeUserId && parsed.activeUserId !== ADMIN_AMIRUL_ID && parsed.activeUserId !== ADMIN_NAFIUL_ID) {
          state.activeUserId = parsed.activeUserId;
        }
        saveState();
        syncAccountSwitcherOptions();
        render();
        showToast("Workspace JSON backup restored successfully.");
      }).catch((err) => {
        showToast(`Backup restore failed: ${err?.message || "Invalid JSON"}`, true);
      });
    } else if (e.target.id === "adminMultiMediaUploadInput" || e.target.classList.contains("adminTypedMediaInput")) {
      const cid = e.target.dataset.classId;
      const forcedType = e.target.dataset.mediaType || "";
      const files = Array.from(e.target.files || []);
      e.target.value = "";
      if (!files.length) return;
      handleAdminMediaFilesSelected(cid, forcedType, files);
    } else if (e.target.classList.contains("repairInlineMediaInput")) {
      const cid = e.target.dataset.classId;
      const mid = e.target.dataset.mediaId;
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      repairSingleBrokenMedia(mid, file, cid);
    }
  });

  document.getElementById("mainContent").addEventListener("submit", (e) => {
    if (e.target.id === "lessonQuizForm") {
      e.preventDefault();
      if (!canActiveUserRecordActivity()) {
        showToast(getActivityBlockedMessage("mastery quizzes"), true);
        return;
      }
      const cid = e.target.dataset.classId;
      const cls = state.classes.find((c) => c.id === cid);
      const quiz = generateClassQuiz(cls);
      let correctCount = 0;
      quiz.forEach((qItem, idx) => {
        const picked = e.target.querySelector(`input[name="lq_${idx}"]:checked`)?.value;
        if (Number(picked) === qItem.correct) correctCount += 1;
      });
      const score = Math.round((correctCount / quiz.length) * 100);
      const passed = score >= 50;
      const cur = getClassProgress(cid);
      const nextQuizPassed = Boolean(cur.quizPassed || passed);
      const verAfter = cls
        ? getLectureVerificationStatus(cls, { ...cur, quizScore: score, quizPassed: nextQuizPassed })
        : { materialOk: true, materialLabel: "" };
      const shouldAutoComplete = isAdminUser()
        ? (passed ? true : cur.completed)
        : (cur.completed || (nextQuizPassed && verAfter.materialOk));
      updateClassProgress(cid, {
        quizScore: score,
        quizPassed: nextQuizPassed,
        completed: shouldAutoComplete,
        completionTimestamp: shouldAutoComplete && !cur.completed ? Date.now() : cur.completionTimestamp
      });
      syncStudentClassProgressToFirestore(cid);
      if (passed && !shouldAutoComplete) {
        showToast(`Mastery Check Passed (${score}%)! Now complete ${verAfter.materialLabel} to mark lecture finished.`);
      } else {
        showToast(`Lesson Mastery Check: ${score}% (${passed ? "Passed & Complete" : "Review Notes"})`, !passed);
      }
      render();
    } else if (e.target.id === "adminAttachRemoteUrlForm") {
      e.preventDefault();
      if (!isAdminUser()) {
        showToast("Admin authentication required.", true);
        return;
      }
      const cid = e.target.dataset.classId;
      const cls = state.classes.find((c) => c.id === cid);
      if (!cls) return;
      const rawUrl = (document.getElementById("adminRemoteMediaUrl")?.value || "").trim();
      const mediaType = document.getElementById("adminRemoteMediaType")?.value || "PDF";
      const customTitle = (document.getElementById("adminRemoteMediaTitle")?.value || "").trim();
      if (!/^https?:\/\//i.test(rawUrl)) {
        showToast("Enter a valid HTTPS link starting with https://", true);
        return;
      }
      const derivedName = rawUrl.split("?")[0].split("/").pop() || `material.${mediaType.toLowerCase()}`;
      const mediaObj = {
        id: `link-${Date.now()}`,
        type: mediaType,
        fileName: derivedName,
        fileSizeFormatted: "Cloud Link",
        fileSizeBytes: 0,
        url: rawUrl,
        uploadTimestamp: Date.now(),
        title: customTitle || derivedName,
        description: "",
        mimeType: inferMediaMimeType({ type: mediaType, fileName: derivedName }),
        cloudFileId: "",
        cloudChunkCount: 0
      };
      if (mediaType === "PDF") cls.pdfMedia = mediaObj;
      if (mediaType === "AUDIO") cls.audioMedia = mediaObj;
      if (mediaType === "VIDEO") cls.videoMedia = mediaObj;
      cls.attachments = [...(cls.attachments || []), mediaObj];
      saveState();
      if (cloudUser) {
        pushCurriculumToFirestore({
          versionTag: state.manifest.versionTag || "v1.6.0",
          versionCode: Number(state.manifest.versionCode || 105) + 1,
          releaseNotes: `Attached HTTPS ${mediaType} to Lecture ${cls.lectureCode}`,
          announcement: state.manifest.announcement || "",
          apkVersionName: state.manifest.latestApkVersionName || "1.6",
          apkVersionCode: state.manifest.latestApkVersionCode || 7,
          apkUrl: state.manifest.apkDownloadUrl || FIREBASE_CONFIG.apkDownloadUrl,
          skipPendingSync: true
        });
      } else {
        showToast("Attached link locally. Sign in with 'Google Cloud Sync' to publish to student phones.");
        render();
      }
    } else if (e.target.id === "adminPublishForm") {
      e.preventDefault();
      if (!isAdminUser()) {
        showToast("Admin authentication required.", true);
        return;
      }
      pushCurriculumToFirestore({
        versionTag: document.getElementById("admVerTag").value.trim(),
        versionCode: document.getElementById("admVerCode").value,
        releaseNotes: document.getElementById("admNotes").value.trim(),
        announcement: document.getElementById("admAnnouncement").value.trim(),
        apkVersionName: document.getElementById("admApkVerName").value.trim(),
        apkVersionCode: document.getElementById("admApkVerCode").value,
        apkUrl: document.getElementById("admApkUrl").value.trim()
      });
    } else if (e.target.id === "desktopAdminSetupForm") {
      e.preventDefault();
      const pw = document.getElementById("deskSetupPw").value;
      const confirmPw = document.getElementById("deskSetupConfirmPw").value;
      const invite = document.getElementById("deskAdminInviteCode")?.value || "";
      const verifiedEmail = cloudUser?.emailVerified ? cloudUser.email : "";
      const verifiedOtpPhone =
        adminOtpState.targetAdminId === selectedLoginAdminId ? adminOtpState.verifiedPhoneE164 : "";
      desktopAdminAuth
        .setupInitialPassword(selectedLoginAdminId, pw, confirmPw, invite, verifiedOtpPhone, verifiedEmail)
        .then(async (res) => {
          if (res.ok) {
            verifiedAdminSessionId = res.adminId;
            await pushAdminCloudCredentialToFirestore(desktopAdminAuth.exportCloudCredentialPayload(res.adminId));
            lastIssuedSecretNotice = `One-Time Recovery Key (save securely): ${res.recoveryCode}`;
            resetDesktopAdminOtpState();
            showToast(res.message);
          } else {
            showToast(res.error, true);
          }
          render();
        });
    } else if (e.target.id === "desktopAdminLoginForm") {
      e.preventDefault();
      const pw = document.getElementById("deskLoginPw").value;
      const runAuth = async () => {
        if (!desktopAdminAuth.isAdminConfigured(selectedLoginAdminId) && cloudUser?.emailVerified) {
          await syncAdminCredentialsFromCloud().catch(() => {});
        }
        const res = await desktopAdminAuth.authenticate(selectedLoginAdminId, pw);
        if (res.ok) {
          verifiedAdminSessionId = res.adminId;
          clearSensitiveAdminNotices();
          resetDesktopAdminOtpState();
          showToast(res.message);
          if (cloudUser) {
            fetchCloudRegisteredUsers(false);
          }
        } else {
          showToast(res.error, true);
        }
        render();
      };
      runAuth();
    } else if (e.target.id === "desktopAdminResetForm") {
      e.preventDefault();
      const rec = document.getElementById("deskResetRecoveryCode")?.value || "";
      const npw = document.getElementById("deskResetNewPw").value;
      const cpw = document.getElementById("deskResetConfirmPw").value;
      const verifiedEmail = cloudUser?.emailVerified ? cloudUser.email : "";
      const verifiedOtpPhone =
        adminOtpState.targetAdminId === selectedLoginAdminId ? adminOtpState.verifiedPhoneE164 : "";
      const isDevOtpVerified =
        devOneTimeCodeState.targetAdminId === selectedLoginAdminId && devOneTimeCodeState.verified === true;
      desktopAdminAuth
        .resetPasswordWithRecoveryOrGoogle(
          selectedLoginAdminId,
          verifiedEmail,
          rec,
          npw,
          cpw,
          verifiedOtpPhone,
          isDevOtpVerified
        )
        .then(async (res) => {
          if (res.ok) {
            verifiedAdminSessionId = res.adminId;
            if (res.consumedOneTimeCode) {
              await markAdminOneTimeCodeUsedInFirestore(res.adminId).catch(() => {});
            }
            await pushAdminCloudCredentialToFirestore(desktopAdminAuth.exportCloudCredentialPayload(res.adminId));
            lastIssuedSecretNotice = `New One-Time Recovery Key: ${res.recoveryCode}`;
            lastIssuedOneTimeCodeValue = "";
            desktopAdminAuthMode = "login";
            devOneTimeCodeState = { targetAdminId: "", enteredCode: "", verified: false, isChecking: false, statusMessage: "", errorMessage: "" };
            resetDesktopAdminOtpState();
            showToast(res.message);
          } else {
            showToast(res.error, true);
          }
          render();
        });
    } else if (e.target.id === "studentRegisterForm") {
      e.preventDefault();
      registerOrSignInCustomStudent({
        fullName: document.getElementById("regStudentName")?.value || "",
        email: document.getElementById("regStudentEmail")?.value || "",
        mobileNumber: document.getElementById("regStudentMobile")?.value || "",
        organization: document.getElementById("regStudentOrg")?.value || "",
        enrolledProgram: document.getElementById("regStudentProgram")?.value || GUEST_USER.enrolledProgram,
        photoUrl: pendingStudentPhotoDataUrl
      });
    } else if (e.target.id === "desktopAdminChangePasswordForm") {
      e.preventDefault();
      const user = getActiveUser();
      const curPw = document.getElementById("deskChangeCurrentPw").value;
      const newPw = document.getElementById("deskChangeNewPw").value;
      const conPw = document.getElementById("deskChangeConfirmPw").value;
      desktopAdminAuth.changeOwnPassword(user.id, curPw, newPw, conPw).then(async (res) => {
        if (res.ok) {
          await pushAdminCloudCredentialToFirestore(desktopAdminAuth.exportCloudCredentialPayload(user.id));
          lastIssuedSecretNotice = `New One-Time Recovery Key: ${res.recoveryCode}`;
          showToast(res.message);
        } else {
          showToast(res.error, true);
        }
        render();
      });
    } else if (e.target.classList?.contains("discussion-reply-form")) {
      e.preventDefault();
      const user = getActiveUser();
      if (isGuestUser(user) && !isAdminUser()) {
        showToast("Register or sign in on Profile first to answer.", true);
        return;
      }
      if (!canActiveUserRecordActivity(user)) {
        showToast(getActivityBlockedMessage("answering in Discussion Box"), true);
        return;
      }
      const tid = e.target.dataset.threadId;
      const inp = e.target.querySelector(".discussion-reply-input");
      const body = (inp?.value || "").trim();
      if (!tid || !body) return;
      const now = Date.now();
      const reply = {
        id: `reply-${now}-${Math.random().toString(36).slice(2, 6)}`,
        threadId: tid,
        body: body.slice(0, 4000),
        authorUid: cloudUser?.uid || user.id,
        authorName: (user.fullName || cloudUser?.displayName || "ISCEB Student").slice(0, 160),
        authorRole: isAdminUser() ? "ADMIN" : (user.role === "TEACHER" ? "TEACHER" : "STUDENT"),
        timestampMs: now
      };
      state.discussions = normalizeDiscussions(
        (state.discussions || []).map((t) =>
          t.id === tid ? { ...t, replies: [...(t.replies || []), reply], updatedAtMs: now } : t
        )
      );
      saveState();
      updateChromeBadges();
      render();
      if (cloudUser) {
        syncDiscussionReplyToFirestore(reply);
      }
      showToast("Answer posted to Discussion Box.");
    }
  });

  document.getElementById("modalBody").addEventListener("click", (e) => {
    const mAct = e.target.closest("[data-modal-action]");
    if (!mAct) return;
    const modalAction = mAct.dataset.modalAction;
    if (modalAction === "builder-add-question") {
      const host = document.getElementById("examQuestionRowsHost");
      if (!host) return;
      const idx = host.querySelectorAll(".exam-q-builder-row").length;
      const wrapper = document.createElement("div");
      const defMarks = Math.max(1, Math.min(50, Number(document.getElementById("aebImportDefaultMarks")?.value || 5)));
      wrapper.innerHTML = buildExamQuestionBuilderRowHtml({ marks: defMarks }, idx);
      host.appendChild(wrapper.firstElementChild);
      updateExamBuilderSummaryBadge();
    } else if (modalAction === "builder-remove-question") {
      const host = document.getElementById("examQuestionRowsHost");
      const rows = host ? host.querySelectorAll(".exam-q-builder-row") : [];
      if (rows.length <= 1) {
        showToast("An exam requires at least 1 MCQ question.", true);
        return;
      }
      mAct.closest(".exam-q-builder-row")?.remove();
      updateExamBuilderSummaryBadge();
    } else if (modalAction === "apply-default-marks-all") {
      const defMarks = Math.max(1, Math.min(50, Number(document.getElementById("aebImportDefaultMarks")?.value || 5)));
      document.querySelectorAll("#examQuestionRowsHost .eq-marks-input").forEach((inp) => {
        inp.value = String(defMarks);
      });
      updateExamBuilderSummaryBadge();
      showToast(`Applied ${defMarks} marks to every question.`);
    } else if (modalAction === "parse-pasted-questions") {
      const txt = document.getElementById("aebPasteQuestionsInput")?.value || "";
      if (!txt.trim()) {
        showToast("Paste your numbered questions & options A–D first.", true);
        return;
      }
      applyImportedMcqQuestionsToBuilder(txt, "");
    } else if (modalAction === "builder-set-deadline-preset") {
      const inputId = mAct.dataset.targetInput;
      const hours = Number(mAct.dataset.hours || 0);
      const inp = document.getElementById(inputId);
      if (!inp) return;
      inp.value = hours > 0 ? toDateTimeLocalValue(Date.now() + hours * 3600 * 1000) : "";
    } else if (modalAction === "clear-edit-student-photo") {
      pendingEditStudentPhotoDataUrl = "";
      pendingEditStudentPhotoCleared = true;
      const wrap = document.getElementById("editStuPhotoPreviewWrap");
      if (wrap) {
        const initials = wrap.dataset.initials || "PGD";
        wrap.innerHTML = `<span>${escapeHtml(initials)}</span>`;
      }
      showToast("Photo cleared — tap Save Student Profile to apply.");
    } else if (modalAction === "clear-member-photo") {
      pendingMemberPhotoDataUrl = "";
      pendingMemberPhotoCleared = true;
      const wrap = document.getElementById("memPhotoPreviewWrap");
      if (wrap) {
        const initials = wrap.dataset.initials || "IM";
        wrap.innerHTML = `<span>${escapeHtml(initials)}</span>`;
      }
      const lbl = document.getElementById("memPhotoUploadLabel");
      if (lbl) lbl.textContent = "Upload Photo";
      const rmBtn = document.getElementById("memPhotoRemoveBtn");
      if (rmBtn) rmBtn.style.display = "none";
      showToast("Member photo cleared — tap Save Member Profile to apply.");
    } else if (modalAction === "connect-google-and-sync-pending") {
      closeModal();
      signInWithGoogleCloud();
    } else if (modalAction === "remove-unsynced-media") {
      if (!isAdminUser()) return;
      const mid = mAct.dataset.mediaId;
      state.classes.forEach((c) => {
        if (c.pdfMedia?.id === mid) c.pdfMedia = null;
        if (c.audioMedia?.id === mid) c.audioMedia = null;
        if (c.videoMedia?.id === mid) c.videoMedia = null;
        if (Array.isArray(c.attachments)) {
          c.attachments = c.attachments.filter((m) => (m.id || "") !== mid);
        }
      });
      saveState();
      closeModal();
      if (cloudUser) {
        pushCurriculumToFirestore({
          versionTag: state.manifest.versionTag || "v1.6.0",
          versionCode: Number(state.manifest.versionCode || 106) + 1,
          releaseNotes: "Removed unsynced attachment from catalog",
          announcement: state.manifest.announcement || "",
          apkVersionName: state.manifest.latestApkVersionName || "1.6",
          apkVersionCode: state.manifest.latestApkVersionCode || 7,
          apkUrl: state.manifest.apkDownloadUrl || FIREBASE_CONFIG.apkDownloadUrl,
          skipPendingSync: true
        });
      } else {
        showToast("Removed locally.");
        render();
      }
    } else if (modalAction === "go-admin-from-notice") {
      closeModal();
      state.currentView = "admin";
      saveState();
      render();
    } else if (modalAction === "go-profile-from-discussion") {
      closeModal();
      state.currentView = "profile";
      saveState();
      render();
    } else if (modalAction === "remove-notice-attachment") {
      noticeComposerPickedFile = null;
      noticeComposerRemoveAttachment = true;
      const preview = document.getElementById("noticePickedFilePreview");
      if (preview) preview.textContent = "Attachment will be removed on save.";
      const urlInput = document.getElementById("noticeRemoteUrlInput");
      if (urlInput) urlInput.value = "";
      const fileInput = document.getElementById("noticeFileInput");
      if (fileInput) fileInput.value = "";
    }
  });

  document.getElementById("modalBody").addEventListener("input", (e) => {
    if (e.target.classList?.contains("eq-marks-input")) {
      updateExamBuilderSummaryBadge();
    } else if (e.target.classList?.contains("eq-opt-input")) {
      e.target.style.borderColor = "";
      e.target.style.background = "";
    }
  });

  document.getElementById("modalBody").addEventListener("change", (e) => {
    if (e.target.id === "examPdfImportInput") {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      handleExamQuestionPdfFileSelected(file);
    } else if (e.target.id === "repairBrokenMediaInput") {
      const file = e.target.files?.[0];
      const mid = e.target.dataset.mediaId || "";
      e.target.value = "";
      if (!file) return;
      closeModal();
      repairSingleBrokenMedia(mid, file);
    } else if (e.target.id === "editStuPhotoInput") {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      resizePhotoFileToDataUrl(file).then((dataUrl) => {
        if (!dataUrl) {
          showToast("Could not load selected photo.", true);
          return;
        }
        pendingEditStudentPhotoDataUrl = dataUrl;
        pendingEditStudentPhotoCleared = false;
        const wrap = document.getElementById("editStuPhotoPreviewWrap");
        if (wrap) {
          wrap.innerHTML = `<img src="${escapeHtml(dataUrl)}" alt="Profile Preview" style="width: 100%; height: 100%; object-fit: cover;" />`;
        }
        showToast("Photo selected — tap Save Student Profile.");
      }).catch(() => {
        showToast("Could not load selected photo.", true);
      });
    } else if (e.target.id === "noticeFileInput") {
      const file = e.target.files?.[0] || null;
      noticeComposerPickedFile = file;
      noticeComposerRemoveAttachment = false;
      const preview = document.getElementById("noticePickedFilePreview");
      if (preview) {
        preview.textContent = file
          ? `Selected: ${file.name} (${formatBytes(file.size)})`
          : "No file selected.";
      }
      const titleInp = document.getElementById("noticeAttTitleInput");
      if (file && titleInp && !titleInp.value.trim()) {
        titleInp.value = file.name;
      }
    } else if (e.target.id === "memPhotoInput") {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      resizePhotoFileToDataUrl(file).then((dataUrl) => {
        if (!dataUrl) {
          showToast("Could not load selected member photo.", true);
          return;
        }
        pendingMemberPhotoDataUrl = dataUrl;
        pendingMemberPhotoCleared = false;
        const wrap = document.getElementById("memPhotoPreviewWrap");
        if (wrap) {
          wrap.innerHTML = `<img src="${escapeHtml(dataUrl)}" alt="Member Photo Preview" style="width: 100%; height: 100%; object-fit: cover; object-position: center 20%;" />`;
        }
        const lbl = document.getElementById("memPhotoUploadLabel");
        if (lbl) lbl.textContent = "Change Photo";
        const rmBtn = document.getElementById("memPhotoRemoveBtn");
        if (rmBtn) rmBtn.style.display = "";
        showToast("Member photo selected — tap Save Member Profile.");
      }).catch(() => {
        showToast("Could not load selected member photo.", true);
      });
    }
  });

  document.getElementById("modalBody").addEventListener("submit", (e) => {
    e.preventDefault();
    if (e.target.id === "activeExamForm") {
      submitActiveExam(false);
    } else if (e.target.id === "adminExamBuilderForm") {
      if (!isAdminUser()) return;
      const existingId = e.target.dataset.examId;
      const moduleId = document.getElementById("aebModuleId")?.value || "mod-1";
      const title = document.getElementById("aebTitle")?.value.trim() || "";
      const durationMinutes = Math.max(1, Math.min(180, Number(document.getElementById("aebDuration")?.value || 20)));
      const passingPercentage = Math.max(20, Math.min(100, Number(document.getElementById("aebPassing")?.value || 60)));
      const maxAttempts = Math.max(1, Math.min(50, Number(document.getElementById("aebMaxAttempts")?.value || 3)));
      const openUntilRaw = document.getElementById("aebOpenUntil")?.value || "";
      const openUntilMs = openUntilRaw ? new Date(openUntilRaw).getTime() : null;

      const qRows = Array.from(document.querySelectorAll("#examQuestionRowsHost .exam-q-builder-row"));
      const questions = qRows.map((row, idx) => {
        const question = row.querySelector(".eq-question-input")?.value.trim() || `Question ${idx + 1}`;
        const options = Array.from(row.querySelectorAll(".eq-opt-input")).map((inp) => inp.value.trim());
        const correctOptionIndex = Number(row.querySelector(".eq-correct-select")?.value || 0);
        const marks = Math.max(1, Number(row.querySelector(".eq-marks-input")?.value || 5));
        const explanation = row.querySelector(".eq-exp-input")?.value.trim() || "";
        return {
          id: `q-${Date.now()}-${idx}`,
          question,
          options,
          correctOptionIndex,
          marks,
          explanation
        };
      });

      if (!title || !questions.length || questions.some((q) => q.options.some((o) => !o))) {
        showToast("Fill in the exam title and all 4 options for every MCQ question.", true);
        return;
      }

      const totalMarks = questions.reduce((sum, q) => sum + Number(q.marks || 0), 0);
      const prev = existingId ? state.exams.find((x) => x.id === existingId) : null;
      const savedExam = {
        ...(prev || {}),
        id: existingId || `exam-${moduleId}-${Date.now()}`,
        moduleId,
        title,
        totalMarks,
        durationMinutes,
        passingPercentage,
        maxAttempts,
        openUntilMs: Number.isFinite(openUntilMs) && openUntilMs > 0 ? openUntilMs : null,
        questions
      };

      if (existingId) {
        state.exams = state.exams.map((x) => (x.id === existingId ? savedExam : x));
      } else {
        state.exams = [...state.exams, savedExam];
      }
      closeModal();
      syncAssessmentsToCloudIfConnected(`Saved exam '${savedExam.title}' (${questions.length} MCQ, ${durationMinutes}m)`);
    } else if (e.target.id === "adminAssignmentBuilderForm") {
      if (!isAdminUser()) return;
      const existingId = e.target.dataset.asgId;
      const moduleId = document.getElementById("aabModuleId")?.value || "mod-1";
      const title = document.getElementById("aabTitle")?.value.trim() || "";
      const topicDescription = document.getElementById("aabTopic")?.value.trim() || "";
      const instructions = document.getElementById("aabInstructions")?.value.trim() || "";
      const maxMarks = Math.max(5, Math.min(200, Number(document.getElementById("aabMarks")?.value || 20)));
      const isFinalProject = Boolean(document.getElementById("aabFinalProject")?.checked);
      const referenceUrl = document.getElementById("aabRefUrl")?.value.trim() || "";
      const dueRaw = document.getElementById("aabDueDate")?.value || "";
      const dueDateMs = dueRaw ? new Date(dueRaw).getTime() : null;

      if (!title || !topicDescription) {
        showToast("Enter assignment title and topic description.", true);
        return;
      }

      const prev = existingId ? state.assignments.find((a) => a.id === existingId) : null;
      const savedAsg = {
        ...(prev || {}),
        id: existingId || `asg-${moduleId}-${Date.now()}`,
        moduleId,
        title,
        topicDescription,
        instructions: instructions || "Submit concise supply chain analysis report.",
        maxMarks,
        isFinalProject,
        referenceUrl: /^https?:\/\//i.test(referenceUrl) ? referenceUrl : "",
        dueDateMs: Number.isFinite(dueDateMs) && dueDateMs > 0 ? dueDateMs : null
      };

      if (existingId) {
        state.assignments = state.assignments.map((a) => (a.id === existingId ? savedAsg : a));
      } else {
        state.assignments = [...state.assignments, savedAsg];
      }
      closeModal();
      syncAssessmentsToCloudIfConnected(`Saved assignment '${savedAsg.title}'`);
    } else if (e.target.id === "submitAssignmentForm") {
      if (!canActiveUserRecordActivity()) {
        closeModal();
        showToast(getActivityBlockedMessage("submitting assignments"), true);
        return;
      }
      const asgId = e.target.dataset.asgId;
      const targetAsg = state.assignments.find((a) => a.id === asgId);
      if (isAssignmentExpired(targetAsg)) {
        closeModal();
        showToast("Submission deadline expired (Time Up).", true);
        render();
        return;
      }
      const uid = getActiveUser().id;
      if (!state.assignmentSubmissionsByUser[uid]) state.assignmentSubmissionsByUser[uid] = {};
      state.assignmentSubmissionsByUser[uid][asgId] = {
        text: document.getElementById("asgSubmissionText").value.trim(),
        submittedAt: Date.now()
      };
      saveState();
      closeModal();
      showToast("Assignment submitted successfully.");
      render();
    } else if (e.target.id === "gradeAssignmentForm") {
      const asgId = e.target.dataset.asgId;
      const uid = getActiveUser().id;
      const grade = Number(document.getElementById("asgGradeValue").value || 0);
      if (state.assignmentSubmissionsByUser[uid]?.[asgId]) {
        state.assignmentSubmissionsByUser[uid][asgId].grade = grade;
        saveState();
      }
      closeModal();
      showToast(`Assignment graded: ${grade} marks.`);
      render();
    } else if (e.target.id === "memberCrudForm") {
      const existingId = e.target.dataset.memberId;
      const existing = existingId ? state.members.find((m) => m.id === existingId) : null;
      const fullName = document.getElementById("memName").value.trim();
      const designation = document.getElementById("memDesig").value.trim();
      if (!fullName || !designation) {
        showToast("Member Full Name and Designation are required.", true);
        return;
      }
      const nextPhotoUrl = pendingMemberPhotoCleared
        ? ""
        : (pendingMemberPhotoDataUrl || existing?.photoUrl || "");
      const nextBuiltInKey = (pendingMemberPhotoCleared || pendingMemberPhotoDataUrl)
        ? ""
        : (existing?.builtInPhotoKey || "");
      const nextPhotoUri = (nextPhotoUrl.startsWith("data:image/") || nextPhotoUrl.startsWith("http://") || nextPhotoUrl.startsWith("https://"))
        ? nextPhotoUrl
        : (pendingMemberPhotoCleared ? "" : (existing?.photoUri || ""));
      const record = {
        id: existingId || `member-${Date.now()}`,
        photoUrl: nextPhotoUrl,
        photoUri: nextPhotoUri,
        builtInPhotoKey: nextBuiltInKey,
        fullName,
        designation,
        roleInIsceb: document.getElementById("memOrg").value.trim(),
        contactInformation: document.getElementById("memContact").value.trim(),
        biography: document.getElementById("memBio").value.trim(),
        displayOrder: existing ? existing.displayOrder || 9 : state.members.length + 1,
        updatedAt: Date.now()
      };
      if (existingId) {
        state.members = state.members.map((m) => (m.id === existingId ? { ...m, ...record } : m));
      } else {
        state.members.push(record);
      }
      pendingMemberPhotoDataUrl = "";
      pendingMemberPhotoCleared = false;
      saveState();
      closeModal();
      showToast("ISCEB Directory updated.");
      render();
      if (cloudUser && isAuthorizedCloudAdminEmail(cloudUser.email)) {
        pushCurriculumToFirestore({
          versionTag: state.manifest.versionTag || "v1.6.0",
          versionCode: Number(state.manifest.versionCode || 106) + 1,
          releaseNotes: `${existingId ? "Updated" : "Added"} ISCEB Member: ${fullName}`,
          announcement: state.manifest.announcement || "",
          apkVersionName: state.manifest.latestApkVersionName || "1.6",
          apkVersionCode: state.manifest.latestApkVersionCode || 7,
          apkUrl: state.manifest.apkDownloadUrl || FIREBASE_CONFIG.apkDownloadUrl,
          skipPendingSync: true
        });
      }
    } else if (e.target.id === "noticeComposerForm") {
      if (!isAdminUser()) return;
      const existingId = e.target.dataset.noticeId || "";
      const title = document.getElementById("noticeTitleInput")?.value.trim() || "";
      const category = document.getElementById("noticeCategoryInput")?.value || "GENERAL";
      const message = document.getElementById("noticeMessageInput")?.value.trim() || "";
      const isPinned = Boolean(document.getElementById("noticePinnedInput")?.checked);
      const remoteUrl = document.getElementById("noticeRemoteUrlInput")?.value.trim() || "";
      const attTitle = document.getElementById("noticeAttTitleInput")?.value.trim() || "";
      if (!title) {
        showToast("Please enter a notice title.", true);
        return;
      }
      if (!message && !noticeComposerPickedFile && !remoteUrl) {
        showToast("Please write a notice message or attach a file.", true);
        return;
      }
      const submitBtn = document.getElementById("noticeSubmitBtn");
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Publishing...";
      }
      (async () => {
        try {
          const existing = existingId ? (state.notices || []).find((n) => n.id === existingId) : null;
          const noticeId = existing?.id || `notice-${Date.now()}`;
          let resolvedAttachment = noticeComposerRemoveAttachment ? null : existing?.attachment || null;

          if (noticeComposerPickedFile) {
            const file = noticeComposerPickedFile;
            const lower = file.name.toLowerCase();
            const inferred = lower.endsWith(".pdf")
              ? "PDF"
              : file.type.startsWith("image/")
                ? "IMAGE"
                : file.type.startsWith("audio/")
                  ? "AUDIO"
                  : file.type.startsWith("video/")
                    ? "VIDEO"
                    : "DOCUMENT";
            const mediaId = `notice-att-${Date.now()}`;
            localAttachmentUrls.set(mediaId, URL.createObjectURL(file));
            await saveMediaBlobToIdb(mediaId, file, { fileName: file.name, mimeType: file.type });

            let cloudFileId = "";
            let cloudChunkCount = 0;
            const fb = await initFirebaseSdk();
            if (fb && cloudUser && isAuthorizedCloudAdminEmail(cloudUser.email) && file.size > 0 && file.size <= MAX_CLOUD_FILE_BYTES) {
              const rawBytes = new Uint8Array(await file.arrayBuffer());
              const candidateId = `notice_${noticeId}_${Date.now()}`.replace(/[^a-zA-Z0-9_-]/g, "_");
              cloudChunkCount = await uploadChunksWithRetry(fb, candidateId, rawBytes, file.name, (done, total) => {
                if (submitBtn) submitBtn.textContent = `Uploading ${done}/${total}...`;
              });
              cloudFileId = candidateId;
              await saveMediaBlobToIdb(candidateId, file, { fileName: file.name, mimeType: file.type });
            }

            resolvedAttachment = {
              id: mediaId,
              type: inferred,
              fileName: file.name,
              fileSizeBytes: file.size,
              fileSizeFormatted: formatBytes(file.size),
              url: "",
              title: attTitle || file.name,
              description: "",
              mimeType: file.type || inferMediaMimeType({ type: inferred, fileName: file.name }),
              cloudFileId,
              cloudChunkCount,
              uploadTimestamp: Date.now()
            };
          } else if (remoteUrl) {
            const fallbackName = remoteUrl.split("/").pop()?.split("?")[0] || "Notice_Circular.pdf";
            const inferred = fallbackName.toLowerCase().endsWith(".pdf") ? "PDF" : "DOCUMENT";
            resolvedAttachment = {
              id: `notice-link-${Date.now()}`,
              type: inferred,
              fileName: fallbackName,
              fileSizeBytes: 0,
              fileSizeFormatted: "Cloud Link",
              url: remoteUrl,
              title: attTitle || fallbackName,
              description: "",
              mimeType: inferMediaMimeType({ type: inferred, fileName: fallbackName }),
              cloudFileId: "",
              cloudChunkCount: 0,
              uploadTimestamp: Date.now()
            };
          }

          const now = Date.now();
          const newRecord = {
            id: noticeId,
            title,
            message,
            category,
            isPinned,
            createdByName: existing?.createdByName || getActiveUser().fullName || "ISCEB Administration",
            createdAtMs: existing?.createdAtMs || now,
            updatedAtMs: now,
            attachment: resolvedAttachment
          };
          const others = (state.notices || []).filter((n) => n.id !== noticeId);
          state.notices = normalizeNotices([newRecord, ...others]);
          noticeComposerPickedFile = null;
          noticeComposerRemoveAttachment = false;
          saveState();
          closeModal();
          updateChromeBadges();
          render();

          if (cloudUser && isAuthorizedCloudAdminEmail(cloudUser.email)) {
            await pushCurriculumToFirestore({
              versionTag: state.manifest.versionTag || "v1.6.0",
              versionCode: Number(state.manifest.versionCode || 106) + 1,
              releaseNotes: `Published notice: ${title}`,
              announcement: state.manifest.announcement || "",
              apkVersionName: state.manifest.latestApkVersionName || "1.6",
              apkVersionCode: state.manifest.latestApkVersionCode || 7,
              apkUrl: state.manifest.apkDownloadUrl || FIREBASE_CONFIG.apkDownloadUrl,
              skipPendingSync: true
            });
          } else {
            showToast("Notice published locally. Connect Admin Google Cloud Sync to broadcast to all devices.");
          }
        } catch (err) {
          showToast(`Notice upload error: ${err?.message || err}`, true);
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = existingId ? "Save Notice Changes" : "Publish Notice";
          }
        }
      })();
    } else if (e.target.id === "editStudentProfileForm") {
      const cur = getActiveUser();
      if (isGuestUser() || isAdminUser()) return;
      const updatedName = document.getElementById("editStuName").value.trim();
      const updatedEmail = document.getElementById("editStuEmail").value.trim();
      const updatedMobile = document.getElementById("editStuMobile").value.trim();
      const updatedOrg = document.getElementById("editStuOrg").value.trim();
      const updatedProgram = document.getElementById("editStuProgram").value.trim();
      if (!updatedName || !updatedEmail.includes("@")) {
        showToast("Please enter a valid name and email.", true);
        return;
      }
      const existingIdx = (state.customStudents || []).findIndex((s) => s.id === cur.id);
      const nextPhotoUrl = pendingEditStudentPhotoCleared
        ? ""
        : (pendingEditStudentPhotoDataUrl || cur.photoUrl || "");
      const updatedRecord = {
        ...cur,
        fullName: updatedName,
        email: updatedEmail,
        mobileNumber: updatedMobile,
        organization: updatedOrg,
        enrolledProgram: updatedProgram || GUEST_USER.enrolledProgram,
        photoUrl: nextPhotoUrl
      };
      pendingEditStudentPhotoDataUrl = "";
      pendingEditStudentPhotoCleared = false;
      if (existingIdx >= 0) {
        state.customStudents[existingIdx] = updatedRecord;
      } else {
        state.customStudents = [updatedRecord, ...(state.customStudents || [])];
      }
      state.activeUserId = updatedRecord.id;
      saveState();
      closeModal();
      syncAccountSwitcherOptions();
      showToast("Student profile updated.");
      render();
      if (cloudUser) {
        syncStudentAccountToFirestore(updatedRecord, { allowEmptyPhoto: !updatedRecord.photoUrl });
      }
    } else if (e.target.id === "aboutIscebEditForm") {
      if (!isAdminUser()) return;
      const parsedEmails = parseAboutContactLines(document.getElementById("aboutEmail")?.value);
      const parsedPhones = parseAboutContactLines(document.getElementById("aboutPhone")?.value);
      const parsedCoreValues = parseAboutItemsFromTextarea(document.getElementById("aboutCoreValues")?.value);
      const parsedFocusAreas = parseAboutItemsFromTextarea(document.getElementById("aboutFocusAreas")?.value);
      state.aboutIsceb = normalizeAboutIsceb({
        ...state.aboutIsceb,
        aboutVersion: DEFAULT_ABOUT_ISCEB_VERSION,
        organizationName: document.getElementById("aboutOrgName")?.value.trim() || DEFAULT_ABOUT_ISCEB.organizationName,
        tagline: document.getElementById("aboutTagline")?.value.trim() || DEFAULT_ABOUT_ISCEB.tagline,
        establishedLabel: document.getElementById("aboutEstLabel")?.value.trim() || DEFAULT_ABOUT_ISCEB.establishedLabel,
        overview: document.getElementById("aboutOverview")?.value.trim() || DEFAULT_ABOUT_ISCEB.overview,
        mission: document.getElementById("aboutMission")?.value.trim() || DEFAULT_ABOUT_ISCEB.mission,
        vision: document.getElementById("aboutVision")?.value.trim() || DEFAULT_ABOUT_ISCEB.vision,
        coreValues: parsedCoreValues.length ? parsedCoreValues : DEFAULT_ABOUT_ISCEB.coreValues,
        focusAreasIntro: document.getElementById("aboutFocusIntro")?.value.trim() || DEFAULT_ABOUT_ISCEB.focusAreasIntro,
        focusAreas: parsedFocusAreas.length ? parsedFocusAreas : DEFAULT_ABOUT_ISCEB.focusAreas,
        teamSummary: document.getElementById("aboutTeamSummary")?.value.trim() || DEFAULT_ABOUT_ISCEB.teamSummary,
        headquarters: document.getElementById("aboutHQ")?.value.trim() || DEFAULT_ABOUT_ISCEB.headquarters,
        officialWebsite: document.getElementById("aboutWeb")?.value.trim() || DEFAULT_ABOUT_ISCEB.officialWebsite,
        contactEmails: parsedEmails.length ? parsedEmails : DEFAULT_ABOUT_ISCEB.contactEmails,
        contactPhones: parsedPhones.length ? parsedPhones : DEFAULT_ABOUT_ISCEB.contactPhones,
        contactEmail: parsedEmails[0] || DEFAULT_ABOUT_ISCEB.contactEmail,
        contactPhone: parsedPhones[0] || DEFAULT_ABOUT_ISCEB.contactPhone
      });
      saveState();
      closeModal();
      if (cloudUser) {
        pushCurriculumToFirestore({
          versionTag: state.manifest.versionTag || "v1.6.0",
          versionCode: Number(state.manifest.versionCode || 106) + 1,
          releaseNotes: "Updated About ISCEB profile",
          announcement: state.manifest.announcement || "",
          apkVersionName: state.manifest.latestApkVersionName || "1.6",
          apkVersionCode: state.manifest.latestApkVersionCode || 7,
          apkUrl: state.manifest.apkDownloadUrl || FIREBASE_CONFIG.apkDownloadUrl,
          skipPendingSync: true
        });
      } else {
        showToast("Saved About ISCEB locally. Sign in with Google Cloud Sync to push to all devices.");
        render();
      }
    } else if (e.target.id === "discussionQuestionForm") {
      const user = getActiveUser();
      if (isGuestUser(user) && !isAdminUser()) {
        showToast("Register or sign in on Profile first to ask a question.", true);
        return;
      }
      if (!canActiveUserRecordActivity(user)) {
        showToast(getActivityBlockedMessage("asking questions"), true);
        return;
      }
      const title = (document.getElementById("discussionTitleInput")?.value || "").trim();
      const question = (document.getElementById("discussionBodyInput")?.value || "").trim();
      const moduleTag = (document.getElementById("discussionModuleTagInput")?.value || "General SCM").trim();
      if (!title || !question) {
        showToast("Please enter both a question headline and details.", true);
        return;
      }
      const now = Date.now();
      const thread = {
        id: `thread-${now}-${Math.random().toString(36).slice(2, 6)}`,
        title: title.slice(0, 300),
        question: question.slice(0, 5000),
        moduleTag: (moduleTag || "General SCM").slice(0, 120),
        authorUid: cloudUser?.uid || user.id,
        authorName: (user.fullName || cloudUser?.displayName || "ISCEB Student").slice(0, 160),
        authorRole: isAdminUser() ? "ADMIN" : (user.role === "TEACHER" ? "TEACHER" : "STUDENT"),
        isResolved: false,
        timestampMs: now,
        updatedAtMs: now,
        replies: []
      };
      state.discussions = normalizeDiscussions([thread, ...(state.discussions || [])]);
      saveState();
      closeModal();
      updateChromeBadges();
      render();
      if (cloudUser) {
        syncDiscussionThreadToFirestore(thread);
      }
      showToast("Question posted to ISCEB Discussion Box.");
    }
  });
}

async function handleAdminMediaFilesSelected(cid, forcedType, files) {
  if (!isAdminUser()) {
    showToast("Admin login required to upload class media.", true);
    return;
  }
  const cls = state.classes.find((c) => c.id === cid);
  if (!cls || !files || !files.length) return;

  const stagedEntries = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const lower = file.name.toLowerCase();
    const inferred = lower.endsWith(".pdf")
      ? "PDF"
      : (forcedType || (
        file.type.startsWith("image/") ? "IMAGE"
          : file.type.startsWith("audio/") ? "AUDIO"
          : file.type.startsWith("video/") ? "VIDEO"
          : "DOCUMENT"
      ));
    const mediaId = `pc-media-${Date.now()}-${i}`;
    localAttachmentUrls.set(mediaId, URL.createObjectURL(file));
    await saveMediaBlobToIdb(mediaId, file, { fileName: file.name, mimeType: file.type });

    const mediaObj = {
      id: mediaId,
      type: inferred,
      title: file.name.replace(/\.[^.]+$/, ""),
      fileName: file.name,
      fileSizeBytes: file.size,
      fileSizeFormatted: formatBytes(file.size),
      url: "",
      uploadTimestamp: Date.now(),
      description: "",
      mimeType: file.type || inferMediaMimeType({ type: inferred, fileName: file.name }),
      cloudFileId: "",
      cloudChunkCount: 0
    };
    recentlyUploadedMediaIds.set(mediaId, Date.now());
    if (inferred === "PDF") cls.pdfMedia = mediaObj;
    if (inferred === "AUDIO") cls.audioMedia = mediaObj;
    if (inferred === "VIDEO") cls.videoMedia = mediaObj;
    cls.attachments = [...(cls.attachments || []), mediaObj];
    stagedEntries.push({ file, mediaObj, index: i });
  }

  adminUploadStatusBanner = {
    classId: cid,
    text: `Preparing ${files.length} file(s) for Firebase Cloud Sync...`,
    isError: false,
    isDone: false
  };
  saveState();
  render();

  const fb = await initFirebaseSdk();
  const canCloudSync = Boolean(fb && cloudUser);
  const isCloudAdminAccount = canCloudSync && isAuthorizedCloudAdminEmail(cloudUser.email);
  let cloudSyncedCount = 0;
  let largeLocalOnlyCount = 0;
  let cloudErrorMsg = "";
  let isPermissionError = false;

  if (canCloudSync && !isCloudAdminAccount) {
    cloudErrorMsg = `Connected Google account (${cloudUser.email}) is not an Admin Gmail. Sign in with www.mdnafiulislam@gmail.com or amirul.islam@isceb.org.`;
    isPermissionError = true;
  }

  isUploadingAdminMedia = true;
  try {
    for (const entry of stagedEntries) {
      if (isPermissionError) break;
      const { file, mediaObj, index } = entry;
      if (canCloudSync && file.size > 0 && file.size <= MAX_CLOUD_FILE_BYTES) {
        try {
          const updateBanner = (txt) => {
            adminUploadStatusBanner = { classId: cid, text: txt, isError: false, isDone: false };
            const bannerTextEl = document.getElementById("adminUploadStatusBannerText");
            if (bannerTextEl) bannerTextEl.textContent = txt;
          };
          const initialMsg = `Uploading ${file.name} (${index + 1}/${files.length}) to Cloud...`;
          updateBanner(initialMsg);
          showToast(initialMsg);

          const rawBytes = new Uint8Array(await file.arrayBuffer());
          const candidateId = `pc_${cid}_${index}_${Date.now()}`.replace(/[^a-zA-Z0-9_-]/g, "_");
          const chunkCount = await uploadChunksWithRetry(fb, candidateId, rawBytes, file.name, (done, total) => {
            const pct = total > 0 ? Math.round((done / total) * 100) : 100;
            updateBanner(`Uploading ${file.name} (${index + 1}/${files.length}) — Part ${done}/${total} (${pct}%)... Keep app open`);
          });
          mediaObj.cloudFileId = candidateId;
          mediaObj.cloudChunkCount = chunkCount;
          recentlyUploadedMediaIds.set(mediaObj.id, Date.now());
          await saveMediaBlobToIdb(candidateId, file, { fileName: file.name, mimeType: file.type });
          saveState();

          updateBanner(`Publishing ${file.name} (${index + 1}/${files.length}) to Student Panel...`);
          const published = await pushCurriculumToFirestore({
            versionTag: state.manifest.versionTag || "v1.6.0",
            versionCode: Number(state.manifest.versionCode || 106) + 1,
            releaseNotes: `Uploaded ${file.name} to Lecture ${cls.lectureCode}`,
            announcement: state.manifest.announcement || "",
            apkVersionName: state.manifest.latestApkVersionName || "1.6",
            apkVersionCode: state.manifest.latestApkVersionCode || 7,
            apkUrl: state.manifest.apkDownloadUrl || FIREBASE_CONFIG.apkDownloadUrl,
            skipPendingSync: true
          });
          if (published) {
            cloudSyncedCount += 1;
          } else {
            cloudErrorMsg = "Catalog update failed after uploading chunks. Tap 'Sync Local Files to Cloud' to retry.";
          }
        } catch (err) {
          const rawMsg = String(err?.message || "Upload interrupted");
          if (rawMsg.toLowerCase().includes("permission") || rawMsg.toLowerCase().includes("insufficient")) {
            isPermissionError = true;
          }
          cloudErrorMsg = rawMsg;
        }
      } else if (file.size > MAX_CLOUD_FILE_BYTES) {
        largeLocalOnlyCount += 1;
      }
    }
  } finally {
    isUploadingAdminMedia = false;
  }

  if (cloudSyncedCount > 0 && !cloudErrorMsg && largeLocalOnlyCount === 0) {
    adminUploadStatusBanner = {
      classId: cid,
      text: `Uploaded & Cloud Synced (${cloudSyncedCount} file(s)) — permanently saved in Cloud & visible to all students!`,
      isError: false,
      isDone: true
    };
    showToast(`Uploaded & synced ${cloudSyncedCount} file(s)! All student phones can open them now.`);
    render();
  } else if (cloudErrorMsg) {
    adminUploadStatusBanner = {
      classId: cid,
      text: isPermissionError
        ? `Cloud permission error (${cloudErrorMsg}). Connect Admin Gmail above.`
        : `${cloudSyncedCount ? `${cloudSyncedCount} file(s) synced. ` : ""}Remaining file paused (${cloudErrorMsg}). Tap 'Sync Local Files to Cloud' above to finish.`,
      isError: true,
      isDone: false
    };
    render();
    if (isPermissionError) {
      openModal(
        "Google Admin Sync Required",
        `<div style="display: grid; gap: 12px; font-size: 13.5px;">
          <div style="background: #FEE2E2; border: 1px solid #FCA5A5; border-radius: 10px; padding: 12px; color: #991B1B;">
            <strong>Cloud upload permission denied (${escapeHtml(cloudErrorMsg)}).</strong><br/>
            Connected Google account: <strong>${escapeHtml(cloudUser?.email || "None")}</strong>
          </div>
          <p style="margin: 0; color: var(--muted);">
            Your file is saved safely on this device. Connect <strong>Google Cloud Sync</strong> with your Admin email (<strong>www.mdnafiulislam@gmail.com</strong> or <strong>amirul.islam@isceb.org</strong>) so it uploads to every student's phone automatically.
          </p>
          <button type="button" class="btn btn-gold" data-modal-action="connect-google-and-sync-pending">
            Connect Admin Google Account &amp; Sync Now
          </button>
        </div>`
      );
    } else {
      showToast(`Upload note: ${cloudErrorMsg}. Tap 'Sync Local Files to Cloud' to finish.`, true);
    }
  } else if (!canCloudSync) {
    adminUploadStatusBanner = {
      classId: cid,
      text: "Saved in Class Study Materials on this device. Connect Google Cloud Sync above to push to students.",
      isError: false,
      isDone: false
    };
    render();
    openModal(
      "Connect Google Cloud to Push to Students",
      `<div style="display: grid; gap: 12px; font-size: 13.5px;">
        <div style="background: #FEF3C7; border: 1px solid #FDE68A; border-radius: 10px; padding: 12px; color: #92400E;">
          <strong>Saved on this device only.</strong><br/>
          Because Google Cloud Sync is not connected yet, student phones cannot open this file until you sign in with Admin Gmail.
        </div>
        <button type="button" class="btn btn-gold" data-modal-action="connect-google-and-sync-pending">
          Sign in with Google &amp; Upload to Students Now
        </button>
      </div>`
    );
  } else if (largeLocalOnlyCount > 0) {
    adminUploadStatusBanner = {
      classId: cid,
      text: `${cloudSyncedCount ? `${cloudSyncedCount} file(s) synced. ` : ""}File(s) >18 MB cannot sync via Firestore chunks. Use 'Attach Shared HTTPS Link' below.`,
      isError: true,
      isDone: false
    };
    showToast(`File(s) >18 MB cannot sync via Firestore chunks. Use 'Attach HTTPS Link' for student phones.`, true);
    render();
  } else {
    render();
  }
}

async function syncAllPendingLocalMediaToCloud(options = {}) {
  const { targetClassId = "", skipPublish = false, silentNoOp = false } = options || {};
  if (!isAdminUser() || isSyncingPendingMedia) return 0;
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) {
    if (!silentNoOp) await signInWithGoogleCloud();
    return 0;
  }
  if (!isAuthorizedCloudAdminEmail(cloudUser.email)) {
    if (!silentNoOp) showToast(`Sign in with Admin Google account (www.mdnafiulislam@gmail.com) instead of ${cloudUser.email}.`, true);
    return 0;
  }

  isSyncingPendingMedia = true;
  isUploadingAdminMedia = true;
  let synced = 0;
  let lastSyncedClassCode = "";
  try {
    const classesToScan = targetClassId
      ? state.classes.filter((c) => c.id === targetClassId)
      : state.classes;

    for (const cls of classesToScan) {
      const targets = getUniqueClassMaterials(cls).filter((m) => !isCloudSyncedMedia(m));
      for (let i = 0; i < targets.length; i++) {
        const m = targets[i];
        const blob = await findMediaBlobForAttachmentInIdb(m);
        if (!blob || blob.size === 0 || blob.size > MAX_CLOUD_FILE_BYTES) continue;
        try {
          const updateSyncBanner = (txt) => {
            if (!targetClassId || targetClassId === cls.id) {
              adminUploadStatusBanner = { classId: cls.id, text: txt, isError: false, isDone: false };
              const bannerTextEl = document.getElementById("adminUploadStatusBannerText");
              if (bannerTextEl) bannerTextEl.textContent = txt;
            }
          };
          const fileLabel = m.fileName || m.title || "file";
          updateSyncBanner(`Syncing ${fileLabel} (${i + 1}/${targets.length}) to Cloud...`);
          const rawBytes = new Uint8Array(await blob.arrayBuffer());
          const candidateId = `pc_${cls.id}_${i}_${Date.now()}`.replace(/[^a-zA-Z0-9_-]/g, "_");
          const chunkCount = await uploadChunksWithRetry(fb, candidateId, rawBytes, fileLabel, (done, total) => {
            const pct = total > 0 ? Math.round((done / total) * 100) : 100;
            updateSyncBanner(`Syncing ${fileLabel} — Part ${done}/${total} (${pct}%)... Keep app open`);
          });
          const patchMedia = (item) => {
            if (!item || item.id !== m.id) return;
            item.cloudFileId = candidateId;
            item.cloudChunkCount = chunkCount;
            item.fileSizeBytes = blob.size;
            item.fileSizeFormatted = formatBytes(blob.size);
          };
          patchMedia(cls.pdfMedia);
          patchMedia(cls.audioMedia);
          patchMedia(cls.videoMedia);
          (cls.attachments || []).forEach(patchMedia);
          recentlyUploadedMediaIds.set(m.id, Date.now());
          if (m.id) await saveMediaBlobToIdb(m.id, blob, { fileName: m.fileName, mimeType: blob.type });
          await saveMediaBlobToIdb(candidateId, blob, { fileName: m.fileName, mimeType: blob.type });
          saveState();
          synced += 1;
          lastSyncedClassCode = cls.lectureCode || cls.id;
          if (!skipPublish) {
            updateSyncBanner(`Publishing ${fileLabel} to Student Panel...`);
            await pushCurriculumToFirestore({
              versionTag: state.manifest.versionTag || "v1.6.0",
              versionCode: Number(state.manifest.versionCode || 106) + 1,
              releaseNotes: `Synced ${fileLabel} (Lecture ${lastSyncedClassCode})`,
              announcement: state.manifest.announcement || "",
              apkVersionName: state.manifest.latestApkVersionName || "1.6",
              apkVersionCode: state.manifest.latestApkVersionCode || 7,
              apkUrl: state.manifest.apkDownloadUrl || FIREBASE_CONFIG.apkDownloadUrl,
              skipPendingSync: true
            });
          }
        } catch (err) {
          if (!silentNoOp) showToast(`Cloud upload error: ${err?.message || err}`, true);
        }
      }
    }
    if (!targetClassId) {
      for (const notice of state.notices || []) {
        const att = notice.attachment;
        if (!att || isCloudSyncedMedia(att)) continue;
        const blob = await findMediaBlobForAttachmentInIdb(att);
        if (!blob || blob.size === 0 || blob.size > MAX_CLOUD_FILE_BYTES) continue;
        try {
          const rawBytes = new Uint8Array(await blob.arrayBuffer());
          const candidateId = `notice_${notice.id}_sync_${Date.now()}`.replace(/[^a-zA-Z0-9_-]/g, "_");
          const chunkCount = await uploadChunksWithRetry(fb, candidateId, rawBytes, att.fileName || "notice_file");
          att.cloudFileId = candidateId;
          att.cloudChunkCount = chunkCount;
          await saveMediaBlobToIdb(candidateId, blob, { fileName: att.fileName, mimeType: blob.type });
          saveState();
          synced += 1;
        } catch (err) {
          if (!silentNoOp) showToast(`Notice attachment sync error: ${err?.message || err}`, true);
        }
      }
    }
    if (synced > 0) {
      if (targetClassId) {
        adminUploadStatusBanner = {
          classId: targetClassId,
          text: `Synced & published ${synced} pending file(s) to Cloud!`,
          isError: false,
          isDone: true
        };
      }
      if (!silentNoOp) {
        showToast(`Synced ${synced} pending file(s) to Cloud!`);
        render();
      }
    } else if (!silentNoOp) {
      showToast("No cached local files <= 18 MB found on this device. Tap 'Re-upload & Sync' on any missing item.", true);
      render();
    }
  } finally {
    isSyncingPendingMedia = false;
    isUploadingAdminMedia = false;
  }
  return synced;
}

async function syncPendingLocalClassMediaToCloud(cid) {
  return syncAllPendingLocalMediaToCloud({ targetClassId: cid, skipPublish: false, silentNoOp: false });
}

async function repairSingleBrokenMedia(mediaId, file, explicitClassId = "") {
  if (!isAdminUser() || !file) return;
  const fb = await initFirebaseSdk();
  if (!fb || !cloudUser) {
    showToast("Sign in with Admin Google Cloud Sync first before repairing a cloud file.", true);
    return;
  }
  if (!isAuthorizedCloudAdminEmail(cloudUser.email)) {
    showToast(`Sign in with Admin Gmail (www.mdnafiulislam@gmail.com) instead of ${cloudUser.email}.`, true);
    return;
  }
  if (file.size === 0 || file.size > MAX_CLOUD_FILE_BYTES) {
    showToast("File must be non-empty and <= 18 MB for direct Firestore sync (or use HTTPS link).", true);
    return;
  }

  let targetCls = explicitClassId ? state.classes.find((c) => c.id === explicitClassId) : null;
  if (!targetCls) {
    targetCls = state.classes.find((c) =>
      getUniqueClassMaterials(c).some((m) => (m.id || "") === mediaId)
    );
  }
  if (!targetCls) {
    showToast("Could not locate target lecture for this file.", true);
    return;
  }

  isUploadingAdminMedia = true;
  try {
    adminUploadStatusBanner = {
      classId: targetCls.id,
      text: `Uploading ${file.name} to Cloud...`,
      isError: false,
      isDone: false
    };
    render();
    showToast(`Uploading & repairing ${file.name} in Firebase Cloud...`);
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    const candidateId = `pc_${targetCls.id}_rep_${Date.now()}`.replace(/[^a-zA-Z0-9_-]/g, "_");
    const chunkCount = await uploadChunksWithRetry(fb, candidateId, rawBytes, file.name, (done, total) => {
      const pct = total > 0 ? Math.round((done / total) * 100) : 100;
      const msg = `Uploading ${file.name} — Part ${done}/${total} (${pct}%)... Keep app open`;
      adminUploadStatusBanner = { classId: targetCls.id, text: msg, isError: false, isDone: false };
      const bannerTextEl = document.getElementById("adminUploadStatusBannerText");
      if (bannerTextEl) bannerTextEl.textContent = msg;
    });
    const localBlobUrl = URL.createObjectURL(file);
    const applyPatch = (item) => {
      if (!item || (mediaId && item.id !== mediaId)) return;
      item.fileName = file.name;
      item.fileSizeBytes = file.size;
      item.fileSizeFormatted = formatBytes(file.size);
      item.mimeType = file.type || inferMediaMimeType({ type: item.type, fileName: file.name });
      item.url = "";
      item.uploadTimestamp = Date.now();
      item.cloudFileId = candidateId;
      item.cloudChunkCount = chunkCount;
    };
    applyPatch(targetCls.pdfMedia);
    applyPatch(targetCls.audioMedia);
    applyPatch(targetCls.videoMedia);
    (targetCls.attachments || []).forEach(applyPatch);
    if (mediaId) recentlyUploadedMediaIds.set(mediaId, Date.now());

    if (mediaId) {
      localAttachmentUrls.set(mediaId, localBlobUrl);
      await saveMediaBlobToIdb(mediaId, file, { fileName: file.name, mimeType: file.type });
    }
    await saveMediaBlobToIdb(candidateId, file, { fileName: file.name, mimeType: file.type });
    saveState();

    const published = await pushCurriculumToFirestore({
      versionTag: state.manifest.versionTag || "v1.6.0",
      versionCode: Number(state.manifest.versionCode || 106) + 1,
      releaseNotes: `Synced ${file.name} to Lecture ${targetCls.lectureCode}`,
      announcement: state.manifest.announcement || "",
      apkVersionName: state.manifest.latestApkVersionName || "1.6",
      apkVersionCode: state.manifest.latestApkVersionCode || 7,
      apkUrl: state.manifest.apkDownloadUrl || FIREBASE_CONFIG.apkDownloadUrl,
      skipPendingSync: true
    });
    if (published) {
      adminUploadStatusBanner = {
        classId: targetCls.id,
        text: `${file.name} synced & published to Cloud!`,
        isError: false,
        isDone: true
      };
      showToast(`${file.name} is now synced to Cloud and ready on all student phones!`);
      render();
    }
  } catch (err) {
    adminUploadStatusBanner = {
      classId: targetCls.id,
      text: `Repair upload failed (${err?.message || err}). Retry above.`,
      isError: true,
      isDone: false
    };
    showToast(`Repair upload failed: ${err?.message || err}.`, true);
    render();
  } finally {
    isUploadingAdminMedia = false;
  }
}

async function promotePersonalAttachmentToCloud(cid, attId) {
  if (!isAdminUser()) return;
  const cur = getClassProgress(cid);
  const att = (cur.localAttachments || []).find((a) => a.id === attId);
  if (!att) return;

  const blob = localAttachmentBlobs.get(attId) || (await loadMediaBlobFromIdb(attId));
  if (!blob) {
    showToast("Cached file not found on this device. Upload it below in Admin Media Upload Center.", true);
    return;
  }

  const mimeType = att.type || blob.type || inferMediaMimeType({ fileName: att.name });
  const promotedFile = new File([blob], att.name || "study-material.pdf", { type: mimeType });
  const beforeCount = (state.classes.find((c) => c.id === cid)?.attachments || []).length;
  await handleAdminMediaFilesSelected(cid, "", [promotedFile]);
  const afterCount = (state.classes.find((c) => c.id === cid)?.attachments || []).length;
  if (afterCount > beforeCount) {
    const latestProg = getClassProgress(cid);
    updateClassProgress(cid, {
      localAttachments: (latestProg.localAttachments || []).filter((a) => a.id !== attId)
    });
    render();
  }
}

async function adminSetStudentApproval({ uid = "", localId = "", email = "", name = "Student", approved = true }) {
  if (!isAdminUser()) {
    showToast("Admin sign-in required to approve or reject students.", true);
    return;
  }
  const nextStatus = approved ? "ACTIVE" : "SUSPENDED";
  const normEmail = String(email || "").trim().toLowerCase();

  let resolvedUid = String(uid || "").trim();
  if (!resolvedUid && Array.isArray(cloudRegisteredUsers)) {
    const matchedCloud = cloudRegisteredUsers.find((r) => {
      const sameEmail = Boolean(normEmail && String(r.email || "").trim().toLowerCase() === normEmail);
      const sameId = Boolean(localId && (r.uid === localId || r.id === localId));
      return sameEmail || sameId;
    });
    if (matchedCloud?.uid) resolvedUid = matchedCloud.uid;
  }

  if (Array.isArray(state.customStudents)) {
    state.customStudents = state.customStudents.map((s) => {
      const sameId = Boolean(localId && s.id === localId);
      const sameEmail = Boolean(normEmail && String(s.email || "").trim().toLowerCase() === normEmail);
      const sameUid = Boolean(resolvedUid && (s.uid === resolvedUid || s.id === resolvedUid));
      if (sameId || sameEmail || sameUid) {
        return { ...s, accountStatus: nextStatus, isVerified: Boolean(approved) };
      }
      return s;
    });
  }

  if (Array.isArray(cloudRegisteredUsers)) {
    cloudRegisteredUsers = cloudRegisteredUsers.map((r) => {
      const sameUid = Boolean(resolvedUid && r.uid === resolvedUid);
      const sameEmail = Boolean(normEmail && String(r.email || "").trim().toLowerCase() === normEmail);
      if (sameUid || sameEmail) {
        return { ...r, accountStatus: nextStatus, isVerified: Boolean(approved) };
      }
      return r;
    });
  }

  saveState();
  syncAccountSwitcherOptions();
  updateChromeBadges();
  render();

  const fb = await initFirebaseSdk();
  if (fb && cloudUser && isAuthorizedCloudAdminEmail(cloudUser.email) && resolvedUid) {
    try {
      const { doc, getDoc, updateDoc, serverTimestamp } = fb.fsMod;
      const userRef = doc(fb.db, "users", resolvedUid);
      try {
        await updateDoc(userRef, {
          accountStatus: nextStatus,
          isVerified: Boolean(approved),
          updatedAt: serverTimestamp()
        });
      } catch (firstErr) {
        const existingSnap = await getDoc(userRef);
        if (existingSnap.exists()) {
          const d = existingSnap.data() || {};
          await updateDoc(userRef, {
            uid: d.uid || resolvedUid,
            studentId: (d.studentId && String(d.studentId).length >= 4) ? d.studentId : `ISCEB-2026-${resolvedUid.slice(0, 6).toUpperCase()}`,
            fullName: d.fullName || name || "ISCEB Learner",
            email: d.email || email || `${resolvedUid}@isceb.org`,
            role: d.role || "STUDENT",
            enrolledProgram: d.enrolledProgram || GUEST_USER.enrolledProgram,
            assignedModuleIds: Array.isArray(d.assignedModuleIds) ? d.assignedModuleIds : [],
            accountStatus: nextStatus,
            isVerified: Boolean(approved),
            updatedAt: serverTimestamp()
          });
        } else {
          throw firstErr;
        }
      }
      showToast(
        approved
          ? `${name} approved & added to the official ISCEB Student List (Synced Live).`
          : `${name} suspended / removed from approved ISCEB Student access.`
      );
      return;
    } catch (err) {
      showToast(`Updated locally; Firestore sync note: ${err?.message || err}`, true);
      return;
    }
  }

  if (!resolvedUid && cloudUser && isAuthorizedCloudAdminEmail(cloudUser?.email)) {
    const localMatch = (state.customStudents || []).find(
      (s) => (localId && s.id === localId) || (normEmail && String(s.email || "").trim().toLowerCase() === normEmail)
    );
    const isStuAdminEmail = normEmail === "www.mdnafiulislam@gmail.com" || normEmail === "amirul.islam@isceb.org";
    if (localMatch && !isStuAdminEmail) {
      await pushLocalStudentToFirestoreByAdmin(localMatch, {
        silent: false,
        accountStatusOverride: nextStatus,
        isVerifiedOverride: Boolean(approved)
      });
      return;
    }
  }

  if (resolvedUid && (!cloudUser || !isAuthorizedCloudAdminEmail(cloudUser?.email))) {
    showToast("Updated on this device only. Sign in with Google Cloud Sync (Admin email) so this approval applies to the student's phone too!", true);
    return;
  }

  showToast(
    approved
      ? `${name} approved & added to the official ISCEB Student List.`
      : `${name} access suspended.`
  );
}

setupListeners();
rehydrateVerifiedAdminSession();
render();
fetchVersionJson();
initFirebaseSdk();
