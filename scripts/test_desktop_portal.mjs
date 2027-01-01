import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  AVAILABLE_USERS,
  DEFAULT_ABOUT_ISCEB,
  DEFAULT_DEVELOPER,
  DEFAULT_FOUNDER,
  DEFAULT_MEMBERS,
  FIREBASE_CONFIG,
  INITIAL_ASSIGNMENTS,
  INITIAL_CLASSES,
  INITIAL_EXAMS,
  INITIAL_MODULES,
  MAX_CLOUD_FILE_BYTES,
  buildFirestoreCatalogPayload,
  buildFirestoreExamAttemptPayload,
  buildFirestoreManifestPayload,
  buildFirestoreStudentProgressPayload,
  buildFirestoreUserAccountPayload,
  evaluateCertificateEligibility,
  isCloudSyncedMedia,
  normalizeAboutIsceb,
  normalizeDiscussions,
  normalizeNotices,
  DEFAULT_DISCUSSIONS,
  DEFAULT_NOTICES,
  buildFirestoreDiscussionReplyPayload,
  buildFirestoreDiscussionThreadPayload,
  parseMcqQuestionsFromText,
  splitBytesIntoLessonFileChunks
} from "../public/desktop/curriculum-data.js";
import {
  ADMIN_AMIRUL_ID,
  ADMIN_NAFIUL_ID,
  DESKTOP_AUTH_STORAGE_KEY,
  createDesktopAdminAuthStore,
  getOrderedAdmins,
  getStudentSwitcherUsers,
  normalizePhoneToE164,
  officialAdminEmail,
  officialAdminPhoneDisplay,
  officialAdminPhoneE164,
  officialAdminPhoneMaskedHint,
  validateDesktopPasswordStrength
} from "../public/desktop/desktop-auth.js";
import { generateQrMatrix, renderQrSvg } from "../public/qr.js";

test("Desktop curriculum preserves exact 12 modules and 48 lectures split Part 1 (28) and Part 2 (20)", () => {
  assert.equal(INITIAL_MODULES.length, 12);
  assert.equal(INITIAL_CLASSES.length, 48);

  const part1Modules = new Set(INITIAL_MODULES.filter((m) => m.part === "PART_1_BASIC").map((m) => m.id));
  const part2Modules = new Set(INITIAL_MODULES.filter((m) => m.part === "PART_2_ADVANCE").map((m) => m.id));
  assert.equal(part1Modules.size, 6);
  assert.equal(part2Modules.size, 6);

  const part1Classes = INITIAL_CLASSES.filter((c) => part1Modules.has(c.moduleId));
  const part2Classes = INITIAL_CLASSES.filter((c) => part2Modules.has(c.moduleId));
  assert.equal(part1Classes.length, 28);
  assert.equal(part2Classes.length, 20);
});

test("Desktop role integrity separates Founder Md. Amirul Islam and Developer Md. Nafiul Islam Nahin in exact order", () => {
  assert.equal(DEFAULT_FOUNDER.name, "Md. Amirul Islam");
  assert.equal(DEFAULT_FOUNDER.designation, "Founder of ISCEB");
  assert.equal(DEFAULT_DEVELOPER.name, "Md. Nafiul Islam Nahin");
  assert.equal(DEFAULT_DEVELOPER.designation, "Developer of ISCEB App");
  assert.ok(!DEFAULT_DEVELOPER.designation.includes("Founder"));

  const admins = getOrderedAdmins(AVAILABLE_USERS);
  assert.equal(admins.length, 2);
  assert.equal(admins[0].id, ADMIN_AMIRUL_ID);
  assert.equal(admins[0].fullName, "Md. Amirul Islam");
  assert.equal(admins[1].id, ADMIN_NAFIUL_ID);
  assert.equal(admins[1].fullName, "Md. Nafiul Islam Nahin");

  const students = getStudentSwitcherUsers(AVAILABLE_USERS);
  assert.equal(students.length, 3);
  assert.ok(students.every((u) => u.role === "STUDENT"));
  assert.deepEqual(
    students.map((u) => u.fullName),
    ["Ayman Rahman", "Arham Hossain", "Zayan Ahmed"]
  );
});

test("Desktop ISCEB Members directory enforces exact 1..8 order, portraits, and full bios", () => {
  assert.equal(DEFAULT_MEMBERS.length, 8);
  assert.deepEqual(
    DEFAULT_MEMBERS.map((m) => m.displayOrder),
    [1, 2, 3, 4, 5, 6, 7, 8]
  );
  assert.deepEqual(
    DEFAULT_MEMBERS.map((m) => m.fullName),
    [
      "Hasina Akter Khan",
      "Md. Amirul Islam",
      "MD. MASUDUR RAHMAN",
      "Shah Mohammad Asif Mahmud",
      "Mr. Md. Mashiur Rahman",
      "Shajibul Hasan",
      "Tonmoy Khan",
      "Md. Nafiul Islam Nahin"
    ]
  );
  assert.equal(DEFAULT_DEVELOPER.headline, "Developer | Supply Chain Management Enthusiast | Aspiring Corporate Professional");
  assert.equal(DEFAULT_DEVELOPER.personalPhilosophy, "Learn Continuously, Think Strategically, and Grow Professionally.");
  for (const member of DEFAULT_MEMBERS) {
    assert.ok(member.photoUrl.startsWith("./") && member.photoUrl.endsWith(".webp"));
    const diskPath = `./public/desktop/${member.photoUrl.slice(2)}`;
    assert.ok(fs.existsSync(diskPath), `Missing desktop member photo: ${diskPath}`);
    assert.ok(member.biography.length > 80, `Incomplete biography for ${member.fullName}`);
  }
});

test("Desktop assessments preserve exact marks allocation", () => {
  const byId = Object.fromEntries(INITIAL_EXAMS.map((e) => [e.id, e]));
  assert.equal(byId["exam-mod-1"].totalMarks, 20);
  assert.equal(byId["exam-mod-2"].totalMarks, 25);
  assert.equal(byId["exam-mod-3"].totalMarks, 30);
  assert.equal(byId["exam-mod-6"].totalMarks, 25);
  assert.equal(byId["exam-final"].totalMarks, 100);

  const finalAsg = INITIAL_ASSIGNMENTS.find((a) => a.id === "asg-12-final-project");
  assert.ok(finalAsg);
  assert.equal(finalAsg.maxMarks, 50);
  assert.equal(finalAsg.isFinalProject, true);
});

test("Firestore payload builders strictly comply with firestore.rules create/update schemas", () => {
  const tsToken = { _type: "serverTimestamp" };
  const createManifest = buildFirestoreManifestPayload({
    authorUid: "admin-uid-123",
    versionCode: 106,
    versionTag: "v1.5.1",
    publishedBy: "Md. Nafiul Islam Nahin (Developer of ISCEB App)",
    releaseNotes: "Desktop & Android sync release",
    announcement: "Live Class",
    latestApkVersionCode: 6,
    latestApkVersionName: "1.5",
    apkDownloadUrl: FIREBASE_CONFIG.apkDownloadUrl,
    isCreate: true,
    serverTimestampToken: tsToken
  });

  const requiredCreateKeys = [
    "authorUid", "versionCode", "versionTag", "publishedTimestamp",
    "publishedBy", "releaseNotes", "minSupportedAppVersion",
    "latestApkVersionCode", "latestApkVersionName", "apkDownloadUrl",
    "createdAt", "updatedAt"
  ];
  for (const k of requiredCreateKeys) {
    assert.ok(k in createManifest, `Missing required manifest key: ${k}`);
  }

  const updateCatalog = buildFirestoreCatalogPayload({
    authorUid: "admin-uid-123",
    versionCode: 106,
    modules: INITIAL_MODULES,
    classes: INITIAL_CLASSES.map((c, i) =>
      i === 0 ? { ...c, pdfMedia: { id: "m1", type: "PDF", fileName: "Guide.pdf", cloudFileId: "cf1", cloudChunkCount: 1 } } : c
    ),
    isCreate: false,
    serverTimestampToken: tsToken
  });
  assert.ok(!("authorUid" in updateCatalog), "Update payload must not mutate authorUid");
  assert.ok(!("createdAt" in updateCatalog), "Update payload must not mutate createdAt");
  assert.equal(updateCatalog.modules.length, 12);
  assert.equal(updateCatalog.classes.length, 48);
  assert.equal(updateCatalog.classes[0].pdfMedia.cloudFileId, "cf1");
});

test("Self-contained QR generator renders valid ISO finder patterns and SVG for permanent download URLs", () => {
  const url = "https://mdnafiulislam1234.github.io/isceb-app-live/";
  const matrix = generateQrMatrix(url);
  assert.ok(matrix.length >= 25 && matrix.length % 4 === 1);
  assert.equal(matrix[0][0], true);
  assert.equal(matrix[0][6], true);
  assert.equal(matrix[6][0], true);
  assert.equal(matrix[3][3], true);
  assert.equal(matrix[1][1], false);
  const svg = renderQrSvg(url, 168);
  assert.ok(svg.startsWith("<svg "));
  assert.ok(svg.includes("rect"));
});

test("Desktop Web Portal uses circular top-aligned framing CSS and zero quick-switch admin bypass", () => {
  const css = fs.readFileSync("./public/desktop/styles.css", "utf8");
  assert.ok(css.includes(".portrait-avatar"));
  assert.ok(css.includes("object-position: center 20%"));

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(!appJs.includes("quick-switch-admin"));
  assert.ok(!appJs.includes("scm2026"));
  assert.ok(appJs.includes("getStudentSwitcherUsers"));
});

