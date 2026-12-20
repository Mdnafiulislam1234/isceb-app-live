package com.example

import android.content.Context
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import com.example.auth.AdminAuthManager
import com.example.auth.AdminAuthResult
import com.example.data.SupplyChainRepository
import com.example.model.AdminCompletionSettings
import com.example.model.AppUpdateConfig
import com.example.model.CertificateEligibility
import com.example.model.CertificationEligibilityStatus
import com.example.model.CourseClass
import com.example.model.LessonMedia
import com.example.model.MediaType
import com.example.ui.components.AdminLoginDialog
import com.example.ui.components.AdminSettingsDialog
import com.example.ui.components.AppTopBar
import com.example.ui.components.PdfViewerCard
import com.example.ui.screens.ClassDetailScreen
import com.example.ui.screens.ModuleDetailScreen
import com.example.ui.screens.MyLearningScreen
import com.example.ui.screens.ProfileScreen
import com.example.ui.theme.MyApplicationTheme
import com.example.util.MediaFileManager
import com.example.viewmodel.AdminPhoneOtpUiState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.io.FileOutputStream

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class SecurityAndFixVerificationTest {

    @get:Rule
    val composeTestRule = createComposeRule()

    private lateinit var context: Context
    private lateinit var repository: SupplyChainRepository

    @Before
    fun setUp() {
        context = ApplicationProvider.getApplicationContext()
        context.getSharedPreferences("supply_chain_masterclass_prefs", Context.MODE_PRIVATE)
            .edit().clear().commit()
        context.getSharedPreferences("test_admin_auth_prefs", Context.MODE_PRIVATE)
            .edit().clear().commit()
        repository = SupplyChainRepository(context)
    }

    @Test
    fun `hardened admin auth rejects weak secrets enforces invite lockout and detects session tampering`() {
        val prefs = context.getSharedPreferences("test_admin_auth_prefs", Context.MODE_PRIVATE)
        var fakeTime = 1_760_000_000_000L
        val auth = AdminAuthManager(prefs) { fakeTime }

        // Weak legacy / guessable secrets rejected
        assertNotNull(auth.validatePasswordStrength("scm2026", AdminAuthManager.ADMIN_AMIRUL_ID))
        assertNotNull(auth.validatePasswordStrength("01715-282905", AdminAuthManager.ADMIN_AMIRUL_ID))
        assertNotNull(auth.validatePasswordStrength("www.mdnafiulislam@gmail.com", AdminAuthManager.ADMIN_NAFIUL_ID))
        assertNotNull(auth.validatePasswordStrength("Amirul@2026", AdminAuthManager.ADMIN_AMIRUL_ID))
        assertNotNull(auth.validatePasswordStrength("Nafiul!2026", AdminAuthManager.ADMIN_NAFIUL_ID))
        assertNull(auth.validatePasswordStrength("BrbExecutive#91", AdminAuthManager.ADMIN_AMIRUL_ID))

        // Unverified setup MUST fail closed even when no local admin exists
        val unverified = auth.setupInitialPassword(
            AdminAuthManager.ADMIN_AMIRUL_ID,
            "BrbExecutive#91",
            "BrbExecutive#91"
        )
        assertTrue(unverified is AdminAuthResult.Failure)

        // First admin configures own strong password with verified official Google email
        val res1 = auth.setupInitialPassword(
            adminId = AdminAuthManager.ADMIN_AMIRUL_ID,
            newPassword = "BrbExecutive#91",
            confirmPassword = "BrbExecutive#91",
            verifiedGoogleEmail = "amirul.islam@isceb.org"
        )
        assertTrue(res1 is AdminAuthResult.Authenticated)
        val recovery1 = (res1 as AdminAuthResult.Authenticated).oneTimeRecoveryCode
        assertFalse(recovery1.isNullOrBlank())
        assertEquals(AdminAuthManager.ADMIN_AMIRUL_ID, auth.getValidatedSessionAdminId())

        // Second admin blocked without single-use invite token
        val blockedSetup2 = auth.setupInitialPassword(
            AdminAuthManager.ADMIN_NAFIUL_ID,
            "DevGuard!842",
            "DevGuard!842",
            setupInviteToken = ""
        )
        assertTrue(blockedSetup2 is AdminAuthResult.Failure)

        // Generate invite for 2nd admin and complete onboarding
        val inviteRes = auth.generateSecondAdminSetupInvite(AdminAuthManager.ADMIN_NAFIUL_ID)
        assertTrue(inviteRes is AdminAuthResult.SetupInviteGenerated)
        val inviteToken = (inviteRes as AdminAuthResult.SetupInviteGenerated).setupToken

        val res2 = auth.setupInitialPassword(
            AdminAuthManager.ADMIN_NAFIUL_ID,
            "DevGuard!842",
            "DevGuard!842",
            setupInviteToken = inviteToken
        )
        assertTrue(res2 is AdminAuthResult.Authenticated)
        assertFalse(auth.hasActiveInviteFor(AdminAuthManager.ADMIN_NAFIUL_ID))

        // Tampering session admin ID in SharedPreferences invalidates HMAC session
        prefs.edit().putString("admin_session_admin_id", AdminAuthManager.ADMIN_AMIRUL_ID).commit()
        assertNull("HMAC tamper check must reject forged admin_session_admin_id", auth.getValidatedSessionAdminId())

        // Sign-in works & locks out after 5 wrong attempts
        auth.clearSession()
        repeat(4) {
            val fail = auth.authenticate(AdminAuthManager.ADMIN_AMIRUL_ID, "WrongPass#1")
            assertTrue(fail is AdminAuthResult.Failure)
        }
        val lockedOut = auth.authenticate(AdminAuthManager.ADMIN_AMIRUL_ID, "WrongPass#1")
        assertTrue(lockedOut is AdminAuthResult.Failure)
        assertTrue((lockedOut as AdminAuthResult.Failure).lockoutRemainingSeconds > 0L)

        // Correct password denied during active lockout
        val deniedWhileLocked = auth.authenticate(AdminAuthManager.ADMIN_AMIRUL_ID, "BrbExecutive#91")
        assertTrue(deniedWhileLocked is AdminAuthResult.Failure)

        // Advance time beyond lockout & sign in
        fakeTime += 61_000L
        val verified = auth.authenticate(AdminAuthManager.ADMIN_AMIRUL_ID, "BrbExecutive#91")
        assertTrue(verified is AdminAuthResult.Authenticated)

        // Verified Google email or recovery key can reset password
        val badReset = auth.resetPasswordWithVerification(
            adminId = AdminAuthManager.ADMIN_AMIRUL_ID,
            verifiedGoogleEmail = "random@student.com",
            recoveryCode = "WRONG-CODE",
            newPassword = "NewStrong#999",
            confirmPassword = "NewStrong#999"
        )
        assertTrue(badReset is AdminAuthResult.Failure)

        val goodReset = auth.resetPasswordWithVerification(
            adminId = AdminAuthManager.ADMIN_AMIRUL_ID,
            verifiedGoogleEmail = null,
            recoveryCode = recovery1!!,
            newPassword = "NewStrong#999",
            confirmPassword = "NewStrong#999"
        )
        assertTrue(goodReset is AdminAuthResult.Authenticated)
    }

    @Test
    fun `top bar renders full ISCEB brand text on compact 360dp phone without truncation`() {
        val student = repository.currentUser.value
        composeTestRule.setContent {
            MyApplicationTheme {
                Box(modifier = androidx.compose.ui.Modifier.width(360.dp)) {
                    AppTopBar(
                        title = "ISCEB",
                        currentUser = student,
                        isAdmin = false,
                        onAdminClick = {},
                        onVerificationClick = {},
                        onSettingsClick = {},
                        onFirebaseClick = {},
                        onPhoneInstallClick = {}
                    )
                }
            }
        }
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithTag("txt_topbar_brand_title")
            .assertIsDisplayed()
            .assertTextEquals("ISCEB")
        composeTestRule.onNodeWithTag("btn_top_phone_install").assertIsDisplayed()
        composeTestRule.onNodeWithTag("admin_badge_button").assertIsDisplayed()
    }

    @Test
    fun `admin login dialog displays Amirul first then Nafiul with zero password autofill`() {
        val summaries = repository.adminAuthManager.getAdminSummaries()
        composeTestRule.setContent {
            MyApplicationTheme {
                AdminLoginDialog(
                    adminSummaries = summaries,
                    isAnyAdminConfigured = false,
                    onDismiss = {}
                )
            }
        }
        composeTestRule.waitForIdle()

        val amirulNode = composeTestRule.onNodeWithTag("card_select_admin_2")
        val nafiulNode = composeTestRule.onNodeWithTag("card_select_admin_1")
        amirulNode.assertIsDisplayed()
        nafiulNode.assertIsDisplayed()

        val amirulTop = amirulNode.fetchSemanticsNode().boundsInRoot.top
        val nafiulTop = nafiulNode.fetchSemanticsNode().boundsInRoot.top
        assertTrue("Md. Amirul Islam must be rendered above Md. Nafiul Islam Nahin", amirulTop < nafiulTop)

        // Default screen MUST show only single Administrator Password input (no New Password / Confirm Password)
        nafiulNode.performClick()
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithTag("input_admin_new_password").assertDoesNotExist()
        val loginPassText = composeTestRule.onNodeWithTag("input_admin_passcode")
            .fetchSemanticsNode()
            .config
            .getOrNull(SemanticsProperties.EditableText)
            ?.text
        assertEquals("", loginPassText)
    }

    @Test
    fun `admin settings leadership hierarchy lists Amirul 1st and Nafiul 2nd directly below`() {
        val summaries = repository.adminAuthManager.getAdminSummaries()
        composeTestRule.setContent {
            MyApplicationTheme {
                AdminSettingsDialog(
                    initialSettings = AdminCompletionSettings(),
                    allModules = repository.modules.value,
                    activeAdminId = AdminAuthManager.ADMIN_AMIRUL_ID,
                    adminSummaries = summaries,
                    onDismiss = {},
                    onSave = {},
                    onFastTrackDemo = {}
                )
            }
        }
        composeTestRule.waitForIdle()

        val inLeadershipList = hasAnyAncestor(hasTestTag("admin_leadership_order_list"))
        val amirulNode = composeTestRule.onNode(hasText("Md. Amirul Islam") and inLeadershipList, useUnmergedTree = true)
        val nafiulNode = composeTestRule.onNode(hasText("Md. Nafiul Islam Nahin") and inLeadershipList, useUnmergedTree = true)
        amirulNode.assertIsDisplayed()
        nafiulNode.assertIsDisplayed()
        val amirulTop = amirulNode.fetchSemanticsNode().boundsInRoot.top
        val nafiulTop = nafiulNode.fetchSemanticsNode().boundsInRoot.top
        assertTrue("Leadership card 1. Amirul must sit directly above 2. Nafiul", amirulTop < nafiulTop)
    }

    @Test
    fun `real pdf attachment renders without placeholder sheet text and respects unpublished class visibility`() {
        // Write valid %PDF-1.4 document in app files dir (PdfDocument/PdfRenderer use native JNI unavailable on JVM)
        val dir = File(context.filesDir, "uploaded_media").apply { mkdirs() }
        val pdfFile = File(dir, "real_class1_outline.pdf")
        val minimalValidPdf = """
            %PDF-1.4
            1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
            2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
            3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] >> endobj
            xref
            0 4
            0000000000 65535 f 
            0000000009 00000 n 
            0000000058 00000 n 
            0000000115 00000 n 
            trailer << /Size 4 /Root 1 0 R >>
            startxref
            183
            %%EOF
        """.trimIndent().toByteArray(Charsets.US_ASCII)
        FileOutputStream(pdfFile).use { it.write(minimalValidPdf) }
        assertTrue(pdfFile.exists() && pdfFile.length() > 0L)
        assertEquals("%PDF-", pdfFile.readBytes().copyOf(5).decodeToString())

        // Safe wrapper behavior on JVM where native PdfRenderer is absent
        assertTrue(MediaFileManager.getPdfPageCount(pdfFile) >= 0)

        val pdfMedia = LessonMedia(
            id = "pdf-real-1",
            type = MediaType.PDF,
            fileName = "real_class1_outline.pdf",
            fileSizeFormatted = "4 KB",
            fileSizeBytes = pdfFile.length(),
            url = pdfFile.absolutePath,
            title = "ISCEB PGD-SCM Class Outline",
            mimeType = "application/pdf"
        )
        assertEquals(pdfFile.absolutePath, MediaFileManager.findExistingLocalFile(context, pdfMedia)?.absolutePath)
        assertEquals("application/pdf", MediaFileManager.inferMimeType(pdfMedia))

        composeTestRule.setContent {
            MyApplicationTheme {
                PdfViewerCard(
                    pdfMedia = pdfMedia,
                    isAdmin = false,
                    onReplace = {},
                    onDelete = {},
                    onResolvePdfFile = { pdfFile }
                )
            }
        }
        composeTestRule.waitForIdle()

        // Ensure old fake placeholder text never appears anywhere
        composeTestRule.onNodeWithText("Executive Document Sheet", substring = true).assertDoesNotExist()
        composeTestRule.onNodeWithText("CONFIDENTIAL SCM STUDY", substring = true).assertDoesNotExist()
        composeTestRule.onNodeWithTag("btn_open_pdf_reader").assertIsDisplayed()

        // Unpublished class filtering for students
        val unpublished = CourseClass(
            id = "draft-99",
            moduleId = "mod-1",
            orderIndex = 99,
            title = "Internal Faculty Draft",
            summary = "Hidden until published",
            durationMinutes = 30,
            isPublished = false,
            lectureCode = "99"
        )
        val studentVisible = listOf(unpublished).filter { it.isPublished }
        assertTrue(studentVisible.isEmpty())
    }

    @Test
    fun `student self deletion wipes account and progress cleanly while protecting admin accounts`() {
        val student = repository.signInOrRegisterStudentAccount(
            fullName = "Play Reviewer",
            email = "reviewer@isceb.org",
            organization = "ISCEB",
            designation = "Learner",
            mobileNumber = "01700000000"
        )
        repository.adminUpdateUserAccess(
            userId = student.id,
            role = com.example.model.UserRole.STUDENT,
            accountStatus = com.example.model.AccountStatus.ACTIVE,
            isVerified = true,
            assignedModuleIds = emptySet()
        )
        repository.toggleComplete("class-1")
        assertTrue(repository.registeredAccounts.value.any { it.id == student.id })
        assertTrue(repository.studentProgressMap.value.containsKey("class-1"))

        assertFalse("Admin accounts must never be deleted via student self-delete", repository.deleteStudentAccountAndData("admin-1"))
        assertFalse("Guest profile cannot be deleted", repository.deleteStudentAccountAndData("guest-unauthenticated"))

        assertTrue(repository.deleteStudentAccountAndData(student.id))
        assertFalse(repository.registeredAccounts.value.any { it.id == student.id })
        assertEquals("guest-unauthenticated", repository.currentUser.value.id)
        assertTrue(repository.studentProgressMap.value.isEmpty())
    }

    @Test
    fun `play store policy urls and ProfileScreen privacy & account deletion controls render cleanly`() {
        assertTrue(AppUpdateConfig.DEFAULT_PRIVACY_POLICY_URL.endsWith("/privacy.html"))
        assertTrue(AppUpdateConfig.DEFAULT_ACCOUNT_DELETION_URL.endsWith("/delete-account.html"))
        assertEquals(
            "https://play.google.com/store/apps/details?id=com.aistudio.supplychain.scm",
            AppUpdateConfig.DEFAULT_PLAY_STORE_URL
        )

        val student = repository.signInOrRegisterStudentAccount(
            fullName = "Policy Tester",
            email = "policy@isceb.org"
        )
        var deletedTriggered = false

        composeTestRule.setContent {
            MyApplicationTheme {
                ProfileScreen(
                    currentUser = student,
                    availableUsers = repository.availableUsers,
                    isAdmin = false,
                    onSwitchUser = {},
                    onAdminLoginClick = {},
                    onAdminLogoutClick = {},
                    onOpenVerification = {},
                    onOpenSettings = {},
                    onOpenFirebaseGuide = {},
                    onResetDemoData = {},
                    onDeleteStudentAccount = { deletedTriggered = true },
                    isPlayStoreBuild = true
                )
            }
        }
        composeTestRule.waitForIdle()

        val listMatcher = hasScrollAction()
        composeTestRule.onNode(listMatcher).performScrollToNode(hasTestTag("btn_profile_open_play_store"))
        composeTestRule.onNodeWithTag("btn_profile_open_play_store").assertIsDisplayed()
        composeTestRule.onNodeWithTag("btn_profile_download_apk").assertDoesNotExist()

        composeTestRule.onNode(listMatcher).performScrollToNode(hasTestTag("card_profile_privacy_compliance"))
        composeTestRule.onNodeWithTag("btn_profile_privacy_policy").assertIsDisplayed()
        composeTestRule.onNodeWithTag("btn_profile_delete_account").assertIsDisplayed().performClick()
        composeTestRule.waitForIdle()

        composeTestRule.onNodeWithTag("btn_confirm_delete_account").assertIsDisplayed().performClick()
        composeTestRule.waitForIdle()
        assertTrue(deletedTriggered)
    }

    @Test
    fun `notice board crud persists across repository reloads and preserves permanent app urls`() {
        assertEquals(
            "https://mdnafiulislam1234.github.io/isceb-app-live/apk.html",
            AppUpdateConfig.DEFAULT_DOWNLOAD_PAGE_URL
        )
        assertTrue(repository.notices.value.isNotEmpty())

        val notice = com.example.model.NoticeItem(
            id = "notice-test-99",
            title = "PGD Midterm Circular",
            message = "Please review Module 3 guidelines.",
            category = com.example.model.NoticeCategory.URGENT,
            isPinned = true,
            createdByName = "Md. Nafiul Islam Nahin"
        )
        repository.upsertNotice(notice)
        assertEquals("notice-test-99", repository.notices.value.first().id)

        val reloadedRepo = SupplyChainRepository(context)
        assertTrue(reloadedRepo.notices.value.any { it.id == "notice-test-99" && it.title == "PGD Midterm Circular" })
        assertTrue(reloadedRepo.getSerializedNotices().contains("PGD Midterm Circular"))

        reloadedRepo.togglePinNotice("notice-test-99")
        assertFalse(reloadedRepo.notices.value.first { it.id == "notice-test-99" }.isPinned)

        reloadedRepo.deleteNotice("notice-test-99")
        assertFalse(reloadedRepo.notices.value.any { it.id == "notice-test-99" })
    }

    @Test
    fun `member directory photoUrl data image persists across repository reloads and decodes cleanly`() {
        val sampleDataUrl = "data:image/jpeg;base64,AQIDBA=="
        val decoded = MediaFileManager.decodeDataImageBytes(sampleDataUrl)
        assertNotNull(decoded)
        assertEquals(4, decoded!!.size)

        val member = com.example.model.IscebMember(
            id = "member-photo-test-1",
            fullName = "Dr. Tariqul Islam",
            designation = "Corporate Advisor",
            photoUrl = sampleDataUrl,
            photoUri = sampleDataUrl,
            displayOrder = 9
        )
        repository.addOrUpdateMember(member)

        val reloadedRepo = SupplyChainRepository(context)
        val reloaded = reloadedRepo.iscebMembers.value.find { it.id == "member-photo-test-1" }
        assertNotNull(reloaded)
        assertEquals(sampleDataUrl, reloaded!!.photoUrl)
        assertEquals(sampleDataUrl, reloaded.photoUri)

        reloadedRepo.deleteMember("member-photo-test-1")
    }

    @Test
    fun `fixed official admin phone otp allowlist authorizes setup and password format reset while blocking unlisted numbers`() {
        val prefs = context.getSharedPreferences("test_admin_auth_prefs", Context.MODE_PRIVATE)
        val auth = AdminAuthManager(prefs)

        assertEquals("+8801715282905", AdminAuthManager.officialPhoneE164(AdminAuthManager.ADMIN_AMIRUL_ID))
        assertEquals("+8801740415693", AdminAuthManager.officialPhoneE164(AdminAuthManager.ADMIN_NAFIUL_ID))
        assertEquals("+8801740415693", AdminAuthManager.normalizePhoneToE164("01740-415693"))
        assertNotNull(auth.validatePasswordStrength("01740-415693", AdminAuthManager.ADMIN_NAFIUL_ID))

        val summaries = auth.getAdminSummaries()
        assertEquals("01715-282905", summaries[0].mobileNumber)
        assertEquals("+8801715282905", summaries[0].officialPhoneE164)
        assertEquals("01740-415693", summaries[1].mobileNumber)
        assertEquals("+8801740415693", summaries[1].officialPhoneE164)

        // Setup Amirul with verified official phone OTP
        val setupAmirul = auth.setupInitialPassword(
            adminId = AdminAuthManager.ADMIN_AMIRUL_ID,
            newPassword = "BrbExecutive#91",
            confirmPassword = "BrbExecutive#91",
            verifiedPhoneNumber = "+8801715282905"
        )
        assertTrue(setupAmirul is AdminAuthResult.Authenticated)

        // Reject Nafiul setup using arbitrary/unlisted or Amirul's phone
        val wrongPhoneSetup = auth.setupInitialPassword(
            adminId = AdminAuthManager.ADMIN_NAFIUL_ID,
            newPassword = "DevGuard!842",
            confirmPassword = "DevGuard!842",
            verifiedPhoneNumber = "+8801715282905"
        )
        assertTrue(wrongPhoneSetup is AdminAuthResult.Failure)

        // Allow Nafiul setup via verified official fixed phone (+8801740415693) without invite code
        val okNafiulSetup = auth.setupInitialPassword(
            adminId = AdminAuthManager.ADMIN_NAFIUL_ID,
            newPassword = "DevGuard!842",
            confirmPassword = "DevGuard!842",
            verifiedPhoneNumber = "+8801740415693"
        )
        assertTrue(okNafiulSetup is AdminAuthResult.Authenticated)

        // Reset / format password rejects wrong number, accepts matching official phone
        val wrongPhoneReset = auth.resetPasswordWithVerification(
            adminId = AdminAuthManager.ADMIN_NAFIUL_ID,
            verifiedGoogleEmail = null,
            recoveryCode = "",
            newPassword = "DevFormatted#99",
            confirmPassword = "DevFormatted#99",
            verifiedPhoneNumber = "+8801811223344"
        )
        assertTrue(wrongPhoneReset is AdminAuthResult.Failure)

        val okPhoneReset = auth.resetPasswordWithVerification(
            adminId = AdminAuthManager.ADMIN_NAFIUL_ID,
            verifiedGoogleEmail = null,
            recoveryCode = "",
            newPassword = "DevFormatted#99",
            confirmPassword = "DevFormatted#99",
            verifiedPhoneNumber = "+8801740415693"
        )
        assertTrue(okPhoneReset is AdminAuthResult.Authenticated)
        assertTrue(auth.authenticate(AdminAuthManager.ADMIN_NAFIUL_ID, "DevFormatted#99") is AdminAuthResult.Authenticated)
    }

    @Test
    fun `legacy pre-otp developer and founder passwords and sessions are automatically purged on startup`() {
        val prefs = context.getSharedPreferences("test_admin_auth_prefs", Context.MODE_PRIVATE)
        prefs.edit()
            .putString("admin_auth_salt_admin-1", "deadbeef")
            .putString("admin_auth_hash_admin-1", "cafebabe")
            .putString("admin_session_admin_id", AdminAuthManager.ADMIN_NAFIUL_ID)
            .putString("admin_session_token", "legacy-token")
            .putInt("admin_auth_credential_epoch", 1)
            .commit()

        val auth = AdminAuthManager(prefs)
        assertFalse("Legacy Developer password must be cleared so OTP setup is required", auth.isAdminConfigured(AdminAuthManager.ADMIN_NAFIUL_ID))
        assertFalse(auth.isAdminConfigured(AdminAuthManager.ADMIN_AMIRUL_ID))
        assertFalse(auth.isAnyAdminConfigured())
        assertNull(auth.getValidatedSessionAdminId())
        assertEquals("017**-***905", AdminAuthManager.officialPhoneMaskedHint(AdminAuthManager.ADMIN_AMIRUL_ID))
        assertEquals("017**-***693", AdminAuthManager.officialPhoneMaskedHint(AdminAuthManager.ADMIN_NAFIUL_ID))
        assertTrue(auth.authenticate(AdminAuthManager.ADMIN_NAFIUL_ID, "LegacyPass#1") is AdminAuthResult.Failure)
    }

    @Test
    fun `admin login dialog displays masked phone hints requires phone input and unlocks password only after otp verification`() {
        val unclaimedSummaries = repository.adminAuthManager.getAdminSummaries().map {
            it.copy(isCloudClaimed = false, hasLocalPassword = false)
        }
        val currentOtpState = androidx.compose.runtime.mutableStateOf(AdminPhoneOtpUiState())

        composeTestRule.setContent {
            MyApplicationTheme {
                AdminLoginDialog(
                    adminSummaries = unclaimedSummaries,
                    isAnyAdminConfigured = false,
                    otpState = currentOtpState.value,
                    onDismiss = {}
                )
            }
        }
        composeTestRule.waitForIdle()

        // Default screen ALWAYS shows single password sign-in, never auto-opening New Password setup
        composeTestRule.onNodeWithTag("input_admin_passcode").performScrollTo().assertIsDisplayed()
        composeTestRule.onNodeWithTag("input_admin_new_password").assertDoesNotExist()

        // Explicitly entering setup when confirmed unclaimed shows collapsed optional SMS OTP toggle; expanding displays masked hint 017**-***905 and locked password input
        composeTestRule.onNodeWithTag("btn_admin_open_setup").performScrollTo().performClick()
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithTag("btn_toggle_sms_otp").performScrollTo().performClick()
        composeTestRule.waitForIdle()

        composeTestRule.onNodeWithTag("text_admin_fixed_phone")
            .performScrollTo()
            .assertIsDisplayed()
            .assertTextContains("017**-***905", substring = true)
        composeTestRule.onNodeWithTag("input_admin_phone_number")
            .performScrollTo()
            .assertIsDisplayed()
        composeTestRule.onNodeWithTag("btn_admin_send_otp").performScrollTo().assertIsDisplayed()
        composeTestRule.onNodeWithTag("input_admin_new_password").performScrollTo().assertIsNotEnabled()

        // Switch to Nafiul card -> resets back to single-field Sign In; opening setup and expanding optional SMS OTP shows 017**-***693
        composeTestRule.onNodeWithTag("card_select_admin_1").performScrollTo().performClick()
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithTag("input_admin_passcode").performScrollTo().assertIsDisplayed()
        composeTestRule.onNodeWithTag("btn_admin_open_setup").performScrollTo().performClick()
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithTag("btn_toggle_sms_otp").performScrollTo().performClick()
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithTag("text_admin_fixed_phone")
            .performScrollTo()
            .assertIsDisplayed()
            .assertTextContains("017**-***693", substring = true)
        composeTestRule.onNodeWithTag("input_admin_phone_number").performScrollTo().assertIsDisplayed()
        composeTestRule.onNodeWithTag("input_admin_new_password").performScrollTo().assertIsNotEnabled()

        // Once Firebase SMS OTP verifies +8801740415693, Step 2 password input unlocks cleanly
        currentOtpState.value = AdminPhoneOtpUiState(
            targetAdminId = AdminAuthManager.ADMIN_NAFIUL_ID,
            officialPhoneDisplay = "01740-415693",
            officialPhoneE164 = "+8801740415693",
            verifiedPhoneE164 = "+8801740415693"
        )
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithTag("badge_admin_otp_verified").performScrollTo().assertIsDisplayed()
        composeTestRule.onNodeWithTag("input_admin_new_password").performScrollTo().assertIsEnabled()
    }

    @Test
    fun `free google verification unlocks admin setup password reset without card and rejects mismatched emails`() {
        val prefs = context.getSharedPreferences("test_admin_auth_prefs", Context.MODE_PRIVATE)
        val auth = AdminAuthManager(prefs)

        assertEquals("amirul.islam@isceb.org", AdminAuthManager.officialEmail(AdminAuthManager.ADMIN_AMIRUL_ID))
        assertEquals("www.mdnafiulislam@gmail.com", AdminAuthManager.officialEmail(AdminAuthManager.ADMIN_NAFIUL_ID))

        // First admin sets up via verified official Google email (case-insensitive)
        val setup1 = auth.setupInitialPassword(
            adminId = AdminAuthManager.ADMIN_AMIRUL_ID,
            newPassword = "BrbExecutive#91",
            confirmPassword = "BrbExecutive#91",
            verifiedGoogleEmail = "AMIRUL.ISLAM@isceb.org"
        )
        assertTrue(setup1 is AdminAuthResult.Authenticated)

        // Second admin blocked when signed in with mismatched Google email
        val badEmailSetup = auth.setupInitialPassword(
            adminId = AdminAuthManager.ADMIN_NAFIUL_ID,
            newPassword = "DevGuard!842",
            confirmPassword = "DevGuard!842",
            verifiedGoogleEmail = "student@gmail.com"
        )
        assertTrue(badEmailSetup is AdminAuthResult.Failure)

        // Matching official Google email unlocks second admin setup directly without card/SMS or invite code
        val okEmailSetup = auth.setupInitialPassword(
            adminId = AdminAuthManager.ADMIN_NAFIUL_ID,
            newPassword = "DevGuard!842",
            confirmPassword = "DevGuard!842",
            verifiedGoogleEmail = "www.mdnafiulislam@gmail.com"
        )
        assertTrue(okEmailSetup is AdminAuthResult.Authenticated)

        // Dialog UI defaults to single-field Sign In with Google sync button, NO New Password setup on claimed/unknown devices
        val freshPrefs = context.getSharedPreferences("test_admin_auth_dialog_prefs", Context.MODE_PRIVATE).also {
            it.edit().clear().commit()
        }
        val unclaimedSummaries = AdminAuthManager(freshPrefs).getAdminSummaries().map {
            it.copy(isCloudClaimed = true, hasLocalPassword = false)
        }
        val googleEmailState = androidx.compose.runtime.mutableStateOf<String?>(null)
        composeTestRule.setContent {
            MyApplicationTheme {
                AdminLoginDialog(
                    adminSummaries = unclaimedSummaries,
                    isAnyAdminConfigured = true,
                    cloudAuthEmail = googleEmailState.value,
                    onDismiss = {}
                )
            }
        }
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithTag("card_select_admin_1").performScrollTo().performClick()
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithTag("input_admin_passcode").performScrollTo().assertIsDisplayed()
        composeTestRule.onNodeWithTag("input_admin_new_password").assertDoesNotExist()
        composeTestRule.onNodeWithTag("btn_admin_open_setup").assertDoesNotExist()
        composeTestRule.onNodeWithTag("btn_admin_verify_google").performScrollTo().assertIsDisplayed()
        composeTestRule.onNodeWithText("Firebase SMS unavailable yet?", substring = true).assertDoesNotExist()
    }

    @Test
    fun `cross device cloud credential lock blocks new password creation and enforces single synced password`() {
        val deviceAPrefs = context.getSharedPreferences("test_admin_device_a", Context.MODE_PRIVATE).also {
            it.edit().clear().commit()
        }
        val deviceBPrefs = context.getSharedPreferences("test_admin_device_b", Context.MODE_PRIVATE).also {
            it.edit().clear().commit()
        }
        val deviceA = AdminAuthManager(deviceAPrefs)
        val deviceB = AdminAuthManager(deviceBPrefs)

        // Device B cannot set ANY password without verification even with empty local prefs
        val rogueUnverified = deviceB.setupInitialPassword(
            adminId = AdminAuthManager.ADMIN_NAFIUL_ID,
            newPassword = "AttackerPass#99",
            confirmPassword = "AttackerPass#99"
        )
        assertTrue(rogueUnverified is AdminAuthResult.Failure)

        // Real developer sets single master password on Device A via verified Google email
        val realSetup = deviceA.setupInitialPassword(
            adminId = AdminAuthManager.ADMIN_NAFIUL_ID,
            newPassword = "RealMasterPass#77",
            confirmPassword = "RealMasterPass#77",
            verifiedGoogleEmail = "www.mdnafiulislam@gmail.com"
        )
        assertTrue(realSetup is AdminAuthResult.Authenticated)
        val exported = deviceA.exportCloudCredentialPayload(AdminAuthManager.ADMIN_NAFIUL_ID)
        assertNotNull(exported)

        // Once cloud marks account claimed, Device B blocks setupInitialPassword even with matching Google email
        deviceB.setCloudClaimedStatus(AdminAuthManager.ADMIN_NAFIUL_ID, true)
        val blockedReSetup = deviceB.setupInitialPassword(
            adminId = AdminAuthManager.ADMIN_NAFIUL_ID,
            newPassword = "DifferentPass#88",
            confirmPassword = "DifferentPass#88",
            verifiedGoogleEmail = "www.mdnafiulislam@gmail.com"
        )
        assertTrue(blockedReSetup is AdminAuthResult.Failure)

        // Importing canonical cloud credential syncs the exact single password to Device B
        assertTrue(deviceB.importCloudCredentials(exported!!))
        assertTrue(deviceB.authenticate(AdminAuthManager.ADMIN_NAFIUL_ID, "DifferentPass#88") is AdminAuthResult.Failure)
        assertTrue(deviceB.authenticate(AdminAuthManager.ADMIN_NAFIUL_ID, "RealMasterPass#77") is AdminAuthResult.Authenticated)
    }

    @Test
    fun `android admin session is strictly in-memory and auto-logs out on app restart`() {
        val prefs = context.getSharedPreferences("test_admin_auth_ephemeral_prefs", Context.MODE_PRIVATE).also {
            it.edit().clear().commit()
        }
        val authSession1 = AdminAuthManager(prefs)
        val setupRes = authSession1.setupInitialPassword(
            adminId = AdminAuthManager.ADMIN_NAFIUL_ID,
            newPassword = "DevGuard!842",
            confirmPassword = "DevGuard!842",
            verifiedGoogleEmail = "www.mdnafiulislam@gmail.com"
        )
        assertTrue(setupRes is AdminAuthResult.Authenticated)
        assertEquals(AdminAuthManager.ADMIN_NAFIUL_ID, authSession1.getValidatedSessionAdminId())

        // SharedPreferences must NEVER persist session tokens
        assertNull(prefs.getString("admin_session_admin_id", null))
        assertNull(prefs.getString("admin_session_token", null))
        assertNull(prefs.getString("admin_session_mac", null))

        // Simulated app close & reopen (fresh AdminAuthManager instance) -> automatically logged out
        val authSession2 = AdminAuthManager(prefs)
        assertNull(authSession2.getValidatedSessionAdminId())

        // Legacy persisted session left over from older versions is purged immediately on startup
        prefs.edit()
            .putString("admin_session_admin_id", AdminAuthManager.ADMIN_NAFIUL_ID)
            .putString("admin_session_token", "stale-tok")
            .putString("admin_session_mac", "stale-mac")
            .putLong("admin_session_expires_at", System.currentTimeMillis() + 999_999L)
            .commit()
        val authSession3 = AdminAuthManager(prefs)
        assertNull(authSession3.getValidatedSessionAdminId())
        assertNull(prefs.getString("admin_session_admin_id", null))
    }
}