test("Desktop Web Portal PBKDF2 admin auth enforces strength, single-use invite, lockout, and HMAC session", async () => {
  const mem = new Map();
  let now = 1_760_000_000_000;
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, v)
  };
  const auth = createDesktopAdminAuthStore({ storage, nowFn: () => now });

  assert.ok(validateDesktopPasswordStrength("scm2026", ADMIN_AMIRUL_ID) !== null);
  assert.ok(validateDesktopPasswordStrength("01715-282905", ADMIN_AMIRUL_ID) !== null);
  assert.ok(validateDesktopPasswordStrength("Amirul@2026", ADMIN_AMIRUL_ID) !== null);
  assert.equal(validateDesktopPasswordStrength("BrbExecutive#91", ADMIN_AMIRUL_ID), null);

  // Unverified first-time setup MUST be rejected even on a fresh device
  const unverifiedSetup1 = await auth.setupInitialPassword(ADMIN_AMIRUL_ID, "BrbExecutive#91", "BrbExecutive#91");
  assert.equal(unverifiedSetup1.ok, false);

  // First admin sets up password cleanly with verified official Google email
  const setup1 = await auth.setupInitialPassword(ADMIN_AMIRUL_ID, "BrbExecutive#91", "BrbExecutive#91", "", "", "amirul.islam@isceb.org");
  assert.equal(setup1.ok, true);
  assert.ok(setup1.recoveryCode);
  assert.equal(await auth.getValidatedSessionAdminId(), ADMIN_AMIRUL_ID);

  // Second admin cannot set up without an invite issued by verified admin
  const badSetup2 = await auth.setupInitialPassword(ADMIN_NAFIUL_ID, "DevGuard!842", "DevGuard!842", "");
  assert.equal(badSetup2.ok, false);

  const invite = await auth.generateSecondAdminInvite(ADMIN_NAFIUL_ID);
  assert.equal(invite.ok, true);

  const setup2 = await auth.setupInitialPassword(ADMIN_NAFIUL_ID, "DevGuard!842", "DevGuard!842", invite.setupToken);
  assert.equal(setup2.ok, true);
  assert.equal(await auth.getValidatedSessionAdminId(), ADMIN_NAFIUL_ID);

  // Invite cannot be reused
  assert.equal(auth.hasActiveInviteFor(ADMIN_NAFIUL_ID), false);

  // Lockout after 5 failed attempts
  auth.clearSession();
  assert.equal(await auth.getValidatedSessionAdminId(), null);
  for (let i = 0; i < 4; i++) {
    const r = await auth.authenticate(ADMIN_AMIRUL_ID, "WrongPass#1");
    assert.equal(r.ok, false);
  }
  const locked = await auth.authenticate(ADMIN_AMIRUL_ID, "WrongPass#1");
  assert.equal(locked.ok, false);
  assert.ok(locked.error.includes("locked"));

  // Correct password blocked during lockout window
  const blockedDuringLockout = await auth.authenticate(ADMIN_AMIRUL_ID, "BrbExecutive#91");
  assert.equal(blockedDuringLockout.ok, false);

  // Advance clock past 60s lockout and sign in
  now += 61_000;
  const okLogin = await auth.authenticate(ADMIN_AMIRUL_ID, "BrbExecutive#91");
  assert.equal(okLogin.ok, true);
  assert.equal(await auth.getValidatedSessionAdminId(), ADMIN_AMIRUL_ID);
});

test("Desktop Web Portal enforces single-line badges, untruncated upload banner, and parallel media upload options grid", () => {
  const css = fs.readFileSync("./public/desktop/styles.css", "utf8");
  assert.ok(css.includes("white-space: nowrap;"), "Badges and media upload buttons must disable line wrapping");
  assert.ok(css.includes(".upload-banner-btn"), "Missing .upload-banner-btn CSS");
  assert.ok(css.includes("overflow: visible;"), "Upload banner must never clip text");
  assert.ok(css.includes(".media-upload-grid"), "Missing .media-upload-grid CSS");
  assert.ok(css.includes(".media-upload-btn"), "Missing .media-upload-btn CSS");

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes("Certificate Eligibility Dashboard"));
  assert.ok(appJs.includes("Upload multiple files, PDF, image, document, audio, video"));
  for (const label of ["Image", "Document", "Audio", "Video"]) {
    assert.ok(appJs.includes(label), `Missing media upload option: ${label}`);
  }
});

test("PC/Web portal enforces official ISCEB full name, Hasina Akter Khan & Md. Amirul Islam certificate signatories, and Demo Preview", () => {
  const indexHtml = fs.readFileSync("./public/desktop/index.html", "utf8");
  const manifestJson = fs.readFileSync("./public/desktop/manifest.webmanifest", "utf8");
  const curriculumJs = fs.readFileSync("./public/desktop/curriculum-data.js", "utf8");
  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  const stylesCss = fs.readFileSync("./public/desktop/styles.css", "utf8");

  assert.ok(indexHtml.includes("user-scalable=no") && indexHtml.includes("maximum-scale=1.0"), "Mobile PWA viewport must lock pinch-zoom");
  assert.ok(stylesCss.includes("overflow-x: hidden") && stylesCss.includes("touch-action: pan-y"), "Mobile PWA must lock horizontal drag and overflow");

  for (const [name, content] of [
    ["index.html", indexHtml],
    ["manifest.webmanifest", manifestJson],
    ["curriculum-data.js", curriculumJs]
  ]) {
    assert.ok(content.includes("Institute of Supply Chain Excellence Bangladesh"), `${name} must include official ISCEB full name`);
    assert.ok(!content.includes("International Supply Chain Education Board"), `${name} must not contain old wrong full name`);
  }

  assert.ok(appJs.includes("Institute of Supply Chain Excellence Bangladesh (ISCEB)"));
  assert.ok(appJs.includes('leftSignerName: "Hasina Akter Khan"'));
  assert.ok(appJs.includes('leftSignerTitle: "Chairman & CEO"'));
  assert.ok(appJs.includes('authorizedSignerName: "Md. Amirul Islam"'));
  assert.ok(appJs.includes('authorizedSignerTitle: "Founder of ISCEB"'));
  assert.ok(appJs.includes('data-action="preview-demo-certificate"'));
  assert.ok(appJs.includes('data-action="toggle-certificates-enabled"'));
  assert.ok(appJs.includes('data-action="toggle-demo-cert-enabled"'));
  assert.ok(stylesCss.includes(".cert-signatories-grid"));
  assert.ok(stylesCss.includes("#FDF7F3") && stylesCss.includes("#F3DDD1"), "Certificate must use light warm reddish-cream parchment styling");
  assert.ok(!appJs.includes('#${Number(m.displayOrder'), "Member directory cards must not display #1/#2/#3 number badges");
  assert.ok(!appJs.includes('#${Number(member.displayOrder'), "Member detail modal must not display #1/#2/#3 number badges");

  const certStart = appJs.indexOf('<div class="cert-sheet">');
  const certEnd = appJs.indexOf("function getMemberPhotoSrc");
  assert.ok(certStart > 0 && certEnd > certStart, "Missing .cert-sheet template");
  const certSection = appJs.slice(certStart, certEnd);
  assert.ok(certSection.includes("Institute of Supply Chain Excellence Bangladesh (ISCEB)"));
  assert.ok(certSection.includes("leftSignerName"));
  assert.ok(certSection.includes("leftSignerTitle"));
  assert.ok(certSection.includes("rightSignerName"));
  assert.ok(certSection.includes("rightSignerTitle"));
  assert.ok(!certSection.includes("developerProfile"), "Certificate template must never render developer Nafiul profile");
  assert.ok(!certSection.includes("Nafiul"), "Certificate template must never contain Nafiul");
});

test("Desktop chunked lesson_files helper complies with firestore.rules limits and strips ephemeral blob URLs", () => {
  assert.equal(MAX_CLOUD_FILE_BYTES, 18 * 1024 * 1024);

  const sampleBytes = new Uint8Array(850_000);
  for (let i = 0; i < sampleBytes.length; i++) sampleBytes[i] = i % 251;

  const chunks = splitBytesIntoLessonFileChunks({
    fileId: "pc_class-1_0_170000",
    bytes: sampleBytes,
    authorUid: "admin-uid-123",
    serverTimestampToken: "TS"
  });
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].chunkId, "pc_class-1_0_170000_0");
  assert.equal(chunks[0].payload.totalChunks, 3);
  assert.ok(chunks[0].payload.dataBase64.length <= 600_000);
  assert.equal(chunks[0].payload.authorUid, "admin-uid-123");

  const catalog = buildFirestoreCatalogPayload({
    authorUid: "admin-uid-123",
    versionCode: 110,
    modules: INITIAL_MODULES,
    classes: INITIAL_CLASSES.map((c, idx) =>
      idx === 0
        ? {
            ...c,
            pdfMedia: { id: "m1", type: "PDF", fileName: "Guide.pdf", url: "blob:https://example.com/123", cloudFileId: "cf1", cloudChunkCount: 1 },
            attachments: [{ id: "m1", type: "PDF", fileName: "Guide.pdf", url: "blob:https://example.com/123", cloudFileId: "cf1", cloudChunkCount: 1 }]
          }
        : c
    ),
    isCreate: false,
    serverTimestampToken: "TS"
  });
  assert.equal(catalog.classes[0].pdfMedia.url, "");
  assert.equal(catalog.classes[0].attachments[0].url, "");

  // Unsynced local-only attachments (no cloudFileId and no https:// URL) must NEVER leak to Firestore student catalog
  assert.equal(isCloudSyncedMedia({ id: "bad-1", url: "blob:https://example.com/abc", cloudFileId: "", cloudChunkCount: 0 }), false);
  assert.equal(isCloudSyncedMedia({ id: "bad-2", url: "/data/user/0/app/file.pdf", cloudFileId: "", cloudChunkCount: 0 }), false);
  assert.equal(isCloudSyncedMedia({ id: "ok-1", url: "", cloudFileId: "cf1", cloudChunkCount: 2 }), true);
  assert.equal(isCloudSyncedMedia({ id: "ok-2", url: "https://cdn.example.com/lec1.pdf", cloudFileId: "", cloudChunkCount: 0 }), true);

  const catalogFilteringUnsynced = buildFirestoreCatalogPayload({
    authorUid: "admin-uid-123",
    versionCode: 111,
    modules: INITIAL_MODULES,
    classes: INITIAL_CLASSES.map((c, idx) =>
      idx === 0
        ? {
            ...c,
            pdfMedia: { id: "ghost-1", type: "PDF", fileName: "LocalOnly.pdf", url: "", cloudFileId: "", cloudChunkCount: 0 },
            attachments: [
              { id: "ghost-1", type: "PDF", fileName: "LocalOnly.pdf", url: "", cloudFileId: "", cloudChunkCount: 0 },
              { id: "ok-1", type: "PDF", fileName: "CloudSynced.pdf", url: "", cloudFileId: "cf_ok_1", cloudChunkCount: 2 }
            ]
          }
        : c
    ),
    isCreate: false,
    serverTimestampToken: "TS"
  });
  assert.equal(catalogFilteringUnsynced.classes[0].pdfMedia, undefined, "Unsynced pdfMedia must not be pushed to Firestore");
  assert.equal(catalogFilteringUnsynced.classes[0].attachments.length, 1);
  assert.equal(catalogFilteringUnsynced.classes[0].attachments[0].cloudFileId, "cf_ok_1");

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes("presentMediaPreviewModal"));
  assert.ok(appJs.includes("handleAdminMediaFilesSelected"));
  assert.ok(appJs.includes("adminAttachRemoteUrlForm"));
  assert.ok(appJs.includes('data-action="delete-class-media"'));
  assert.ok(appJs.includes("startLiveCloudListeners") && appJs.includes("onSnapshot"), "Web PWA must use real-time onSnapshot listeners");
  assert.ok(appJs.includes("authStateReady"), "Firebase init must await authStateReady before deciding cloudUser state");
  assert.ok(appJs.includes("syncAllPendingLocalMediaToCloud") && appJs.includes("repairSingleBrokenMedia"), "Admin must auto-sync pending IDB blobs and be able to repair broken entries");
  assert.ok(appJs.includes("!isAdminUser()") && appJs.includes("promotePersonalAttachmentToCloud") && appJs.includes('data-action="promote-personal-attachment-to-cloud"'), "Admins must not be trapped by Attach Personal PDF and can promote personal attachments to cloud");
  assert.ok(appJs.includes("recentlyUploadedMediaIds") && appJs.includes("recentlyDeletedMediaIds") && appJs.includes("adminUploadStatusBanner"), "Admin Media Upload Center must guard against snapshot races and show live upload progress");
});

test("GitHub Pages PWA setup configures permanent manifest, auto-updating Service Worker, and CI build stamping", () => {
  assert.ok(fs.existsSync("./public/.nojekyll"), "public/.nojekyll is required for GitHub Pages");

  const manifest = JSON.parse(fs.readFileSync("./public/desktop/manifest.webmanifest", "utf8"));
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.scope, "./");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.orientation, "any");
  assert.equal(manifest.short_name, "ISCEB");
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);
  assert.ok(manifest.icons.some((ic) => ic.purpose === "any"), "Manifest must include dedicated purpose=any icon");
  assert.ok(manifest.icons.some((ic) => ic.purpose === "maskable"), "Manifest must include dedicated purpose=maskable icon");
  assert.ok(!manifest.icons.some((ic) => ic.purpose === "any maskable"), "Manifest must not combine 'any maskable' in one icon");
  for (const ic of manifest.icons) {
    assert.ok(ic.src.startsWith("./") && fs.existsSync(`./public/desktop/${ic.src.slice(2)}`), `Missing manifest icon on disk: ${ic.src}`);
  }

  const swJs = fs.readFileSync("./public/desktop/sw.js", "utf8");
  assert.ok(swJs.includes("__ISCEB_SW_BUILD__"));
  assert.ok(swJs.includes("skipWaiting()"));
  assert.ok(swJs.includes("clients.claim()"));
  assert.ok(swJs.includes('cache: "no-store"'));
  assert.ok(swJs.includes("ISCEB_PWA_UPDATED"));
  const shellMatch = swJs.match(/SHELL_ASSETS\s*=\s*\[([\s\S]*?)\]/);
  assert.ok(shellMatch, "SHELL_ASSETS array must exist in sw.js");
  for (const m of shellMatch[1].matchAll(/"\.\/([^"]+)"/g)) {
    const assetPath = `./public/desktop/${m[1]}`;
    assert.ok(fs.existsSync(assetPath), `Missing Service Worker SHELL_ASSETS file: ${assetPath}`);
  }

  const desktopHtml = fs.readFileSync("./public/desktop/index.html", "utf8");
  assert.ok(desktopHtml.includes('updateViaCache: "none"'));
  assert.ok(desktopHtml.includes("reg.update()"));
  assert.ok(desktopHtml.includes("controllerchange"));
  assert.ok(desktopHtml.includes("visibilitychange"));
  assert.ok(desktopHtml.includes("checkPwaUpdateBtn"));

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes("isRunningStandalone"));
  assert.ok(appJs.includes("renderPwaInstallBanner"));
  assert.ok(appJs.includes('data-action="trigger-pwa-install"'));

  const workflow = fs.readFileSync("./.github/workflows/release-apk.yml", "utf8");
  assert.ok(workflow.includes("__ISCEB_SW_BUILD__"));
  assert.ok(workflow.includes("pwa-version.json"));
  assert.ok(workflow.includes("actions/deploy-pages@v4"));
});

test("Root index launches unified PWA workspace and apk.html preserves permanent Android APK portal", () => {
  assert.ok(fs.existsSync("./public/index.html"), "Missing public/index.html");
  assert.ok(fs.existsSync("./public/apk.html"), "Missing public/apk.html");

  const rootHtml = fs.readFileSync("./public/index.html", "utf8");
  assert.ok(rootHtml.includes("./desktop/"), "Root index must launch ./desktop/ unified PWA");
  assert.ok(rootHtml.includes("./apk.html"), "Root index must include ./apk.html fallback");

  const apkHtml = fs.readFileSync("./public/apk.html", "utf8");
  assert.ok(apkHtml.includes("ISCEB-latest.apk"), "apk.html must preserve direct APK download");
  assert.ok(apkHtml.includes("version.json"), "apk.html must read version.json metadata");

  const desktopHtml = fs.readFileSync("./public/desktop/index.html", "utf8");
  assert.ok(desktopHtml.includes("../apk.html"), "Desktop/PWA portal must link Android APK Portal to ../apk.html");

  const versionJson = JSON.parse(fs.readFileSync("./public/version.json", "utf8"));
  assert.ok(versionJson.desktopPortalUrl.startsWith("https://mdnafiulislam1234.github.io/isceb-app-live/desktop/"));
  assert.ok(versionJson.apkUrl.startsWith("https://mdnafiulislam1234.github.io/isceb-app-live/"));
  assert.equal(versionJson.downloadPageUrl, "https://mdnafiulislam1234.github.io/isceb-app-live/apk.html");
  assert.ok(FIREBASE_CONFIG.versionJsonUrl.startsWith("https://mdnafiulislam1234.github.io/isceb-app-live/"));
});

test("Mobile Web PWA mirrors Native Android 5-tab bottom bar, topbar, Student Profile & Registration, and non-404 apk.html routing", () => {
  const desktopHtml = fs.readFileSync("./public/desktop/index.html", "utf8");
  const desktopCss = fs.readFileSync("./public/desktop/styles.css", "utf8");
  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  const modelsKt = fs.readFileSync("./app/src/main/java/com/example/model/SupplyChainModels.kt", "utf8");
  const releaseSh = fs.readFileSync("./scripts/release_apk.sh", "utf8");

  assert.ok(desktopHtml.includes("/\\/desktop$/i.test(window.location.pathname)"), "Must redirect /desktop to /desktop/");
  assert.ok(desktopHtml.includes("mobile-topbar"));
  assert.ok(desktopHtml.includes("mobileMenuToggleBtn"));
  assert.ok(desktopHtml.includes("mobileAdminLoginPill"));
  assert.ok(desktopHtml.includes("mobile-bottom-nav"));
  for (const label of ["Home", "Modules", "Learning", "Members", "Profile"]) {
    assert.ok(desktopHtml.includes(`<span>${label}</span>`), `Missing mobile bottom tab: ${label}`);
  }

  assert.ok(desktopCss.includes(".mobile-bottom-nav"));
  assert.ok(desktopCss.includes(".mobile-topbar"));
  assert.ok(desktopCss.includes(".profile-portal-stack"));

  assert.ok(appJs.includes("function renderProfile()"));
  assert.ok(appJs.includes("Student Account Sign-In"));
  assert.ok(appJs.includes("Google Cloud Auto-Sync"));
  assert.ok(appJs.includes("Administrator Management Mode"));
  assert.ok(appJs.includes("App Updates &amp; Online APK") || appJs.includes("App Updates & Online APK"));
  assert.ok(appJs.includes('resolveHostingUrl("apk.html")'));

  assert.ok(appJs.includes("courseDetailOpen"), "Tapping a class must open dedicated lecture page");
  assert.ok(appJs.includes('data-action="back-to-modules"'), "Dedicated lecture page must include Back to Modules button");
  assert.ok(appJs.includes("lecture-hero-header") && desktopCss.includes(".lecture-hero-header"), "Lecture detail title must render full-width above action buttons");
  assert.ok(appJs.includes("renderPdfInlineIntoHost"), "Web/Mobile PWA must render PDFs inline on canvas");
  assert.ok(appJs.includes("saveMediaBlobToIdb") && appJs.includes("loadMediaBlobFromIdb"), "Uploaded files must persist in IndexedDB");
  assert.ok(appJs.includes('class="two-col-grid no-print"'), "Certificate print must exclude Eligibility and Verify cards");
  assert.ok(appJs.includes('class="cert-logo-wrap"'), "Certificate logo must use centered .cert-logo-wrap");
  assert.ok(appJs.includes("buildSinglePageLandscapeVectorPdf") && appJs.includes("exportLandscapeCertificatePdf"), "Must include pure Vector Landscape A4 PDF generator");
  assert.ok(appJs.includes("buildSinglePageLandscapePdfFromJpeg"), "Must retain fallback JPEG PDF builder");
  assert.ok(appJs.includes("/ShadingType 3") && appJs.includes("/Times-Bold"), "Certificate PDF must use true vector shading and fonts");
  assert.ok(appJs.includes("841.89") && appJs.includes("595.28"), "Generated certificate PDF must use Landscape A4 MediaBox");
  assert.ok(appJs.includes('data-action="download-certificate-pdf"'), "Must wire download-certificate-pdf action");
  assert.ok(appJs.includes('data-action="zoom-certificate-pdf"'), "Must wire zoom-certificate-pdf action");
  assert.ok(appJs.includes("mediaZoomInBtn") && desktopCss.includes("pinch-zoom"), "PDF & media modal must support up to 500% crisp zoom and pinch-zoom");
  assert.ok(desktopCss.includes(".cert-logo-wrap"), "Missing .cert-logo-wrap CSS");
  assert.ok(desktopCss.includes("mix-blend-mode: multiply;"), "Certificate logo must blend without white box");
  assert.ok(appJs.includes('globalCompositeOperation = "multiply"'), "PDF certificate logo must blend without white box");
  assert.ok(desktopCss.includes(".pdf-canvas-pages"), "Missing .pdf-canvas-pages CSS");

  const manifestJson = JSON.parse(fs.readFileSync("./public/desktop/manifest.webmanifest", "utf8"));
  assert.equal(manifestJson.background_color, "#FFFFFF", "PWA splash screen background_color must be white #FFFFFF");
  assert.equal(manifestJson.theme_color, "#FFFFFF", "PWA manifest theme_color must be white #FFFFFF during boot");
  assert.ok(desktopHtml.includes('id="appSplashOverlay"'), "Missing white animated #appSplashOverlay in desktop/index.html");
  assert.ok(desktopHtml.includes("Masterclass &amp; Executive Certification Portal"), "Splash overlay must display executive portal subtitle");
  assert.ok(desktopCss.includes(".splash-progress-fill") && desktopCss.includes("iscebSplashBarSweep"), "Splash overlay must include gold expanding loading bar");

  const rootIndexHtml = fs.readFileSync("./public/index.html", "utf8");
  assert.ok(!rootIndexHtml.includes("102B4C") && rootIndexHtml.includes("background: #FFFFFF"), "Root public/index.html must open with pure white theme");

  assert.ok(modelsKt.includes('"$HOSTING_BASE/apk.html"'), "Android DEFAULT_DOWNLOAD_PAGE_URL must point to apk.html");
  assert.ok(releaseSh.includes('f"{hosting_base}/apk.html"'), "release_apk.sh version.json generator must point downloadPageUrl to apk.html");
});

test("Desktop & Mobile Admin Assessment Studio builds custom MCQ exams, timed deadlines, Time Up lock, and Firestore sync", () => {
  const catalogWithAssessments = buildFirestoreCatalogPayload({
    authorUid: "admin-uid-123",
    versionCode: 120,
    modules: INITIAL_MODULES,
    classes: INITIAL_CLASSES,
    exams: [
      {
        ...INITIAL_EXAMS[0],
        openUntilMs: 1_900_000_000_000
      }
    ],
    assignments: [
      {
        ...INITIAL_ASSIGNMENTS[0],
        dueDateMs: 1_900_000_000_000
      }
    ],
    isCreate: false,
    serverTimestampToken: "TS"
  });
  assert.ok(typeof catalogWithAssessments.settings.examsJson === "string" && catalogWithAssessments.settings.examsJson.includes("1900000000000"));
  assert.ok(typeof catalogWithAssessments.settings.assignmentsJson === "string" && catalogWithAssessments.settings.assignmentsJson.includes("1900000000000"));

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes("openAdminExamBuilderModal"), "Missing openAdminExamBuilderModal in app.js");
  assert.ok(appJs.includes("openAdminAssignmentBuilderModal"), "Missing openAdminAssignmentBuilderModal in app.js");
  assert.ok(appJs.includes("isAssignmentExpired") && appJs.includes("isExamExpired"), "Missing deadline expiration helpers in app.js");
  assert.ok(appJs.includes("isAutoSubmittedOnTimeout: Boolean(isAutoTimeout)"), "Timed exam auto-submit must record isAutoSubmittedOnTimeout");
  assert.ok(appJs.includes('data-action="admin-create-exam"') && appJs.includes('data-action="admin-create-assignment"'));
  assert.ok(appJs.includes("adminExamBuilderForm") && appJs.includes("adminAssignmentBuilderForm"));
  assert.ok(appJs.includes("c.settings.examsJson") && appJs.includes("c.settings.assignmentsJson"), "Cloud sync listener must deserialize examsJson & assignmentsJson");
});

test("Profile hero layout avoids vertical character breaking and Admin Roster tracks cloud & local registered students", () => {
  const createUserDoc = buildFirestoreUserAccountPayload({
    uid: "stu-uid-9837",
    studentId: "ISCEB-2026-9837",
    fullName: "Khondokar Jerin Anjum",
    email: "khondokarjerinanjum66@gmail.com",
    mobileNumber: "01886442994",
    photoUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ",
    isCreate: true,
    serverTimestampToken: "TS"
  });
  assert.equal(createUserDoc.uid, "stu-uid-9837");
  assert.equal(createUserDoc.role, "STUDENT");
  assert.equal(createUserDoc.accountStatus, "PENDING_VERIFICATION");
  assert.equal(createUserDoc.isVerified, false);
  assert.deepEqual(createUserDoc.assignedModuleIds, []);
  assert.equal(
    createUserDoc.photoUrl,
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ",
    "Compact data:image/ avatars must be preserved for Firestore cloud sync"
  );
  assert.equal(createUserDoc.createdAt, "TS");
  assert.equal(createUserDoc.updatedAt, "TS");

  const oversizedPhotoDoc = buildFirestoreUserAccountPayload({
    uid: "stu-uid-9837",
    studentId: "ISCEB-2026-9837",
    fullName: "Khondokar Jerin Anjum",
    email: "khondokarjerinanjum66@gmail.com",
    mobileNumber: "01886442994",
    photoUrl: `data:image/jpeg;base64,${"A".repeat(96000)}`,
    isCreate: true,
    serverTimestampToken: "TS"
  });
  assert.ok(!("photoUrl" in oversizedPhotoDoc), "Oversized >95KB data URIs must be excluded to respect firestore.rules limit");

  const updateUserDoc = buildFirestoreUserAccountPayload({
    uid: "stu-uid-9837",
    studentId: "ISCEB-2026-9837",
    fullName: "Khondokar Jerin Anjum",
    email: "khondokarjerinanjum66@gmail.com",
    mobileNumber: "01886442994",
    photoUrl: "https://lh3.googleusercontent.com/a/avatar.jpg",
    isCreate: false,
    serverTimestampToken: "TS"
  });
  assert.deepEqual(Object.keys(updateUserDoc).sort(), [
    "designation", "enrolledProgram", "fullName", "mobileNumber", "organization", "photoUrl", "updatedAt"
  ]);
  assert.equal(updateUserDoc.photoUrl, "https://lh3.googleusercontent.com/a/avatar.jpg");

  const css = fs.readFileSync("./public/desktop/styles.css", "utf8");
  assert.ok(css.includes(".profile-hero-header") && css.includes(".profile-hero-name"), "Missing responsive profile hero CSS");
  assert.ok(css.includes("word-break: normal;"), "Profile name must keep whole words intact instead of vertical letter splits");

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes('class="profile-hero-header"') && appJs.includes('class="profile-hero-name"'), "Profile card must use responsive hero header classes");
  assert.ok(appJs.includes("renderAdminRegisteredStudentsCard") && appJs.includes("fetchCloudRegisteredUsers"), "Admin view must include Registered Students & Cloud Directory");
  assert.ok(appJs.includes("syncStudentAccountToFirestore"), "Google Cloud Sync must persist student profiles into Firestore users collection");
  assert.ok(appJs.includes('id="signedInStudentPhotoInput"') && appJs.includes('id="editStuPhotoInput"'), "Signed-in students must be able to add or change photo after registration");
  assert.ok(appJs.includes('data-modal-action="clear-edit-student-photo"'), "Edit Student Profile modal must allow removing profile photo");
  assert.ok(appJs.includes('stu.photoUrl') && appJs.includes('<img src="${escapeHtml(stu.photoUrl)}"'), "Admin Registered Students card must render student photoUrl avatar when available");
});

test("Genuine anti-idle study verification, material engagement tracking, and Firestore student progress/exam reporting", () => {
  const createProg = buildFirestoreStudentProgressPayload({
    userId: "stu-uid-999",
    classId: "class-3",
    progress: {
      activeSeconds: 420.4,
      idleExcludedSeconds: 65,
      pdfReadingSeconds: 310,
      visitedPdfPages: [3, 1, 2, 2, 0, -4],
      totalPdfPages: 5,
      maxPlaybackPercent: 86.5,
      isPdfConfirmed: false,
      quizScore: 100,
      quizPassed: true,
      completed: true
    },
    isCreate: true,
    serverTimestampToken: "TS"
  });
  assert.equal(createProg.userId, "stu-uid-999");
  assert.equal(createProg.classId, "class-3");
  assert.equal(createProg.status, "COMPLETED");
  assert.equal(createProg.activeLearningSeconds, 420);
  assert.equal(createProg.idleExcludedSeconds, 65);
  assert.deepEqual(createProg.visitedPdfPages, [1, 2, 3]);
  assert.equal(createProg.lastPdfPage, 3);
  assert.equal(createProg.totalPdfPages, 5);
  assert.equal(createProg.quizScore, 100);
  assert.equal(createProg.quizPassed, true);
  assert.equal(createProg.createdAt, "TS");
  assert.equal(createProg.updatedAt, "TS");

  const updateProg = buildFirestoreStudentProgressPayload({
    userId: "stu-uid-999",
    classId: "class-3",
    progress: { activeSeconds: 120, completed: false },
    isCreate: false,
    serverTimestampToken: "TS"
  });
  assert.ok(!("userId" in updateProg), "Progress update must not resend userId");
  assert.ok(!("classId" in updateProg), "Progress update must not resend classId");
  assert.ok(!("createdAt" in updateProg), "Progress update must not mutate createdAt");
  assert.equal(updateProg.status, "IN_PROGRESS");

  const attempt = buildFirestoreExamAttemptPayload({
    attemptId: "web_stu_exam-mod-1_1760000000",
    examId: "exam-mod-1",
    moduleId: "mod-1",
    studentId: "stu-uid-999",
    studentAnswers: { "0": 2, "1": 0 },
    scoreMarks: 15,
    totalMarks: 20,
    percentage: 75,
    isPassed: true,
    startTimeMs: 1760000000000,
    submittedTimeMs: 1760000300000,
    isAutoSubmittedOnTimeout: false,
    serverTimestampToken: "TS"
  });
  assert.equal(attempt.examId, "exam-mod-1");
  assert.equal(attempt.scoreMarks, 15);
  assert.equal(attempt.isPassed, true);
  assert.deepEqual(attempt.studentAnswers, { "0": 2, "1": 0 });
  assert.equal(attempt.createdAt, "TS");

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes("IDLE_THRESHOLD_MS") && appJs.includes("idleExcludedSeconds") && appJs.includes("isUserActivelyStudyingNow"));
  assert.ok(appJs.includes("visitedPdfPages") && appJs.includes("getLectureVerificationStatus") && appJs.includes("maxPlaybackPercent"));
  assert.ok(appJs.includes("syncStudentClassProgressToFirestore") && appJs.includes("syncExamAttemptToFirestore") && appJs.includes("pullOwnStudentProgressFromFirestore"));
  assert.ok(appJs.includes("cloudProgressByStudentUid") && appJs.includes("cloudExamAttemptsByStudentUid"));
  assert.ok(appJs.includes("openAdminStudentProgressModal") && appJs.includes('data-action="admin-view-student-progress"'));
});

test("About ISCEB section in hamburger menu syncs via Firestore settings, organizes all 7 official sections in order, and includes 01740-415693", () => {
  assert.ok(DEFAULT_ABOUT_ISCEB.organizationName.includes("Institute of Supply Chain Excellence Bangladesh"));
  assert.ok(DEFAULT_ABOUT_ISCEB.overview.includes("bridge the gap between academic concepts"));
  assert.ok(DEFAULT_ABOUT_ISCEB.overview.includes("connect with knowledge, learn with purpose"));
  assert.ok(DEFAULT_ABOUT_ISCEB.mission.includes("industry-relevant, and globally recognized"));
  assert.ok(DEFAULT_ABOUT_ISCEB.vision.includes("leading center of supply chain excellence in Bangladesh"));
  assert.equal(DEFAULT_ABOUT_ISCEB.coreValues.length, 5);
  assert.deepEqual(
    DEFAULT_ABOUT_ISCEB.coreValues.map((v) => v.title),
    ["Integrity", "Excellence", "Innovation", "Collaboration", "Empowerment"]
  );
  assert.equal(DEFAULT_ABOUT_ISCEB.focusAreas.length, 6);
  assert.deepEqual(
    DEFAULT_ABOUT_ISCEB.focusAreas.map((a) => a.title),
    [
      "Supply Chain & Logistics Management",
      "Procurement & Contract Management",
      "Warehouse & Inventory Management",
      "Transportation & Distribution Strategy",
      "Leadership & Strategic Management",
      "Sustainable & Green Supply Chain"
    ]
  );
  assert.ok(DEFAULT_ABOUT_ISCEB.teamSummary.includes("experienced professionals and educators"));
  assert.deepEqual(DEFAULT_ABOUT_ISCEB.contactEmails, ["admin@isceb.com", "isceb25@gmail.com"]);
  assert.deepEqual(DEFAULT_ABOUT_ISCEB.contactPhones, ["+8801627202044", "+8801715282905", "01740-415693"]);

  // Legacy v1 cached object without aboutVersion >= 2 upgrades automatically to v2 defaults
  const upgradedLegacy = normalizeAboutIsceb({
    organizationName: "Old Cached Name",
    contactEmail: "info@isceb.org"
  });
  assert.equal(upgradedLegacy.aboutVersion, 2);
  assert.ok(upgradedLegacy.contactPhones.includes("01740-415693"));
  assert.equal(upgradedLegacy.coreValues.length, 5);

  const customAbout = {
    ...DEFAULT_ABOUT_ISCEB,
    aboutVersion: 2,
    headline: "Supply Chain Excellence in Bangladesh",
    mission: "Empowering supply chain leaders nationwide."
  };
  const catalogWithAbout = buildFirestoreCatalogPayload({
    authorUid: "admin-uid-123",
    versionCode: 125,
    modules: INITIAL_MODULES,
    classes: INITIAL_CLASSES,
    aboutIsceb: customAbout,
    isCreate: false,
    serverTimestampToken: "TS"
  });
  assert.ok(typeof catalogWithAbout.settings.aboutIscebJson === "string");
  const parsedAbout = JSON.parse(catalogWithAbout.settings.aboutIscebJson);
  assert.equal(parsedAbout.headline, "Supply Chain Excellence in Bangladesh");
  assert.equal(parsedAbout.mission, "Empowering supply chain leaders nationwide.");
  assert.equal(parsedAbout.coreValues.length, 5);
  assert.equal(parsedAbout.focusAreas.length, 6);

  const desktopHtml = fs.readFileSync("./public/desktop/index.html", "utf8");
  assert.ok(desktopHtml.includes('data-view="about"') && desktopHtml.includes("About ISCEB"));

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes("function renderAboutIsceb()") && appJs.includes("function openEditAboutIscebModal()"));
  assert.ok(appJs.includes("Who We Are") && appJs.includes("Our Mission") && appJs.includes("Our Vision"));
  assert.ok(appJs.includes("Our Core Values") && appJs.includes("Focus Areas") && appJs.includes("Our Team") && appJs.includes("Get In Touch"));
  assert.ok(appJs.includes("aboutIscebEditForm") && appJs.includes("c.settings.aboutIscebJson"));
  assert.ok(appJs.includes("writeChunkWithTimeout") && appJs.includes("isUploadingAdminMedia"));
  assert.ok(appJs.includes("skipPendingSync") && appJs.includes("await rehydrateVerifiedAdminSession()"));
  assert.ok(appJs.includes("adminUploadStatusBannerText"));
});

test("Question PDF / Smart Text Auto-Importer parses numbered English & Bengali MCQs, inline options, markers, and Answer Keys", () => {
  const samplePdfText = `
ISCEB SCM Module 4 Question Bank
Page 1 of 2

1. What does FIFO stand for in warehouse operations? (3 Marks)
A. First In First Out *
B. Fast In Fast Out
C. Fixed Input Final Output
D. Freight In Freight Out
Explanation: FIFO ensures older stock moves first.

2) Which document governs international Letters of Credit?
(a) ISO 9001   (b) UCP 600   (c) HS Code   (d) Bill of Lading
Ans: B

3. Safety stock protects primarily against:
A) Office rent increases
B) Demand and lead time uncertainty (Correct)
C) Employee holidays
D) Currency printing

৪. সাপ্লাই চেইন ম্যানেজমেন্টের মূল লক্ষ্য কী?
ক) খরচ বাড়ানো
খ) গ্রাহক সন্তুষ্টি ও দক্ষতা বৃদ্ধি
গ) মজুদ নষ্ট করা
ঘ) ডেলিভারি বিলম্ব করা
উত্তর: খ

5. ABC analysis classifies inventory items mainly by:
A. Box color
B. Weight only
C. Annual consumption value
D. Warehouse floor

Answer Key:
5. C
  `;

  const res = parseMcqQuestionsFromText(samplePdfText, { defaultMarks: 5 });
  assert.equal(res.questions.length, 5);
  assert.equal(res.detectedAnswerCount, 5);
  assert.equal(res.incompleteOptionCount, 0);

  assert.equal(res.questions[0].question, "What does FIFO stand for in warehouse operations?");
  assert.equal(res.questions[0].marks, 3);
  assert.equal(res.questions[0].options[0], "First In First Out");
  assert.equal(res.questions[0].correctOptionIndex, 0);
  assert.equal(res.questions[0].explanation, "FIFO ensures older stock moves first.");

  assert.equal(res.questions[1].options[1], "UCP 600");
  assert.equal(res.questions[1].correctOptionIndex, 1);

  assert.equal(res.questions[2].options[1], "Demand and lead time uncertainty");
  assert.equal(res.questions[2].correctOptionIndex, 1);

  assert.equal(res.questions[3].question, "সাপ্লাই চেইন ম্যানেজমেন্টের মূল লক্ষ্য কী?");
  assert.equal(res.questions[3].options[1], "গ্রাহক সন্তুষ্টি ও দক্ষতা বৃদ্ধি");
  assert.equal(res.questions[3].correctOptionIndex, 1);
  assert.equal(res.questions[3].marks, 5);

  assert.equal(res.questions[4].correctOptionIndex, 2);

  // Also ensure text-based Answer matching works (e.g. "Answer: Exact Option Text")
  const textAnsRes = parseMcqQuestionsFromText(`
1. Just-In-Time (JIT) inventory aims to reduce:
A. Product quality
B. Waste and excess inventory
C. Customer orders
D. Supplier reliability
Answer: Waste and excess inventory
  `);
  assert.equal(textAnsRes.questions.length, 1);
  assert.equal(textAnsRes.questions[0].correctOptionIndex, 1);

  // Regression test: per-question "Correct Answer:" must NEVER truncate Questions 2..N as an Answer Key block
  const multiWithCorrectAnswerLine = parseMcqQuestionsFromText(`
1. Which of the following is the first step in the procurement process?
A. Payment
B. Identifying the purchasing need
C. Receiving goods
D. Preparing a purchase order
Correct Answer: B) Identifying the purchasing need

2. Which document authorizes a supplier to deliver goods at an agreed price?
A. Invoice
B. A purchase order
C. Packing list
D. Credit note
Correct Answer: A purchase order

3. What does EOQ stand for?
A. Economic Order Quantity
B. Equal Order Quality
C. Estimated Output Quota
D. External Order Queue
Correct Answer:
A
  `);
  assert.equal(multiWithCorrectAnswerLine.questions.length, 3);
  assert.equal(multiWithCorrectAnswerLine.detectedAnswerCount, 3);
  assert.equal(multiWithCorrectAnswerLine.questions[0].correctOptionIndex, 1);
  assert.equal(multiWithCorrectAnswerLine.questions[1].correctOptionIndex, 1);
  assert.equal(multiWithCorrectAnswerLine.questions[2].correctOptionIndex, 0);

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes('id="examPdfImportInput"') && appJs.includes("extractOrderedTextFromPdfBytes"));
  assert.ok(appJs.includes("applyImportedMcqQuestionsToBuilder") && appJs.includes("parseMcqQuestionsFromText"));
  assert.ok(appJs.includes('id="aebPasteQuestionsInput"') && appJs.includes('id="aebQuestionCountBadge"'));
});

test("PDF Reader opens full-screen edge-to-edge and Open in New Tab credits genuine active reading instead of idle ignored", () => {
  const css = fs.readFileSync("./public/desktop/styles.css", "utf8");
  assert.ok(css.includes(".modal-backdrop.modal-fullscreen-reader"));
  assert.ok(css.includes("height: 100dvh;"));

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes("fullscreenReader: isPdf || isImage"));
  assert.ok(appJs.includes('id="mediaOpenNewTabBtn"') && appJs.includes('id="mediaFullscreenToggleBtn"'));
  assert.ok(appJs.includes("isExternalPdfTabReadingActive") && appJs.includes("activeNewTabMediaSession"));
  assert.ok(appJs.includes("activeMediaEngagementFlushFn"));
  assert.ok(appJs.includes('host.addEventListener("scroll", noteStudentInteraction'));
});

test("Strict certificate eligibility locks generation & PDF until 48/48 classes, all exams passed, and all assignments submitted; class media blocks student downloads", () => {
  // 1. 0/48 classes -> Locked
  const emptyRes = evaluateCertificateEligibility({
    classes: INITIAL_CLASSES,
    completedMap: {},
    exams: INITIAL_EXAMS,
    examAttempts: [],
    assignments: INITIAL_ASSIGNMENTS,
    assignmentSubmissionsMap: {},
    isGuest: false
  });
  assert.equal(emptyRes.eligible, false);
  assert.equal(emptyRes.missingRequirements.length, 3);

  // 2. All 48/48 classes completed, but exams or assignments incomplete -> Locked
  const allCompletedMap = Object.fromEntries(INITIAL_CLASSES.map((c) => [c.id, { completed: true }]));
  const missingExamsRes = evaluateCertificateEligibility({
    classes: INITIAL_CLASSES,
    completedMap: allCompletedMap,
    exams: INITIAL_EXAMS,
    examAttempts: INITIAL_EXAMS.slice(0, INITIAL_EXAMS.length - 1).map((ex) => ({ examId: ex.id, passed: true })),
    assignments: INITIAL_ASSIGNMENTS,
    assignmentSubmissionsMap: Object.fromEntries(INITIAL_ASSIGNMENTS.map((a) => [a.id, { text: "Done", submittedAt: 1000 }])),
    isGuest: false
  });
  assert.equal(missingExamsRes.eligible, false);
  assert.equal(missingExamsRes.allClassesCompleted, true);
  assert.equal(missingExamsRes.allExamsPassed, false);
  assert.equal(missingExamsRes.allAssignmentsSubmitted, true);

  // 3. 48/48 classes + all exams passed, missing 1 assignment -> Locked
  const missingAssignRes = evaluateCertificateEligibility({
    classes: INITIAL_CLASSES,
    completedMap: allCompletedMap,
    exams: INITIAL_EXAMS,
    examAttempts: INITIAL_EXAMS.map((ex) => ({ examId: ex.id, passed: true })),
    assignments: INITIAL_ASSIGNMENTS,
    assignmentSubmissionsMap: Object.fromEntries(INITIAL_ASSIGNMENTS.slice(0, INITIAL_ASSIGNMENTS.length - 1).map((a) => [a.id, { text: "Done", submittedAt: 1000 }])),
    isGuest: false
  });
  assert.equal(missingAssignRes.eligible, false);
  assert.equal(missingAssignRes.allAssignmentsSubmitted, false);

  // 4. All 48 classes + all exams passed + all assignments submitted -> Eligible
  const fullEligibleRes = evaluateCertificateEligibility({
    classes: INITIAL_CLASSES,
    completedMap: allCompletedMap,
    exams: INITIAL_EXAMS,
    examAttempts: INITIAL_EXAMS.map((ex) => ({ examId: ex.id, passed: true })),
    assignments: INITIAL_ASSIGNMENTS,
    assignmentSubmissionsMap: Object.fromEntries(INITIAL_ASSIGNMENTS.map((a) => [a.id, { text: "Done", submittedAt: 1000 }])),
    isGuest: false
  });
  assert.equal(fullEligibleRes.eligible, true);
  assert.equal(fullEligibleRes.missingRequirements.length, 0);

  // 5. Guest account stays locked even if progress map exists
  const guestRes = evaluateCertificateEligibility({
    classes: INITIAL_CLASSES,
    completedMap: allCompletedMap,
    exams: INITIAL_EXAMS,
    examAttempts: INITIAL_EXAMS.map((ex) => ({ examId: ex.id, passed: true })),
    assignments: INITIAL_ASSIGNMENTS,
    assignmentSubmissionsMap: Object.fromEntries(INITIAL_ASSIGNMENTS.map((a) => [a.id, { text: "Done", submittedAt: 1000 }])),
    isGuest: true
  });
  assert.equal(guestRes.eligible, false);

  // 6. UI & media anti-download enforcement checks
  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  const stylesCss = fs.readFileSync("./public/desktop/styles.css", "utf8");
  assert.ok(appJs.includes('id="certLockedNotice"'));
  assert.ok(appJs.includes('recipientName: "ISCEB Sample Candidate"'));
  assert.ok(appJs.includes('controlsList="nodownload noplaybackrate"') && appJs.includes('controlsList="nodownload"'));
  assert.ok(appJs.includes('id="mediaInAppOnlyBadge"') && appJs.includes("no-download-media-surface"));
  assert.ok(stylesCss.includes(".no-download-media-surface"));
});

test("Google Play compliance isolates REQUEST_INSTALL_PACKAGES to debug APK builds and preserves permanent web links", () => {
  const mainManifest = fs.readFileSync("./app/src/main/AndroidManifest.xml", "utf8");
  const debugManifest = fs.readFileSync("./app/src/debug/AndroidManifest.xml", "utf8");
  assert.ok(!mainManifest.includes("REQUEST_INSTALL_PACKAGES"), "main AndroidManifest must NOT declare REQUEST_INSTALL_PACKAGES for Play Store AAB");
  assert.ok(debugManifest.includes("REQUEST_INSTALL_PACKAGES"), "debug AndroidManifest must keep REQUEST_INSTALL_PACKAGES for GitHub APK sideload auto-updates");

  assert.ok(fs.existsSync("./public/privacy.html"), "Missing public/privacy.html");
  assert.ok(fs.existsSync("./public/delete-account.html"), "Missing public/delete-account.html");

  const privacyHtml = fs.readFileSync("./public/privacy.html", "utf8");
  const deleteHtml = fs.readFileSync("./public/delete-account.html", "utf8");
  const apkHtml = fs.readFileSync("./public/apk.html", "utf8");
  const desktopHtml = fs.readFileSync("./public/desktop/index.html", "utf8");
  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  const firestoreRules = fs.readFileSync("./firestore.rules", "utf8");

  assert.ok(privacyHtml.includes("com.aistudio.supplychain.scm") && privacyHtml.includes("./delete-account.html"));
  assert.ok(deleteHtml.includes("com.aistudio.supplychain.scm") && deleteHtml.includes("admin@isceb.com"));
  assert.ok(apkHtml.includes("./downloads/ISCEB-latest.apk") && apkHtml.includes("./privacy.html") && apkHtml.includes("./delete-account.html"));
  assert.ok(desktopHtml.includes("../privacy.html") && desktopHtml.includes("../delete-account.html"));
  assert.ok(appJs.includes('data-action="delete-student-account"') && appJs.includes("deleteDoc"));
  assert.ok(firestoreRules.includes("allow delete: if isSignedIn() && request.auth.uid == userId && !isAdmin();"));
});

test("Notice Board is wired in top-left workspace menu with write/upload composer, cloud sync, and intact permanent links", () => {
  assert.ok(Array.isArray(DEFAULT_NOTICES) && DEFAULT_NOTICES.length >= 1);

  const customNotices = normalizeNotices([
    {
      id: "notice-unpinned",
      title: "Regular Circular",
      message: "Regular class timing update.",
      category: "GENERAL",
      isPinned: false,
      updatedAtMs: 2000
    },
    {
      id: "notice-pinned",
      title: "Urgent Exam Notice",
      message: "Download exam routine attached.",
      category: "URGENT",
      isPinned: true,
      updatedAtMs: 1000,
      attachment: {
        id: "att-1",
        type: "PDF",
        fileName: "Exam_Routine.pdf",
        url: "blob:https://example.com/local-only",
        cloudFileId: "notice_cf_1",
        cloudChunkCount: 1
      }
    },
    {
      id: "notice-unsynced",
      title: "Local Draft Notice",
      message: "Draft file not synced yet",
      category: "GENERAL",
      isPinned: false,
      updatedAtMs: 3000,
      attachment: {
        id: "att-local",
        type: "PDF",
        fileName: "Draft.pdf",
        url: "blob:https://example.com/draft",
        cloudFileId: "",
        cloudChunkCount: 0
      }
    }
  ]);

  assert.equal(customNotices.length, 3);
  assert.equal(customNotices[0].id, "notice-pinned", "Pinned notice must sort first");
  assert.equal(customNotices[1].id, "notice-unsynced");

  const catalogWithNotices = buildFirestoreCatalogPayload({
    authorUid: "admin-uid-123",
    versionCode: 130,
    modules: INITIAL_MODULES,
    classes: INITIAL_CLASSES,
    notices: customNotices,
    isCreate: false,
    serverTimestampToken: "TS"
  });
  const parsedNotices = JSON.parse(catalogWithNotices.settings.noticesJson);
  assert.equal(parsedNotices.length, 3);
  assert.equal(parsedNotices[0].attachment.cloudFileId, "notice_cf_1");
  assert.equal(parsedNotices[0].attachment.url, "", "Ephemeral blob URLs must be stripped before Firestore sync");
  assert.equal(parsedNotices[1].attachment, null, "Unsynced local-only attachment must not leak into Firestore catalog");

  const desktopHtml = fs.readFileSync("./public/desktop/index.html", "utf8");
  assert.ok(desktopHtml.includes('id="mobileMenuToggleBtn"'));
  assert.ok(desktopHtml.includes('data-view="notices"') && desktopHtml.includes("Notice Board"));
  assert.ok(desktopHtml.includes('id="navNoticesCount"'));

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes("function renderNoticeBoard()") && appJs.includes("function openNoticeComposerModal("));
  assert.ok(appJs.includes('id="noticeComposerForm"') && appJs.includes('id="noticeFileInput"'));
  assert.ok(appJs.includes("c.settings.noticesJson"));
});

test("Add/Edit ISCEB Member modal supports photo upload preview, removal, and Firestore sync", () => {
  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes('id="memberCrudForm"'));
  assert.ok(appJs.includes('id="memPhotoInput"') && appJs.includes('accept="image/*"'));
  assert.ok(appJs.includes('id="memPhotoPreviewWrap"'));
  assert.ok(appJs.includes('data-modal-action="clear-member-photo"'));
  assert.ok(appJs.includes("pendingMemberPhotoDataUrl") && appJs.includes("pendingMemberPhotoCleared"));
  assert.ok(appJs.includes('releaseNotes: `${existingId ? "Updated" : "Added"} ISCEB Member: ${fullName}`'));
});

test("Open Student Discussion Box supports asking questions, peer replies, Firestore payloads, and menu navigation", () => {
  assert.ok(Array.isArray(DEFAULT_DISCUSSIONS) && DEFAULT_DISCUSSIONS.length >= 1);

  const normalized = normalizeDiscussions([
    {
      id: "t-resolved",
      title: "Solved EOQ question",
      question: "How does setup cost affect EOQ?",
      authorUid: "stu-1",
      authorName: "Nusrat Jahan",
      authorRole: "STUDENT",
      isResolved: true,
      timestampMs: 2000,
      replies: []
    },
    {
      id: "t-open",
      title: "Safety Stock formula doubt",
      question: "Need clarification on lead-time variability",
      authorUid: "stu-2",
      authorName: "Tariqul Islam",
      authorRole: "STUDENT",
      isResolved: false,
      timestampMs: 1000,
      replies: [
        {
          id: "r-peer-1",
          threadId: "t-open",
          body: "Check Module 3 slide 12 for the combined sigma formula.",
          authorUid: "stu-3",
          authorName: "Farhana Akter",
          authorRole: "STUDENT",
          timestampMs: 3000
        }
      ]
    }
  ]);

  assert.equal(normalized.length, 2);
  assert.equal(normalized[0].id, "t-open", "Unresolved active discussions must sort before resolved ones");
  assert.equal(normalized[0].replies.length, 1);

  const threadPayload = buildFirestoreDiscussionThreadPayload({
    id: "t-open",
    title: "Safety Stock formula doubt",
    question: "Need clarification on lead-time variability",
    moduleTag: "Module 3",
    authorUid: "stu-2",
    authorName: "Tariqul Islam",
    authorRole: "STUDENT",
    timestampMs: 1000,
    serverTimestampToken: "TS"
  });
  assert.equal(threadPayload.authorRole, "STUDENT");
  assert.equal(threadPayload.isResolved, false);

  const replyPayload = buildFirestoreDiscussionReplyPayload({
    id: "r-peer-1",
    threadId: "t-open",
    body: "Peer student answer",
    authorUid: "stu-3",
    authorName: "Farhana Akter",
    authorRole: "STUDENT",
    timestampMs: 3000,
    serverTimestampToken: "TS"
  });
  assert.equal(replyPayload.threadId, "t-open");
  assert.equal(replyPayload.authorRole, "STUDENT");

  const desktopHtml = fs.readFileSync("./public/desktop/index.html", "utf8");
  assert.ok(desktopHtml.includes('data-view="discussions"') && desktopHtml.includes("Discussion Box"));
  assert.ok(desktopHtml.includes('id="navDiscussionCount"'));

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes("function renderDiscussionBox()") && appJs.includes("function openAskDiscussionModal("));
  assert.ok(appJs.includes('id="discussionQuestionForm"') && appJs.includes("discussion-reply-form"));
});

test("Pending student registration requires Admin Panel approval before progress tracking, activities, or certificate generation unlock", () => {
  // Preset official directory students remain ACTIVE & verified while new self-registrations start PENDING_VERIFICATION
  assert.ok(AVAILABLE_USERS.filter((u) => u.role === "STUDENT").every((u) => u.accountStatus === "ACTIVE" && u.isVerified === true));

  const newStudentPayload = buildFirestoreUserAccountPayload({
    uid: "pending-stu-101",
    studentId: "ISCEB-2026-101",
    fullName: "Nafisa Tabassum",
    email: "nafisa@isceb-student.org",
    isCreate: true,
    serverTimestampToken: "TS"
  });
  assert.equal(newStudentPayload.accountStatus, "PENDING_VERIFICATION");
  assert.equal(newStudentPayload.isVerified, false);

  // Even if completion maps exist, unapproved students remain locked at 0 progress and cannot generate certificates
  const allCompletedMap = Object.fromEntries(INITIAL_CLASSES.map((c) => [c.id, { completed: true }]));
  const unapprovedCertRes = evaluateCertificateEligibility({
    classes: INITIAL_CLASSES,
    completedMap: allCompletedMap,
    exams: INITIAL_EXAMS,
    examAttempts: INITIAL_EXAMS.map((ex) => ({ examId: ex.id, passed: true })),
    assignments: INITIAL_ASSIGNMENTS,
    assignmentSubmissionsMap: Object.fromEntries(INITIAL_ASSIGNMENTS.map((a) => [a.id, { text: "Done", submittedAt: 1000 }])),
    isGuest: false,
    isApprovedStudent: false
  });
  assert.equal(unapprovedCertRes.eligible, false);
  assert.equal(unapprovedCertRes.completedClasses, 0);
  assert.equal(unapprovedCertRes.allClassesCompleted, false);
  assert.ok(unapprovedCertRes.missingRequirements.some((r) => r.includes("ISCEB Admin Panel approval")));

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes("function isApprovedStudentUser(") && appJs.includes("function isPendingStudentApproval("));
  assert.ok(!appJs.includes('if (user.role === "ADMIN" || isAdminUser()) return true;'), "isApprovedStudentUser(stu) must evaluate target student, not active Admin session");
  assert.ok(appJs.includes("function canActiveUserRecordActivity(") && appJs.includes("function applyRemoteOwnUserApproval("));
  assert.ok(appJs.includes("function adminSetStudentApproval("));
  assert.ok(appJs.includes('data-action="admin-approve-student"') && appJs.includes('data-action="admin-reject-student"'));
  assert.ok(appJs.includes("Pending Student Approvals") && appJs.includes("Approved ISCEB Students List"));
});

test("Desktop Web Portal purges legacy pre-OTP Developer passwords and enforces official phone entry + OTP allowlist", async () => {
  assert.equal(DESKTOP_AUTH_STORAGE_KEY, "isceb_desktop_admin_auth_otp_v2");
  assert.equal(officialAdminPhoneDisplay(ADMIN_AMIRUL_ID), "01715-282905");
  assert.equal(officialAdminPhoneMaskedHint(ADMIN_AMIRUL_ID), "017**-***905");
  assert.equal(officialAdminPhoneE164(ADMIN_AMIRUL_ID), "+8801715282905");
  assert.equal(officialAdminPhoneDisplay(ADMIN_NAFIUL_ID), "01740-415693");
  assert.equal(officialAdminPhoneMaskedHint(ADMIN_NAFIUL_ID), "017**-***693");
  assert.equal(officialAdminPhoneE164(ADMIN_NAFIUL_ID), "+8801740415693");
  assert.equal(normalizePhoneToE164("01740-415693"), "+8801740415693");
  assert.ok(validateDesktopPasswordStrength("01740-415693", ADMIN_NAFIUL_ID) !== null);

  const mem = new Map([
    [
      "isceb_desktop_admin_auth_v1",
      JSON.stringify({
        pepper: "old-pepper",
        admins: {
          [ADMIN_NAFIUL_ID]: { saltHex: "abcd", hashHex: "1234" }
        },
        session: { adminId: ADMIN_NAFIUL_ID, token: "old-tok", hmacHex: "old-mac", expiresAt: Date.now() + 999999 }
      })
    ]
  ]);
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, v),
    removeItem: (k) => mem.delete(k)
  };
  const auth = createDesktopAdminAuthStore({ storage });

  assert.equal(mem.has("isceb_desktop_admin_auth_v1"), false, "Legacy v1 password store must be deleted so Developer resets via OTP");
  assert.equal(auth.isAdminConfigured(ADMIN_NAFIUL_ID), false);
  assert.equal(auth.isAdminConfigured(ADMIN_AMIRUL_ID), false);
  assert.equal(await auth.getValidatedSessionAdminId(), null);

  const summaries = auth.getSummaries();
  assert.equal(summaries[0].configured, false);
  assert.equal(summaries[1].configured, false);
  assert.equal(summaries[0].mobileNumber, "01715-282905");
  assert.equal(summaries[0].e164Phone, "+8801715282905");
  assert.equal(summaries[1].mobileNumber, "01740-415693");
  assert.equal(summaries[1].e164Phone, "+8801740415693");

  // Setup Amirul with verified official phone OTP
  const setup1 = await auth.setupInitialPassword(ADMIN_AMIRUL_ID, "BrbExecutive#91", "BrbExecutive#91", "", "+8801715282905");
  assert.equal(setup1.ok, true);

  // Reject wrong / unlisted phone for Nafiul setup
  const badPhoneSetup = await auth.setupInitialPassword(ADMIN_NAFIUL_ID, "DevGuard!842", "DevGuard!842", "", "+8801999999999");
  assert.equal(badPhoneSetup.ok, false);

  // Verified Nafiul fixed phone (+8801740415693) authorizes setup directly without invite code
  const okSetup2 = await auth.setupInitialPassword(ADMIN_NAFIUL_ID, "DevGuard!842", "DevGuard!842", "", "+8801740415693");
  assert.equal(okSetup2.ok, true);

  // Reset/format password rejects mismatched phone, accepts matching verified fixed phone
  const badReset = await auth.resetPasswordWithRecoveryOrGoogle(
    ADMIN_NAFIUL_ID,
    "",
    "",
    "DevFormatted#99",
    "DevFormatted#99",
    "+8801715282905"
  );
  assert.equal(badReset.ok, false);

  const okReset = await auth.resetPasswordWithRecoveryOrGoogle(
    ADMIN_NAFIUL_ID,
    "",
    "",
    "DevFormatted#99",
    "DevFormatted#99",
    "+8801740415693"
  );
  assert.equal(okReset.ok, true);
  assert.equal((await auth.authenticate(ADMIN_NAFIUL_ID, "DevFormatted#99")).ok, true);

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes('id="deskAdminPhoneInput"') && appJs.includes("officialAdminPhoneMaskedHint"));
  assert.ok(appJs.includes("normalizePhoneToE164(enteredRaw) !== expectedE164"), "Phone input must strictly match admin allowlist");
  assert.ok(appJs.includes("isceb-admin-otp-verifier"), "Phone OTP must run on isolated secondary FirebaseApp");
  assert.ok(appJs.includes('data-action="send-admin-otp"') && appJs.includes('data-action="verify-admin-otp"'));
});

test("Desktop Web Portal supports free card-less Google admin verification and removes insecure fallback bypass", async () => {
  assert.equal(officialAdminEmail(ADMIN_AMIRUL_ID), "amirul.islam@isceb.org");
  assert.equal(officialAdminEmail(ADMIN_NAFIUL_ID), "www.mdnafiulislam@gmail.com");

  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, v),
    removeItem: (k) => mem.delete(k)
  };
  const auth = createDesktopAdminAuthStore({ storage });

  const setup1 = await auth.setupInitialPassword(
    ADMIN_AMIRUL_ID,
    "BrbExecutive#91",
    "BrbExecutive#91",
    "",
    "",
    "AMIRUL.ISLAM@isceb.org"
  );
  assert.equal(setup1.ok, true);

  // Mismatched student Google email must be rejected when another admin is already configured
  const badSetup2 = await auth.setupInitialPassword(
    ADMIN_NAFIUL_ID,
    "DevGuard!842",
    "DevGuard!842",
    "",
    "",
    "random.student@gmail.com"
  );
  assert.equal(badSetup2.ok, false);

  // Matching official Google email authorizes setup directly without card/SMS or invite token
  const okSetup2 = await auth.setupInitialPassword(
    ADMIN_NAFIUL_ID,
    "DevGuard!842",
    "DevGuard!842",
    "",
    "",
    "www.mdnafiulislam@gmail.com"
  );
  assert.equal(okSetup2.ok, true);

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes('id="deskAdminGoogleVerifyCard"'));
  assert.ok(appJs.includes('id="deskAdminVerifyGoogleBtn"'));
  assert.ok(appJs.includes("FREE • NO CARD"));
  assert.ok(!appJs.includes("Firebase SMS unavailable yet? Unlock First-Time Setup"));
  assert.ok(!appJs.includes("allow-admin-setup-fallback"));
});

test("Desktop Web Portal never persists admin sessions and auto-logouts on close, reopen, or background timeout", async () => {
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, v),
    removeItem: (k) => mem.delete(k)
  };
  const auth1 = createDesktopAdminAuthStore({ storage });
  const res = await auth1.setupInitialPassword(ADMIN_NAFIUL_ID, "DevGuard!842", "DevGuard!842", "", "", "www.mdnafiulislam@gmail.com");
  assert.equal(res.ok, true);
  assert.equal(await auth1.getValidatedSessionAdminId(), ADMIN_NAFIUL_ID);

  // Storage must NEVER persist the session token
  const rawSaved = JSON.parse(storage.getItem(DESKTOP_AUTH_STORAGE_KEY));
  assert.equal(rawSaved.session, null);

  // Simulate closing and reopening the app/browser -> fresh store instance must be logged out automatically
  const auth2 = createDesktopAdminAuthStore({ storage });
  assert.equal(await auth2.getValidatedSessionAdminId(), null);

  // Even if an older version left a persisted session in localStorage, startup must purge it immediately
  mem.set(
    DESKTOP_AUTH_STORAGE_KEY,
    JSON.stringify({
      ...rawSaved,
      session: { adminId: ADMIN_NAFIUL_ID, token: "stale-tok", expiresAt: Date.now() + 999999, macHex: "stale" }
    })
  );
  const auth3 = createDesktopAdminAuthStore({ storage });
  assert.equal(await auth3.getValidatedSessionAdminId(), null);
  assert.equal(JSON.parse(storage.getItem(DESKTOP_AUTH_STORAGE_KEY)).session, null);

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes('window.addEventListener("pagehide"'));
  assert.ok(appJs.includes('window.addEventListener("pageshow"'));
  assert.ok(appJs.includes("ADMIN_BACKGROUND_AUTO_LOGOUT_MS"));
  assert.ok(appJs.includes("autoLogoutAdminOnExit"));
});

test("Desktop Web Portal enforces single cross-device admin password and never auto-opens New Password setup", async () => {
  const memA = new Map();
  const memB = new Map();
  const makeStorage = (m) => ({
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, v),
    removeItem: (k) => m.delete(k)
  });

  const devA = createDesktopAdminAuthStore({ storage: makeStorage(memA) });
  const devB = createDesktopAdminAuthStore({ storage: makeStorage(memB) });

  // Unverified setup on fresh Device B is strictly blocked
  const rogue = await devB.setupInitialPassword(ADMIN_NAFIUL_ID, "Attacker#99", "Attacker#99");
  assert.equal(rogue.ok, false);

  // Real developer sets single master password on Device A via verified Google email
  const setupA = await devA.setupInitialPassword(ADMIN_NAFIUL_ID, "MasterKey#77", "MasterKey#77", "", "", "www.mdnafiulislam@gmail.com");
  assert.equal(setupA.ok, true);
  const exported = devA.exportCloudCredentialPayload(ADMIN_NAFIUL_ID);
  assert.ok(exported && exported.saltHex && exported.hashHex);

  // Cloud claim flag blocks creating another password on Device B even with verified Google email
  devB.setCloudClaimedStatus(ADMIN_NAFIUL_ID, true);
  const blockedReSetup = await devB.setupInitialPassword(ADMIN_NAFIUL_ID, "OtherPass#88", "OtherPass#88", "", "", "www.mdnafiulislam@gmail.com");
  assert.equal(blockedReSetup.ok, false);

  // Importing canonical cloud credential syncs the exact single password onto Device B
  assert.equal(devB.importCloudCredentials(exported), true);
  assert.equal((await devB.authenticate(ADMIN_NAFIUL_ID, "OtherPass#88")).ok, false);
  assert.equal((await devB.authenticate(ADMIN_NAFIUL_ID, "MasterKey#77")).ok, true);

  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  assert.ok(appJs.includes("syncAdminCredentialsFromCloud"));
  assert.ok(appJs.includes("pushAdminCloudCredentialToFirestore"));
  assert.ok(appJs.includes('desktopAdminAuthMode === "setup" && canExplicitlySetup'));
  assert.ok(appJs.includes("Verify Google (Sync Existing Password)"));
});

test("Guest Preview unlocks strictly first 3 published classes globally (class-1..class-3) and locks all remaining classes", () => {
  const appJs = fs.readFileSync("./public/desktop/app.js", "utf8");
  const css = fs.readFileSync("./public/desktop/styles.css", "utf8");

  assert.ok(appJs.includes("const GUEST_DEMO_CLASS_LIMIT = 3;"));
  assert.ok(appJs.includes("function sortClassesGlobally("));
  assert.ok(appJs.includes("function getGuestUnlockedClassIds("));
  assert.ok(appJs.includes("function isClassLockedForGuest("));
  assert.ok(appJs.includes('id="guestLockedClassGate"'));
  assert.ok(appJs.includes('id="guestPreviewBanner"'));
  assert.ok(appJs.includes("if (isClassLockedForGuest(targetId))"));
  assert.ok(css.includes(".guest-demo-banner"));
  assert.ok(css.includes(".list-item.is-guest-locked"));
});
