package com.example.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.ui.platform.LocalContext
import androidx.compose.material.icons.Icons
import com.example.ui.icons.AdminPanelSettings
import com.example.ui.icons.AttachFile
import androidx.compose.material.icons.filled.CheckCircle
import com.example.ui.icons.Cloud
import com.example.ui.icons.CloudUpload
import androidx.compose.material.icons.filled.Delete
import com.example.ui.icons.Error
import androidx.compose.material.icons.filled.Info
import com.example.ui.icons.Key
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import com.example.data.CloudSyncRepository
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.Image
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import com.example.R
import com.example.auth.AdminAccountStatus
import com.example.auth.AdminAuthManager
import com.example.auth.AdminAuthResult
import com.example.auth.AdminAuthSummary
import com.example.model.CourseClass
import com.example.model.CourseModule
import com.example.model.MediaType
import com.example.ui.theme.DangerRed
import com.example.ui.theme.DevRoyalTeal
import com.example.ui.theme.DevRoyalTealBg
import com.example.ui.theme.DevRoyalTealText
import com.example.ui.theme.GoldDark
import com.example.ui.theme.GoldLight
import com.example.ui.theme.GoldMetallic
import com.example.ui.theme.GoldSoft
import com.example.ui.theme.NavyDark
import com.example.ui.theme.NavyPrimary
import com.example.ui.theme.NavySecondary
import com.example.ui.theme.NavySurface
import com.example.ui.theme.SuccessGreen
import com.example.util.MediaFileManager
import com.example.util.PickedFileMeta

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.example.model.PendingUploadItem
import com.example.ui.icons.PhoneAndroid
import com.example.ui.icons.Security
import com.example.ui.icons.Verified
import com.example.viewmodel.AdminPhoneOtpUiState
import kotlinx.coroutines.launch

private enum class AdminAuthMode { SIGN_IN, SETUP, RECOVER }

private fun defaultFallbackAdminSummaries(): List<AdminAuthSummary> = listOf(
    AdminAuthSummary(
        adminId = AdminAuthManager.ADMIN_AMIRUL_ID,
        fullName = "Md. Amirul Islam",
        designation = "Founder of ISCEB",
        additionalRole = "Lead Trainer of ISCEB",
        organization = "Head of Supply Chain Management at BRB Group",
        email = "amirul.islam@isceb.org",
        mobileNumber = AdminAuthManager.officialPhoneDisplay(AdminAuthManager.ADMIN_AMIRUL_ID),
        status = AdminAccountStatus.PENDING_SETUP,
        hasPendingSetupInvite = false,
        failedAttempts = 0,
        lockoutRemainingSeconds = 0L,
        officialPhoneE164 = AdminAuthManager.officialPhoneE164(AdminAuthManager.ADMIN_AMIRUL_ID)
    ),
    AdminAuthSummary(
        adminId = AdminAuthManager.ADMIN_NAFIUL_ID,
        fullName = "Md. Nafiul Islam Nahin",
        designation = "Developer of ISCEB App",
        additionalRole = "",
        organization = "ISCEB App Engineering",
        email = "www.mdnafiulislam@gmail.com",
        mobileNumber = AdminAuthManager.officialPhoneDisplay(AdminAuthManager.ADMIN_NAFIUL_ID),
        status = AdminAccountStatus.PENDING_SETUP,
        hasPendingSetupInvite = false,
        failedAttempts = 0,
        lockoutRemainingSeconds = 0L,
        officialPhoneE164 = AdminAuthManager.officialPhoneE164(AdminAuthManager.ADMIN_NAFIUL_ID)
    )
)

// ======================= ADMIN LOGIN & ONBOARDING DIALOG =======================
@Composable
fun AdminLoginDialog(
    adminSummaries: List<AdminAuthSummary> = defaultFallbackAdminSummaries(),
    isAnyAdminConfigured: Boolean = false,
    cloudAuthEmail: String? = null,
    recoveryKeyNotice: String? = null,
    otpState: AdminPhoneOtpUiState = AdminPhoneOtpUiState(),
    onDismiss: () -> Unit,
    onSignIn: (adminId: String, password: String) -> AdminAuthResult = { _, _ -> AdminAuthResult.Failure("Not configured") },
    onSetupPassword: (adminId: String, newPassword: String, confirmPassword: String, inviteToken: String) -> AdminAuthResult = { _, _, _, _ -> AdminAuthResult.Failure("Not configured") },
    onResetPassword: (adminId: String, recoveryCode: String, newPassword: String, confirmPassword: String) -> AdminAuthResult = { _, _, _, _ -> AdminAuthResult.Failure("Not configured") },
    onTriggerGoogleSignIn: () -> Unit = {},
    onDismissRecoveryNotice: () -> Unit = {},
    onSendPhoneOtp: (adminId: String, enteredPhone: String) -> Unit = { _, _ -> },
    onVerifyPhoneOtp: (adminId: String, smsCode: String) -> Unit = { _, _ -> },
    onResetPhoneOtp: (adminId: String) -> Unit = {}
) {
    val orderedAdmins = remember(adminSummaries) {
        val base = if (adminSummaries.isNotEmpty()) adminSummaries else defaultFallbackAdminSummaries()
        listOfNotNull(
            base.find { it.adminId == AdminAuthManager.ADMIN_AMIRUL_ID },
            base.find { it.adminId == AdminAuthManager.ADMIN_NAFIUL_ID }
        ).ifEmpty { base }
    }

    var selectedAdminId by remember { mutableStateOf(AdminAuthManager.ADMIN_AMIRUL_ID) }
    val selectedSummary = orderedAdmins.find { it.adminId == selectedAdminId } ?: orderedAdmins.first()

    // Always default to single-field Password Sign In on every device (never auto-open New Password setup).
    var mode by remember(selectedAdminId) {
        mutableStateOf(AdminAuthMode.SIGN_IN)
    }

    // Security guarantee: never prefill passwords or autofill upon selecting an admin card.
    var password by remember { mutableStateOf("") }
    var newPassword by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    var inviteToken by remember { mutableStateOf("") }
    var recoveryCode by remember { mutableStateOf("") }
    var phoneInput by remember(selectedAdminId) { mutableStateOf("") }
    var otpCode by remember(selectedAdminId) { mutableStateOf("") }
    var authError by remember(selectedAdminId, mode) { mutableStateOf<String?>(null) }

    val officialDisplay = remember(selectedSummary) {
        selectedSummary.mobileNumber.ifBlank { AdminAuthManager.officialPhoneDisplay(selectedAdminId) }
    }
    val officialMasked = remember(selectedAdminId, officialDisplay) {
        AdminAuthManager.officialPhoneMaskedHint(selectedAdminId).ifBlank { officialDisplay }
    }
    val officialE164 = remember(selectedSummary) {
        selectedSummary.officialPhoneE164.ifBlank { AdminAuthManager.officialPhoneE164(selectedAdminId) }
    }
    val isPhoneVerifiedForSelected = otpState.targetAdminId == selectedAdminId && otpState.isVerifiedForTarget
    val isGoogleMatch = !cloudAuthEmail.isNullOrBlank() &&
        cloudAuthEmail.equals(selectedSummary.email, ignoreCase = true)

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = Icons.Default.AdminPanelSettings,
                    contentDescription = null,
                    tint = GoldMetallic,
                    modifier = Modifier.size(26.dp)
                )
                Spacer(modifier = Modifier.width(10.dp))
                Text(
                    text = "Admin Authentication",
                    style = MaterialTheme.typography.titleMedium.copy(
                        fontWeight = FontWeight.Bold,
                        color = NavyPrimary
                    )
                )
            }
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(Color.White)
                        .border(1.dp, Color(0xFFE2E8F0), RoundedCornerShape(10.dp))
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Image(
                        painter = painterResource(id = R.drawable.img_isceb_logo),
                        contentDescription = "ISCEB - Connect. learn. Achieve.",
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(64.dp)
                            .testTag("img_admin_dialog_logo"),
                        contentScale = ContentScale.Fit
                    )
                }

                Spacer(modifier = Modifier.height(10.dp))

                Text(
                    text = "Select Administrator Account",
                    style = MaterialTheme.typography.labelMedium.copy(
                        fontWeight = FontWeight.Bold,
                        color = NavyPrimary
                    )
                )
                Spacer(modifier = Modifier.height(6.dp))

                orderedAdmins.forEach { admin ->
                    val isSelected = selectedAdminId == admin.adminId
                    val isFounder = admin.adminId == AdminAuthManager.ADMIN_AMIRUL_ID
                    val drawableRes = if (isFounder) R.drawable.img_admin_amirul else R.drawable.img_admin_nafiul
                    val testTagName = if (isFounder) "card_select_admin_2" else "card_select_admin_1"
                    val isConfigured = admin.hasLocalPassword || admin.isCloudClaimed == true

                    val accentColor = if (isFounder) GoldMetallic else DevRoyalTeal
                    val cardTint = if (isFounder) Color(0xFFFFFDF7) else DevRoyalTealBg

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(bottom = 8.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(if (isSelected) Color(0xFFEFF6FF) else cardTint)
                            .border(
                                width = if (isSelected) 2.dp else 1.5.dp,
                                color = accentColor,
                                shape = RoundedCornerShape(8.dp)
                            )
                            .clickable {
                                selectedAdminId = admin.adminId
                                password = ""
                                newPassword = ""
                                confirmPassword = ""
                                inviteToken = ""
                                recoveryCode = ""
                                phoneInput = ""
                                otpCode = ""
                                authError = null
                                onResetPhoneOtp(admin.adminId)
                            }
                            .padding(8.dp)
                            .testTag(testTagName),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(
                            modifier = Modifier
                                .size(40.dp)
                                .clip(CircleShape)
                                .background(Color.White)
                                .border(2.dp, accentColor, CircleShape),
                            contentAlignment = Alignment.Center
                        ) {
                            Image(
                                painter = painterResource(id = drawableRes),
                                contentDescription = "${admin.fullName} - ${admin.designation}",
                                modifier = Modifier.fillMaxSize(),
                                contentScale = ContentScale.Crop,
                                alignment = BiasAlignment(0f, -0.35f)
                            )
                        }
                        Spacer(modifier = Modifier.width(10.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = admin.fullName,
                                    fontWeight = FontWeight.Bold,
                                    color = NavyPrimary,
                                    fontSize = 12.5.sp
                                )
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(6.dp))
                                        .background(if (isConfigured) Color(0xFFDCFCE7) else Color(0xFFEFF6FF))
                                        .padding(horizontal = 6.dp, vertical = 2.dp)
                                ) {
                                    Text(
                                        text = if (isConfigured) "ACTIVE" else "LOCKED",
                                        fontWeight = FontWeight.Bold,
                                        color = if (isConfigured) SuccessGreen else NavyPrimary,
                                        fontSize = 8.5.sp
                                    )
                                }
                            }
                            Text(
                                text = buildString {
                                    append(admin.designation)
                                    if (admin.additionalRole.isNotBlank()) append(" • ${admin.additionalRole}")
                                },
                                fontWeight = FontWeight.SemiBold,
                                color = if (isFounder) GoldDark else DevRoyalTealText,
                                fontSize = 10.sp
                            )
                            Text(
                                text = admin.organization,
                                color = Color(0xFF475569),
                                fontSize = 9.5.sp
                            )
                        }
                    }
                }

                if (!recoveryKeyNotice.isNullOrBlank()) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(Color(0xFFFEF9C3))
                            .border(1.dp, GoldMetallic, RoundedCornerShape(8.dp))
                            .padding(8.dp)
                    ) {
                        Column {
                            Text(
                                text = recoveryKeyNotice,
                                color = NavyDark,
                                fontWeight = FontWeight.Bold,
                                fontSize = 10.5.sp
                            )
                            TextButton(onClick = onDismissRecoveryNotice) {
                                Text("Dismiss", fontSize = 10.sp)
                            }
                        }
                    }
                    Spacer(modifier = Modifier.height(8.dp))
                }

                when (mode) {
                    AdminAuthMode.SIGN_IN -> {
                        OutlinedTextField(
                            value = password,
                            onValueChange = {
                                password = it
                                authError = null
                            },
                            label = { Text("Administrator Password") },
                            singleLine = true,
                            visualTransformation = PasswordVisualTransformation(),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                            leadingIcon = {
                                Icon(imageVector = Icons.Default.Lock, contentDescription = null, tint = GoldDark)
                            },
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("input_admin_passcode"),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = GoldMetallic,
                                unfocusedBorderColor = Color(0xFFCFD9E5)
                            )
                        )
                        if (!selectedSummary.hasLocalPassword) {
                            Spacer(modifier = Modifier.height(8.dp))
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(if (isGoogleMatch) Color(0xFFECFDF5) else Color(0xFFF8FAFC))
                                    .border(
                                        width = 1.dp,
                                        color = if (isGoogleMatch) SuccessGreen.copy(alpha = 0.45f) else Color(0xFFCBD5E1),
                                        shape = RoundedCornerShape(8.dp)
                                    )
                                    .padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Text(
                                    text = when {
                                        selectedSummary.isCloudClaimed == true && isGoogleMatch ->
                                            "Cloud account verified. Enter your existing single password above."
                                        selectedSummary.isCloudClaimed == true ->
                                            "This account is already locked with a password. Verify with Google (${selectedSummary.email}) once on this device to sync your existing password."
                                        selectedSummary.isCloudClaimed == false ->
                                            "No cloud password found yet for ${selectedSummary.fullName}."
                                        else ->
                                            "New device detected. Verify with Google (${selectedSummary.email}) once to sync your existing password."
                                    },
                                    color = if (isGoogleMatch) Color(0xFF166534) else Color(0xFF334155),
                                    fontSize = 10.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    lineHeight = 14.sp
                                )
                                if (!isGoogleMatch) {
                                    OutlinedButton(
                                        onClick = onTriggerGoogleSignIn,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .heightIn(min = 48.dp)
                                            .testTag("btn_admin_verify_google")
                                    ) {
                                        Icon(
                                            imageVector = Icons.Default.Verified,
                                            contentDescription = null,
                                            tint = GoldDark,
                                            modifier = Modifier.size(16.dp)
                                        )
                                        Spacer(modifier = Modifier.width(6.dp))
                                        Text(
                                            text = "Verify Google to Sync Existing Password",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = NavyPrimary
                                        )
                                    }
                                }
                                if (selectedSummary.isCloudClaimed == false) {
                                    TextButton(
                                        onClick = {
                                            mode = AdminAuthMode.SETUP
                                            authError = null
                                        },
                                        modifier = Modifier
                                            .heightIn(min = 48.dp)
                                            .testTag("btn_admin_open_setup")
                                    ) {
                                        Text(
                                            text = "First-Time Password Setup (Verified Identity Required)",
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = NavyPrimary
                                        )
                                    }
                                }
                            }
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.End
                        ) {
                            TextButton(
                                onClick = {
                                    mode = AdminAuthMode.RECOVER
                                    phoneInput = ""
                                    otpCode = ""
                                    authError = null
                                    onResetPhoneOtp(selectedAdminId)
                                },
                                modifier = Modifier
                                    .heightIn(min = 48.dp)
                                    .testTag("btn_admin_forgot_password")
                            ) {
                                Text(
                                    text = "Reset / Format Password (Google / SMS OTP)",
                                    fontSize = 11.sp,
                                    color = GoldDark,
                                    fontWeight = FontWeight.SemiBold
                                )
                            }
                        }
                    }

                    AdminAuthMode.SETUP -> {
                        val needsInvite = isAnyAdminConfigured
                        val isSetupUnlocked = isGoogleMatch ||
                            isPhoneVerifiedForSelected ||
                            (needsInvite && inviteToken.isNotBlank())

                        AdminGoogleVerificationCard(
                            officialEmail = selectedSummary.email,
                            cloudAuthEmail = cloudAuthEmail,
                            isGoogleMatch = isGoogleMatch,
                            onVerifyWithGoogle = onTriggerGoogleSignIn
                        )

                        if (needsInvite && !isGoogleMatch && !isPhoneVerifiedForSelected) {
                            Spacer(modifier = Modifier.height(8.dp))
                            OutlinedTextField(
                                value = inviteToken,
                                onValueChange = {
                                    inviteToken = it
                                    authError = null
                                },
                                label = { Text("Or Single-Use Co-Admin Invite Code") },
                                singleLine = true,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("input_admin_invite_token"),
                                colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = GoldMetallic)
                            )
                        }

                        if (!isGoogleMatch) {
                            Spacer(modifier = Modifier.height(8.dp))
                            var showSmsOtp by remember(selectedAdminId, mode) { mutableStateOf(false) }
                            TextButton(
                                onClick = { showSmsOtp = !showSmsOtp },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(min = 48.dp)
                                    .testTag("btn_toggle_sms_otp")
                            ) {
                                Text(
                                    text = if (showSmsOtp) "Hide Optional SMS OTP (Blaze Plan)" else "Optional: Official Mobile SMS OTP (Requires Blaze Plan)",
                                    fontSize = 10.5.sp,
                                    color = Color(0xFF475569)
                                )
                            }
                            if (showSmsOtp) {
                                AdminPhoneOtpVerificationCard(
                                    selectedAdminId = selectedAdminId,
                                    officialDisplay = officialDisplay,
                                    officialMasked = officialMasked,
                                    phoneInput = phoneInput,
                                    onPhoneInputChange = {
                                        phoneInput = it
                                        authError = null
                                    },
                                    otpState = otpState,
                                    otpCode = otpCode,
                                    onOtpCodeChange = {
                                        otpCode = it.filter { ch -> ch.isDigit() }.take(6)
                                        authError = null
                                    },
                                    onSendOtp = { onSendPhoneOtp(selectedAdminId, phoneInput) },
                                    onVerifyOtp = { onVerifyPhoneOtp(selectedAdminId, otpCode) }
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(8.dp))
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (isSetupUnlocked) Color(0xFFECFDF5) else Color(0xFFF8FAFC))
                                .border(
                                    width = 1.dp,
                                    color = if (isSetupUnlocked) SuccessGreen.copy(alpha = 0.45f) else Color(0xFFE2E8F0),
                                    shape = RoundedCornerShape(8.dp)
                                )
                                .padding(horizontal = 10.dp, vertical = 6.dp)
                        ) {
                            Text(
                                text = if (isSetupUnlocked) {
                                    "Step 2 Unlocked: Create your strong private password (min 8 chars with A-Z, a-z, 0-9 & symbol)."
                                } else {
                                    "Step 2 Locked: Verify via your official Google account (Free • No Card)${if (needsInvite) ", Co-Admin Invite Code," else ""} or SMS OTP above to unlock New Password setup."
                                },
                                color = if (isSetupUnlocked) Color(0xFF166534) else Color(0xFF475569),
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                lineHeight = 14.sp
                            )
                        }

                        Spacer(modifier = Modifier.height(8.dp))
                        OutlinedTextField(
                            value = newPassword,
                            onValueChange = {
                                newPassword = it
                                authError = null
                            },
                            enabled = isSetupUnlocked,
                            label = {
                                Text(
                                    if (isSetupUnlocked) "New Strong Password" else "Verify SMS OTP Above First"
                                )
                            },
                            singleLine = true,
                            visualTransformation = PasswordVisualTransformation(),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                            leadingIcon = {
                                Icon(imageVector = Icons.Default.Key, contentDescription = null, tint = GoldDark)
                            },
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("input_admin_new_password"),
                            colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = GoldMetallic)
                        )
                        Spacer(modifier = Modifier.height(8.dp))
                        OutlinedTextField(
                            value = confirmPassword,
                            onValueChange = {
                                confirmPassword = it
                                authError = null
                            },
                            enabled = isSetupUnlocked,
                            label = { Text("Confirm Password") },
                            singleLine = true,
                            visualTransformation = PasswordVisualTransformation(),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("input_admin_confirm_password"),
                            colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = GoldMetallic)
                        )
                        TextButton(
                            onClick = { mode = AdminAuthMode.SIGN_IN; authError = null },
                            modifier = Modifier.heightIn(min = 48.dp)
                        ) {
                            Text("Back to Password Sign In", fontSize = 11.sp, color = NavyPrimary)
                        }
                    }

                    AdminAuthMode.RECOVER -> {
                        val isRecoverUnlocked = isGoogleMatch || isPhoneVerifiedForSelected || recoveryCode.isNotBlank()

                        AdminGoogleVerificationCard(
                            officialEmail = selectedSummary.email,
                            cloudAuthEmail = cloudAuthEmail,
                            isGoogleMatch = isGoogleMatch,
                            onVerifyWithGoogle = onTriggerGoogleSignIn
                        )

                        if (!isGoogleMatch) {
                            Spacer(modifier = Modifier.height(8.dp))
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(Color(0xFFF0F7FF))
                                    .border(1.2.dp, Color(0xFF93C5FD), RoundedCornerShape(10.dp))
                                    .padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = "Option 2: Developer One-Time Code (OTP)",
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = NavyPrimary
                                    )
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(6.dp))
                                            .background(GoldLight)
                                            .padding(horizontal = 6.dp, vertical = 2.dp)
                                    ) {
                                        Text(
                                            text = "FREE • NO CARD",
                                            fontSize = 8.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = GoldDark
                                        )
                                    }
                                }
                                Text(
                                    text = "Ask Developer (Md. Nafiul Islam Nahin) to generate a free single-use code from the Developer Admin Panel and share it with you. Enter it below to set your new private password.",
                                    fontSize = 10.sp,
                                    color = Color(0xFF334155),
                                    lineHeight = 14.sp
                                )
                                OutlinedTextField(
                                    value = recoveryCode,
                                    onValueChange = {
                                        recoveryCode = it.uppercase()
                                        authError = null
                                    },
                                    label = { Text("Enter One-Time Code from Developer") },
                                    placeholder = { Text("e.g. ABCD-EFGH-JKLM") },
                                    singleLine = true,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("input_admin_recovery_code"),
                                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = GoldMetallic)
                                )
                            }

                            Spacer(modifier = Modifier.height(6.dp))
                            var showRecoverSmsOtp by remember(selectedAdminId, mode) { mutableStateOf(false) }
                            TextButton(
                                onClick = { showRecoverSmsOtp = !showRecoverSmsOtp },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(min = 48.dp)
                                    .testTag("btn_toggle_sms_otp")
                            ) {
                                Text(
                                    text = if (showRecoverSmsOtp) "Hide Optional SMS OTP (Blaze Plan)" else "Optional: Official Mobile SMS OTP (Requires Blaze Plan)",
                                    fontSize = 10.5.sp,
                                    color = Color(0xFF475569)
                                )
                            }
                            if (showRecoverSmsOtp) {
                                AdminPhoneOtpVerificationCard(
                                    selectedAdminId = selectedAdminId,
                                    officialDisplay = officialDisplay,
                                    officialMasked = officialMasked,
                                    phoneInput = phoneInput,
                                    onPhoneInputChange = {
                                        phoneInput = it
                                        authError = null
                                    },
                                    otpState = otpState,
                                    otpCode = otpCode,
                                    onOtpCodeChange = {
                                        otpCode = it.filter { ch -> ch.isDigit() }.take(6)
                                        authError = null
                                    },
                                    onSendOtp = { onSendPhoneOtp(selectedAdminId, phoneInput) },
                                    onVerifyOtp = { onVerifyPhoneOtp(selectedAdminId, otpCode) }
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(8.dp))
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (isRecoverUnlocked) Color(0xFFECFDF5) else Color(0xFFF8FAFC))
                                .border(
                                    width = 1.dp,
                                    color = if (isRecoverUnlocked) SuccessGreen.copy(alpha = 0.45f) else Color(0xFFE2E8F0),
                                    shape = RoundedCornerShape(8.dp)
                                )
                                .padding(horizontal = 10.dp, vertical = 6.dp)
                        ) {
                            Text(
                                text = if (isRecoverUnlocked) {
                                    "Step 2 Unlocked: Create your new private strong password below. From now on, sign in with only this password."
                                } else {
                                    "Step 2 Locked: Verify via Google (${selectedSummary.email}) or enter the free One-Time Code from Developer above."
                                },
                                color = if (isRecoverUnlocked) Color(0xFF166534) else Color(0xFF475569),
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                lineHeight = 14.sp
                            )
                        }

                        Spacer(modifier = Modifier.height(8.dp))
                        OutlinedTextField(
                            value = newPassword,
                            onValueChange = {
                                newPassword = it
                                authError = null
                            },
                            enabled = isRecoverUnlocked,
                            label = {
                                Text(
                                    if (isRecoverUnlocked) "New Strong Password" else "Verify Identity Above First"
                                )
                            },
                            singleLine = true,
                            visualTransformation = PasswordVisualTransformation(),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("input_admin_reset_new_password"),
                            colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = GoldMetallic)
                        )
                        Spacer(modifier = Modifier.height(8.dp))
                        OutlinedTextField(
                            value = confirmPassword,
                            onValueChange = {
                                confirmPassword = it
                                authError = null
                            },
                            enabled = isRecoverUnlocked,
                            label = { Text("Confirm New Password") },
                            singleLine = true,
                            visualTransformation = PasswordVisualTransformation(),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("input_admin_reset_confirm_password"),
                            colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = GoldMetallic)
                        )

                        Spacer(modifier = Modifier.height(6.dp))

                        TextButton(
                            onClick = { mode = AdminAuthMode.SIGN_IN; authError = null },
                            modifier = Modifier.heightIn(min = 48.dp)
                        ) {
                            Text("Back to Password Sign In", fontSize = 11.sp, color = NavyPrimary)
                        }
                    }
                }

                if (!authError.isNullOrBlank()) {
                    Spacer(modifier = Modifier.height(8.dp))
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(Color(0xFFFEF2F2))
                            .border(1.dp, DangerRed.copy(alpha = 0.4f), RoundedCornerShape(8.dp))
                            .padding(8.dp)
                            .testTag("text_admin_auth_error")
                    ) {
                        Text(
                            text = authError.orEmpty(),
                            color = DangerRed,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val result = when (mode) {
                        AdminAuthMode.SIGN_IN -> onSignIn(selectedAdminId, password)
                        AdminAuthMode.SETUP -> onSetupPassword(selectedAdminId, newPassword, confirmPassword, inviteToken)
                        AdminAuthMode.RECOVER -> onResetPassword(selectedAdminId, recoveryCode, newPassword, confirmPassword)
                    }
                    if (result is AdminAuthResult.Failure) {
                        authError = result.errorMessage
                    }
                },
                colors = ButtonDefaults.buttonColors(
                    containerColor = NavyPrimary,
                    contentColor = GoldMetallic
                ),
                modifier = Modifier
                    .heightIn(min = 48.dp)
                    .testTag("btn_confirm_admin_login")
            ) {
                Text(
                    text = when (mode) {
                        AdminAuthMode.SIGN_IN -> "Login as Admin"
                        AdminAuthMode.SETUP -> "Create Admin Password"
                        AdminAuthMode.RECOVER -> "Reset & Format Password"
                    },
                    fontWeight = FontWeight.Bold
                )
            }
        },
        dismissButton = {
            TextButton(
                onClick = onDismiss,
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                Text("Cancel", color = Color(0xFF6B7F96))
            }
        }
    )
}

@Composable
private fun AdminGoogleVerificationCard(
    officialEmail: String,
    cloudAuthEmail: String?,
    isGoogleMatch: Boolean,
    onVerifyWithGoogle: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(if (isGoogleMatch) Color(0xFFECFDF5) else Color(0xFFFFFBEB))
            .border(
                width = 1.dp,
                color = if (isGoogleMatch) SuccessGreen.copy(alpha = 0.55f) else GoldMetallic.copy(alpha = 0.65f),
                shape = RoundedCornerShape(10.dp)
            )
            .padding(10.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Icon(
                    imageVector = if (isGoogleMatch) Icons.Default.Verified else Icons.Default.Security,
                    contentDescription = null,
                    tint = if (isGoogleMatch) SuccessGreen else GoldDark,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = "Step 1: Free Google Verification",
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = NavyPrimary
                )
            }
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(if (isGoogleMatch) Color(0xFFDCFCE7) else Color(0xFFFEF3C7))
                    .padding(horizontal = 6.dp, vertical = 2.dp)
            ) {
                Text(
                    text = if (isGoogleMatch) "VERIFIED" else "FREE • NO CARD",
                    fontSize = 8.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (isGoogleMatch) Color(0xFF166534) else GoldDark
                )
            }
        }

        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = "Official account: $officialEmail",
            fontSize = 10.5.sp,
            fontWeight = FontWeight.SemiBold,
            color = Color(0xFF334155)
        )

        if (isGoogleMatch) {
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = "Verified via Google ($cloudAuthEmail). Set your new password below.",
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                color = Color(0xFF166534),
                modifier = Modifier.testTag("badge_admin_google_verified")
            )
        } else {
            if (!cloudAuthEmail.isNullOrBlank()) {
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = "Currently signed in as $cloudAuthEmail. Please switch to $officialEmail.",
                    fontSize = 10.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = Color(0xFFB45309)
                )
            }
            Spacer(modifier = Modifier.height(8.dp))
            Button(
                onClick = onVerifyWithGoogle,
                colors = ButtonDefaults.buttonColors(
                    containerColor = NavyPrimary,
                    contentColor = GoldMetallic
                ),
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .testTag("btn_admin_verify_google")
            ) {
                Text(
                    text = if (cloudAuthEmail.isNullOrBlank()) {
                        "Verify via Official Google Account (Free)"
                    } else {
                        "Switch Google Account to Verify"
                    },
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Bold
                )
            }
        }
    }
}

@Composable
private fun AdminPhoneOtpVerificationCard(
    selectedAdminId: String,
    officialDisplay: String,
    officialMasked: String,
    phoneInput: String,
    onPhoneInputChange: (String) -> Unit,
    otpState: AdminPhoneOtpUiState,
    otpCode: String,
    onOtpCodeChange: (String) -> Unit,
    onSendOtp: () -> Unit,
    onVerifyOtp: () -> Unit
) {
    val isSameTarget = otpState.targetAdminId == selectedAdminId
    val isVerified = isSameTarget && otpState.isVerifiedForTarget
    val hasCodeSent = isSameTarget && otpState.verificationId.isNotBlank()
    val cooldown = if (isSameTarget) otpState.cooldownSeconds else 0

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(if (isVerified) Color(0xFFECFDF5) else Color(0xFFF0F7FF))
            .border(
                width = 1.dp,
                color = if (isVerified) SuccessGreen.copy(alpha = 0.55f) else Color(0xFFBFDBFE),
                shape = RoundedCornerShape(10.dp)
            )
            .padding(10.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Icon(
                    imageVector = if (isVerified) Icons.Default.Verified else Icons.Default.PhoneAndroid,
                    contentDescription = null,
                    tint = if (isVerified) SuccessGreen else NavyPrimary,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = "Optional: Official Mobile SMS OTP",
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = NavyPrimary
                )
            }
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(if (isVerified) Color(0xFFDCFCE7) else Color(0xFFE0E7FF))
                    .padding(horizontal = 6.dp, vertical = 2.dp)
            ) {
                Text(
                    text = if (isVerified) "VERIFIED" else "BLAZE SMS",
                    fontSize = 8.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (isVerified) Color(0xFF166534) else NavyPrimary
                )
            }
        }

        Spacer(modifier = Modifier.height(6.dp))
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(8.dp))
                .background(Color.White)
                .border(1.dp, Color(0xFFCBD5E1), RoundedCornerShape(8.dp))
                .padding(horizontal = 10.dp, vertical = 8.dp)
        ) {
            Column {
                Text(
                    text = "Assigned Official Number: $officialMasked",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = NavyPrimary,
                    fontFamily = FontFamily.Monospace,
                    modifier = Modifier.testTag("text_admin_fixed_phone")
                )
                Text(
                    text = "Enter your exact registered number below — OTP can only be sent to this admin's official number.",
                    fontSize = 9.5.sp,
                    color = Color(0xFF64748B)
                )
            }
        }

        if (isVerified) {
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = "Verified $officialDisplay via Firebase SMS OTP.",
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                color = Color(0xFF166534),
                modifier = Modifier.testTag("badge_admin_otp_verified")
            )
        } else {
            Spacer(modifier = Modifier.height(8.dp))
            OutlinedTextField(
                value = phoneInput,
                onValueChange = onPhoneInputChange,
                label = { Text("Enter Official Mobile Number") },
                placeholder = { Text("017XX-XXXXXX") },
                singleLine = true,
                enabled = !otpState.isSending,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                leadingIcon = {
                    Icon(imageVector = Icons.Default.PhoneAndroid, contentDescription = null, tint = GoldDark)
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("input_admin_phone_number"),
                colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = GoldMetallic)
            )
            Spacer(modifier = Modifier.height(8.dp))
            Button(
                onClick = onSendOtp,
                enabled = !otpState.isSending && cooldown == 0,
                colors = ButtonDefaults.buttonColors(
                    containerColor = NavyPrimary,
                    contentColor = Color.White
                ),
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .testTag("btn_admin_send_otp")
            ) {
                Text(
                    text = when {
                        otpState.isSending -> "Sending Verification SMS..."
                        cooldown > 0 -> "Resend OTP ($officialMasked) (${cooldown}s)"
                        hasCodeSent -> "Resend SMS OTP ($officialMasked)"
                        else -> "Send Verification SMS (OTP)"
                    },
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Bold
                )
            }

            if (hasCodeSent) {
                Spacer(modifier = Modifier.height(8.dp))
                OutlinedTextField(
                    value = otpCode,
                    onValueChange = onOtpCodeChange,
                    label = { Text("Enter 6-Digit SMS OTP Code") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("input_admin_otp_code"),
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = GoldMetallic)
                )
                Spacer(modifier = Modifier.height(6.dp))
                Button(
                    onClick = onVerifyOtp,
                    enabled = !otpState.isVerifying && otpCode.length >= 6,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = GoldMetallic,
                        contentColor = NavyDark
                    ),
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .testTag("btn_admin_verify_otp")
                ) {
                    Text(
                        text = if (otpState.isVerifying) "Verifying OTP..." else "Verify OTP Code",
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }

        if (isSameTarget && !otpState.statusMessage.isNullOrBlank()) {
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = otpState.statusMessage.orEmpty(),
                fontSize = 10.5.sp,
                color = if (isVerified) Color(0xFF166534) else NavyPrimary,
                fontWeight = FontWeight.SemiBold
            )
        }
        if (isSameTarget && !otpState.errorMessage.isNullOrBlank()) {
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = otpState.errorMessage.orEmpty(),
                fontSize = 10.5.sp,
                color = DangerRed,
                fontWeight = FontWeight.SemiBold
            )
        }
    }
}

// ======================= CREATE / EDIT MODULE DIALOG =======================
@Composable
fun CreateEditModuleDialog(
    initialModule: CourseModule?,
    onDismiss: () -> Unit,
    onSave: (title: String, description: String, category: String, hours: Int) -> Unit
) {
    var title by remember { mutableStateOf(initialModule?.title ?: "") }
    var description by remember { mutableStateOf(initialModule?.description ?: "") }
    var category by remember { mutableStateOf(initialModule?.category ?: "Core Operations") }
    var hours by remember { mutableIntStateOf(initialModule?.estimatedHours ?: 4) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text(
                text = if (initialModule == null) "Create New Module" else "Edit Module #${initialModule.number}",
                style = MaterialTheme.typography.titleMedium.copy(
                    fontWeight = FontWeight.Bold,
                    color = NavyPrimary
                )
            )
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("Module Title") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("input_module_title"),
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = GoldMetallic)
                )

                OutlinedTextField(
                    value = description,
                    onValueChange = { description = it },
                    label = { Text("Executive Description") },
                    minLines = 3,
                    maxLines = 5,
                    modifier = Modifier.fillMaxWidth().testTag("input_module_description"),
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = GoldMetallic)
                )

                OutlinedTextField(
                    value = category,
                    onValueChange = { category = it },
                    label = { Text("Category (e.g. Strategic, Operations, Trade)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = GoldMetallic)
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "Estimated Study Hours: $hours h",
                        style = MaterialTheme.typography.bodySmall.copy(
                            color = NavyPrimary,
                            fontWeight = FontWeight.SemiBold
                        )
                    )

                    Row {
                        OutlinedButton(
                            onClick = { if (hours > 1) hours-- },
                            modifier = Modifier.size(36.dp)
                        ) {
                            Text("-")
                        }
                        Spacer(modifier = Modifier.width(6.dp))
                        OutlinedButton(
                            onClick = { if (hours < 20) hours++ },
                            modifier = Modifier.size(36.dp)
                        ) {
                            Text("+")
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { onSave(title, description, category, hours) },
                colors = ButtonDefaults.buttonColors(containerColor = NavyPrimary, contentColor = GoldMetallic),
                modifier = Modifier.testTag("btn_save_module")
            ) {
                Text(if (initialModule == null) "Create Module" else "Save Changes")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        }
    )
}

// ======================= CREATE / EDIT CLASS DIALOG =======================
@Composable
fun CreateEditClassDialog(
    initialClass: CourseClass?,
    moduleId: String,
    onDismiss: () -> Unit,
    onSave: (title: String, summary: String, duration: Int, objectives: List<String>) -> Unit
) {
    var title by remember { mutableStateOf(initialClass?.title ?: "") }
    var summary by remember { mutableStateOf(initialClass?.summary ?: "") }
    var duration by remember { mutableIntStateOf(initialClass?.durationMinutes ?: 25) }
    var objectivesText by remember {
        mutableStateOf(initialClass?.learningObjectives?.joinToString("\n") ?: "Understand key operational formulas\nExamine global logistics case studies\nApply best industry governance standards")
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text(
                text = if (initialClass == null) "Add Class to Module" else "Edit Class",
                style = MaterialTheme.typography.titleMedium.copy(
                    fontWeight = FontWeight.Bold,
                    color = NavyPrimary
                )
            )
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("Class Title") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("input_class_title"),
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = GoldMetallic)
                )

                OutlinedTextField(
                    value = summary,
                    onValueChange = { summary = it },
                    label = { Text("Class Summary") },
                    minLines = 3,
                    maxLines = 4,
                    modifier = Modifier.fillMaxWidth().testTag("input_class_summary"),
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = GoldMetallic)
                )

                OutlinedTextField(
                    value = objectivesText,
                    onValueChange = { objectivesText = it },
                    label = { Text("Learning Objectives (one per line)") },
                    minLines = 3,
                    maxLines = 5,
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = GoldMetallic)
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "Duration: $duration minutes",
                        style = MaterialTheme.typography.bodySmall.copy(
                            color = NavyPrimary,
                            fontWeight = FontWeight.SemiBold
                        )
                    )

                    Row {
                        OutlinedButton(
                            onClick = { if (duration > 5) duration -= 5 },
                            modifier = Modifier.size(36.dp)
                        ) {
                            Text("-")
                        }
                        Spacer(modifier = Modifier.width(6.dp))
                        OutlinedButton(
                            onClick = { if (duration < 120) duration += 5 },
                            modifier = Modifier.size(36.dp)
                        ) {
                            Text("+")
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val objectives = objectivesText.lines().map { it.trim() }.filter { it.isNotBlank() }
                    onSave(title, summary, duration, objectives)
                },
                colors = ButtonDefaults.buttonColors(containerColor = NavyPrimary, contentColor = GoldMetallic),
                modifier = Modifier.testTag("btn_save_class")
            ) {
                Text(if (initialClass == null) "Add Class" else "Save Changes")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        }
    )
}

// ======================= MULTI-FILE UPLOAD MEDIA DIALOG =======================
@OptIn(ExperimentalLayoutApi::class, ExperimentalFoundationApi::class)
@Composable
fun UploadMediaDialog(
    initialMediaType: MediaType,
    classTitle: String,
    uploadProgress: Float?,
    uploadByteStatus: String? = null,
    uploadError: String? = null,
    onDismiss: () -> Unit,
    onUploadMultipleFiles: (List<PendingUploadItem>) -> Unit,
    onAttachRemoteUrl: ((MediaType, url: String, title: String, description: String) -> Unit)? = null,
    onUploadPreset: (MediaType, fileName: String, fileSizeBytes: Long, title: String, description: String) -> Unit = { _, _, _, _, _ -> },
    onLoadDemoPreset: () -> Unit,
    onRetry: () -> Unit = {}
) {
    val context = LocalContext.current
    val coroutineScope = rememberCoroutineScope()
    var selectedCategory by remember { mutableStateOf(initialMediaType) }
    var useHttpsUrlMode by remember { mutableStateOf(false) }
    var pendingItems by remember { mutableStateOf<List<PendingUploadItem>>(emptyList()) }
    var localValidationError by remember { mutableStateOf<String?>(null) }

    var remoteUrlInput by remember { mutableStateOf("") }
    var presetTitle by remember { mutableStateOf("${classTitle.take(24)} Study Material") }
    var presetDescription by remember { mutableStateOf("") }

    // Explicit high-contrast colors immune to phone Dark Mode so typed text is always crisp black on white
    val dialogInputColors = OutlinedTextFieldDefaults.colors(
        focusedTextColor = Color(0xFF0F172A),
        unfocusedTextColor = Color(0xFF0F172A),
        disabledTextColor = Color(0xFF64748B),
        focusedContainerColor = Color.White,
        unfocusedContainerColor = Color.White,
        disabledContainerColor = Color(0xFFF8FAFC),
        cursorColor = NavyPrimary,
        focusedBorderColor = GoldMetallic,
        unfocusedBorderColor = Color(0xFFCBD5E1),
        focusedLabelColor = NavyPrimary,
        unfocusedLabelColor = Color(0xFF475569),
        focusedPlaceholderColor = Color(0xFF94A3B8),
        unfocusedPlaceholderColor = Color(0xFF94A3B8)
    )

    val chipColors = FilterChipDefaults.filterChipColors(
        containerColor = Color(0xFFF8FAFC),
        labelColor = NavyPrimary,
        selectedContainerColor = NavyPrimary,
        selectedLabelColor = GoldMetallic
    )

    val mimeFiltersForCategory: Array<String> = when (selectedCategory) {
        MediaType.PDF -> arrayOf("application/pdf")
        MediaType.IMAGE -> arrayOf("image/*")
        MediaType.DOCUMENT -> arrayOf(
            "application/msword",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "application/vnd.ms-excel",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "application/vnd.ms-powerpoint",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "text/plain",
            "text/csv",
            "application/pdf"
        )
        MediaType.AUDIO -> arrayOf("audio/*")
        MediaType.VIDEO -> arrayOf("video/*")
    }

    val multiFilePickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenMultipleDocuments()
    ) { uris: List<Uri> ->
        if (uris.isNotEmpty()) {
            localValidationError = null
            val oversizedNames = mutableListOf<String>()
            val newItems = uris.mapNotNull { uri ->
                val meta = MediaFileManager.getFileMetaFromUri(context, uri)
                if (meta.sizeBytes > MediaFileManager.MAX_UPLOAD_BYTES) {
                    oversizedNames.add("${meta.fileName} (${meta.sizeFormatted})")
                    null
                } else {
                    val detectedType = MediaFileManager.inferMediaType(meta.mimeType, meta.fileName)
                    val cleanTitle = meta.fileName.substringBeforeLast('.').replace('_', ' ').ifBlank { meta.fileName }
                    PendingUploadItem(
                        uriString = uri.toString(),
                        fileName = meta.fileName,
                        sizeBytes = meta.sizeBytes,
                        sizeFormatted = meta.sizeFormatted,
                        mimeType = meta.mimeType ?: "",
                        mediaType = detectedType,
                        title = cleanTitle,
                        description = ""
                    )
                }
            }
            if (oversizedNames.isNotEmpty()) {
                localValidationError = "Skipped files exceeding 50 MB limit: ${oversizedNames.joinToString(", ")}"
            }
            if (newItems.isNotEmpty()) {
                pendingItems = pendingItems + newItems
            }
        }
    }

    val isUploading = uploadProgress != null
    val effectiveError = uploadError ?: localValidationError

    Dialog(
        onDismissRequest = { if (!isUploading) onDismiss() },
        properties = DialogProperties(
            usePlatformDefaultWidth = false,
            dismissOnBackPress = !isUploading,
            dismissOnClickOutside = !isUploading,
            decorFitsSystemWindows = false
        )
    ) {
        // Anchored to TopCenter with imePadding so opening keyboard shrinks smoothly upward without jumping or covering File Title
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = 0.55f))
                .clickable(enabled = !isUploading, onClick = onDismiss)
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding()
                .padding(horizontal = 14.dp, vertical = 12.dp),
            contentAlignment = Alignment.TopCenter
        ) {
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = 540.dp)
                    .clickable(enabled = false, onClick = {}),
                shape = RoundedCornerShape(20.dp),
                color = Color.White,
                contentColor = Color(0xFF0F172A),
                shadowElevation = 14.dp
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 18.dp, vertical = 16.dp)
                ) {
                    // Fixed crisp header
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .size(34.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(NavyPrimary),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = Icons.Default.CloudUpload,
                                contentDescription = null,
                                tint = GoldMetallic,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                        Spacer(modifier = Modifier.width(10.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Upload Class Files & Media",
                                style = MaterialTheme.typography.titleMedium.copy(
                                    fontWeight = FontWeight.Bold,
                                    color = NavyPrimary,
                                    fontSize = 16.sp
                                )
                            )
                            Text(
                                text = "Class: $classTitle",
                                style = MaterialTheme.typography.bodySmall.copy(
                                    color = Color(0xFF475569),
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 11.sp
                                ),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(10.dp))

                    // Steady scrollable body (stays comfortably above IME keyboard)
                    Column(
                        modifier = Modifier
                            .weight(1f, fill = false)
                            .verticalScroll(rememberScrollState())
                    ) {
                        Text(
                            text = "Files up to 18 MB auto-sync to every student phone via Firestore. For larger files (>18 MB), use HTTPS Link.",
                            style = MaterialTheme.typography.bodySmall.copy(
                                color = Color(0xFF475569),
                                fontSize = 11.sp,
                                lineHeight = 15.sp
                            )
                        )

                        Spacer(modifier = Modifier.height(10.dp))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            FilterChip(
                                selected = !useHttpsUrlMode,
                                onClick = { if (!isUploading) useHttpsUrlMode = false },
                                label = { Text("Device Files", fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold) },
                                colors = chipColors
                            )
                            if (onAttachRemoteUrl != null) {
                                FilterChip(
                                    selected = useHttpsUrlMode,
                                    onClick = { if (!isUploading) useHttpsUrlMode = true },
                                    label = { Text("HTTPS Link", fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold) },
                                    colors = chipColors,
                                    modifier = Modifier.testTag("chip_upload_https_mode")
                                )
                            }
                        }

                        // When files are picked in Device Files mode, put Title & Description RIGHT HERE at the top so typing never hides under keyboard
                        if (!useHttpsUrlMode && pendingItems.isNotEmpty()) {
                            Spacer(modifier = Modifier.height(10.dp))
                            Text(
                                text = "Selected Files (${pendingItems.size}) — Add Title & Description",
                                style = MaterialTheme.typography.labelMedium.copy(
                                    color = SuccessGreen,
                                    fontWeight = FontWeight.Bold
                                )
                            )
                            Spacer(modifier = Modifier.height(6.dp))

                            pendingItems.forEachIndexed { idx, item ->
                                val willCloudSync = item.sizeBytes <= CloudSyncRepository.MAX_CLOUD_FILE_BYTES
                                val titleBringIntoView = remember { BringIntoViewRequester() }
                                val descBringIntoView = remember { BringIntoViewRequester() }

                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(vertical = 4.dp)
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(Color(0xFFF8FAFC))
                                        .border(1.dp, Color(0xFFD6E2F0), RoundedCornerShape(12.dp))
                                        .padding(10.dp)
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = "${item.mediaType.displayLabel} • ${item.fileName}",
                                                fontWeight = FontWeight.Bold,
                                                color = NavyPrimary,
                                                fontSize = 12.sp
                                            )
                                            Text(
                                                text = if (willCloudSync) {
                                                    "Size: ${item.sizeFormatted} • Auto-syncs to students"
                                                } else {
                                                    "Size: ${item.sizeFormatted} (>18 MB) • Use HTTPS Link for cross-device access"
                                                },
                                                color = if (willCloudSync) Color(0xFF047857) else GoldDark,
                                                fontSize = 10.5.sp
                                            )
                                        }
                                        IconButton(
                                            onClick = {
                                                pendingItems = pendingItems.filterNot { it.id == item.id }
                                            },
                                            enabled = !isUploading,
                                            modifier = Modifier.size(32.dp)
                                        ) {
                                            Icon(
                                                imageVector = Icons.Default.Delete,
                                                contentDescription = "Remove file",
                                                tint = DangerRed,
                                                modifier = Modifier.size(18.dp)
                                            )
                                        }
                                    }

                                    Spacer(modifier = Modifier.height(8.dp))

                                    OutlinedTextField(
                                        value = item.title,
                                        onValueChange = { newTitle ->
                                            pendingItems = pendingItems.mapIndexed { i, existing ->
                                                if (i == idx) existing.copy(title = newTitle) else existing
                                            }
                                        },
                                        label = { Text("File Title", fontSize = 11.5.sp) },
                                        placeholder = { Text("Enter readable title for students", fontSize = 12.sp) },
                                        singleLine = true,
                                        enabled = !isUploading,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .bringIntoViewRequester(titleBringIntoView)
                                            .onFocusChanged { focusState ->
                                                if (focusState.isFocused) {
                                                    coroutineScope.launch { titleBringIntoView.bringIntoView() }
                                                }
                                            }
                                            .testTag("input_media_filename_$idx"),
                                        colors = dialogInputColors
                                    )

                                    Spacer(modifier = Modifier.height(6.dp))

                                    OutlinedTextField(
                                        value = item.description,
                                        onValueChange = { newDesc ->
                                            pendingItems = pendingItems.mapIndexed { i, existing ->
                                                if (i == idx) existing.copy(description = newDesc) else existing
                                            }
                                        },
                                        label = { Text("Short Description (optional)", fontSize = 11.5.sp) },
                                        singleLine = false,
                                        maxLines = 2,
                                        enabled = !isUploading,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .bringIntoViewRequester(descBringIntoView)
                                            .onFocusChanged { focusState ->
                                                if (focusState.isFocused) {
                                                    coroutineScope.launch { descBringIntoView.bringIntoView() }
                                                }
                                            },
                                        colors = dialogInputColors
                                    )
                                }
                            }
                        }

                        Spacer(modifier = Modifier.height(10.dp))

                        Text(
                            text = "File Category",
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontWeight = FontWeight.Bold,
                                color = NavyPrimary
                            )
                        )
                        Spacer(modifier = Modifier.height(4.dp))

                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            MediaType.entries.forEach { category ->
                                val selected = selectedCategory == category
                                FilterChip(
                                    selected = selected,
                                    onClick = { if (!isUploading) selectedCategory = category },
                                    label = { Text(category.displayLabel, fontSize = 11.sp, fontWeight = FontWeight.SemiBold) },
                                    colors = chipColors
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(10.dp))

                        if (useHttpsUrlMode) {
                            val urlBringIntoView = remember { BringIntoViewRequester() }
                            val titleBringIntoView = remember { BringIntoViewRequester() }
                            OutlinedTextField(
                                value = remoteUrlInput,
                                onValueChange = {
                                    remoteUrlInput = it
                                    localValidationError = null
                                },
                                label = { Text("Direct HTTPS File URL") },
                                placeholder = { Text("https://example.com/lecture-notes.pdf") },
                                singleLine = true,
                                enabled = !isUploading,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .bringIntoViewRequester(urlBringIntoView)
                                    .onFocusChanged {
                                        if (it.isFocused) coroutineScope.launch { urlBringIntoView.bringIntoView() }
                                    }
                                    .testTag("input_remote_media_url"),
                                colors = dialogInputColors
                            )
                            Spacer(modifier = Modifier.height(6.dp))
                            OutlinedTextField(
                                value = presetTitle,
                                onValueChange = { presetTitle = it },
                                label = { Text("Material Title") },
                                singleLine = true,
                                enabled = !isUploading,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .bringIntoViewRequester(titleBringIntoView)
                                    .onFocusChanged {
                                        if (it.isFocused) coroutineScope.launch { titleBringIntoView.bringIntoView() }
                                    }
                                    .testTag("input_media_filename"),
                                colors = dialogInputColors
                            )
                            Spacer(modifier = Modifier.height(6.dp))
                            OutlinedTextField(
                                value = presetDescription,
                                onValueChange = { presetDescription = it },
                                label = { Text("Short Description (optional)") },
                                maxLines = 2,
                                enabled = !isUploading,
                                modifier = Modifier.fillMaxWidth(),
                                colors = dialogInputColors
                            )
                        } else {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Button(
                                    onClick = { multiFilePickerLauncher.launch(mimeFiltersForCategory) },
                                    enabled = !isUploading,
                                    modifier = Modifier
                                        .weight(1f)
                                        .heightIn(min = 46.dp)
                                        .testTag("btn_select_phone_file"),
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 10.dp),
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = NavyPrimary,
                                        contentColor = GoldMetallic
                                    ),
                                    shape = RoundedCornerShape(10.dp)
                                ) {
                                    Icon(imageVector = Icons.Default.AttachFile, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text(
                                        text = if (pendingItems.isEmpty()) "Pick ${selectedCategory.displayLabel}" else "Add More (${selectedCategory.displayLabel})",
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 11.5.sp,
                                        maxLines = 1,
                                        softWrap = false,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }

                                OutlinedButton(
                                    onClick = { multiFilePickerLauncher.launch(arrayOf("*/*")) },
                                    enabled = !isUploading,
                                    modifier = Modifier
                                        .heightIn(min = 46.dp)
                                        .testTag("btn_pick_any_files"),
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                                    shape = RoundedCornerShape(10.dp),
                                    border = androidx.compose.foundation.BorderStroke(1.dp, NavyPrimary.copy(alpha = 0.45f))
                                ) {
                                    Text(
                                        text = "All Types",
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = NavyPrimary,
                                        maxLines = 1,
                                        softWrap = false
                                    )
                                }
                            }

                            if (pendingItems.isEmpty()) {
                                Spacer(modifier = Modifier.height(10.dp))
                                OutlinedTextField(
                                    value = presetTitle,
                                    onValueChange = { presetTitle = it },
                                    label = { Text("Title (optional quick preset title)") },
                                    singleLine = true,
                                    enabled = !isUploading,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("input_media_filename"),
                                    colors = dialogInputColors
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                OutlinedTextField(
                                    value = presetDescription,
                                    onValueChange = { presetDescription = it },
                                    label = { Text("Short Description (optional)") },
                                    maxLines = 2,
                                    enabled = !isUploading,
                                    modifier = Modifier.fillMaxWidth(),
                                    colors = dialogInputColors
                                )
                            }
                        }

                        if (effectiveError != null) {
                            Spacer(modifier = Modifier.height(10.dp))
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(Color(0xFFFEF2F2))
                                    .border(1.dp, DangerRed.copy(alpha = 0.4f), RoundedCornerShape(8.dp))
                                    .padding(10.dp)
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(
                                        imageVector = Icons.Default.Error,
                                        contentDescription = null,
                                        tint = DangerRed,
                                        modifier = Modifier.size(18.dp)
                                    )
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = effectiveError,
                                            color = DangerRed,
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.SemiBold
                                        )
                                    }
                                    Spacer(modifier = Modifier.width(4.dp))
                                    IconButton(
                                        onClick = {
                                            localValidationError = null
                                            onRetry()
                                        },
                                        modifier = Modifier.size(28.dp)
                                    ) {
                                        Icon(
                                            imageVector = Icons.Default.Refresh,
                                            contentDescription = "Clear Error",
                                            tint = DangerRed,
                                            modifier = Modifier.size(18.dp)
                                        )
                                    }
                                }
                            }
                        }

                        if (isUploading) {
                            Spacer(modifier = Modifier.height(14.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = "Uploading... ${((uploadProgress ?: 0f) * 100).toInt()}%",
                                    style = MaterialTheme.typography.labelSmall.copy(
                                        color = NavyPrimary,
                                        fontWeight = FontWeight.Bold
                                    )
                                )
                                if (!uploadByteStatus.isNullOrBlank()) {
                                    Text(
                                        text = uploadByteStatus,
                                        style = MaterialTheme.typography.labelSmall.copy(
                                            color = GoldDark,
                                            fontWeight = FontWeight.SemiBold,
                                            fontSize = 10.sp
                                        )
                                    )
                                }
                            }
                            Spacer(modifier = Modifier.height(6.dp))
                            LinearProgressIndicator(
                                progress = { uploadProgress ?: 0f },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(8.dp)
                                    .clip(RoundedCornerShape(4.dp)),
                                color = GoldMetallic,
                                trackColor = Color(0xFFD6E2F0)
                            )
                        }

                        Spacer(modifier = Modifier.height(12.dp))

                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(8.dp))
                                .background(Color(0xFFF1F5F9))
                                .clickable(enabled = !isUploading) { onLoadDemoPreset() }
                                .padding(10.dp)
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Icon(
                                    imageVector = Icons.Default.Info,
                                    contentDescription = null,
                                    tint = GoldDark,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = "Or tap here to attach sample lecture materials (PDF + Audio + Video).",
                                    style = MaterialTheme.typography.bodySmall.copy(
                                        color = NavyPrimary,
                                        fontSize = 10.5.sp
                                    )
                                )
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(12.dp))

                    // Fixed footer buttons so actions stay steady and never jump
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.End,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (!isUploading) {
                            TextButton(onClick = onDismiss) {
                                Text("Cancel", color = NavyPrimary, fontWeight = FontWeight.SemiBold)
                            }
                            Spacer(modifier = Modifier.width(8.dp))
                        }
                        Button(
                            onClick = {
                                if (useHttpsUrlMode && onAttachRemoteUrl != null) {
                                    val trimmed = remoteUrlInput.trim()
                                    if (!trimmed.startsWith("https://", ignoreCase = true) && !trimmed.startsWith("http://", ignoreCase = true)) {
                                        localValidationError = "Enter a valid HTTPS URL starting with https://"
                                    } else {
                                        onAttachRemoteUrl(selectedCategory, trimmed, presetTitle, presetDescription)
                                    }
                                } else if (pendingItems.isNotEmpty()) {
                                    onUploadMultipleFiles(pendingItems)
                                } else {
                                    localValidationError = "Select at least one file via 'Pick ${selectedCategory.displayLabel}' or 'All Types', or switch to 'HTTPS Link'."
                                }
                            },
                            enabled = !isUploading,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = NavyPrimary,
                                contentColor = GoldMetallic
                            ),
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.testTag("btn_confirm_upload")
                        ) {
                            Text(
                                text = when {
                                    useHttpsUrlMode -> "Attach HTTPS Link"
                                    pendingItems.isNotEmpty() -> "Upload ${pendingItems.size} File(s)"
                                    else -> "Select File(s) First"
                                },
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }
            }
        }
    }
}

// ======================= DELETE CONFIRMATION DIALOG =======================
@Composable
fun DeleteConfirmDialog(
    targetDescription: String,
    onDismiss: () -> Unit,
    onConfirm: () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = Icons.Default.Warning,
                    contentDescription = null,
                    tint = DangerRed,
                    modifier = Modifier.size(24.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "Confirm Deletion",
                    style = MaterialTheme.typography.titleMedium.copy(
                        fontWeight = FontWeight.Bold,
                        color = DangerRed
                    )
                )
            }
        },
        text = {
            Text(
                text = "Are you sure you want to permanently delete $targetDescription? This action cannot be undone.",
                style = MaterialTheme.typography.bodyMedium.copy(color = NavyPrimary)
            )
        },
        confirmButton = {
            Button(
                onClick = onConfirm,
                colors = ButtonDefaults.buttonColors(containerColor = DangerRed, contentColor = Color.White),
                modifier = Modifier.testTag("btn_confirm_delete")
            ) {
                Text("Delete Permanently")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        }
    )
}

// ======================= FIREBASE & PRODUCTION GUIDE DIALOG =======================
@Composable
fun FirebaseGuideDialog(onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = Icons.Default.Cloud,
                    contentDescription = null,
                    tint = GoldMetallic,
                    modifier = Modifier.size(26.dp)
                )
                Spacer(modifier = Modifier.width(10.dp))
                Text(
                    text = "Cloud Architecture & Setup Guide",
                    style = MaterialTheme.typography.titleMedium.copy(
                        fontWeight = FontWeight.Bold,
                        color = NavyPrimary
                    )
                )
            }
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Text(
                    text = "ISCEB runs offline-first with live Firebase Cloud Firestore synchronization and Credential Manager Google Sign-In.",
                    style = MaterialTheme.typography.bodySmall.copy(color = Color(0xFF334155))
                )

                SectionGuideCard(
                    title = "1. Live Zero-Trust Firestore Security Rules",
                    code = "• /curriculum_manifests/live: Signed-in read (`get`); Admin-only create/update (`www.mdnafiulislam@gmail.com`)\n• /curriculum_catalogs/live: Signed-in read (`get`); Admin-only create/update\n• /users/{userId}/progress/{classId}: Strict owner-only read/write (`request.auth.uid == userId`)"
                )

                SectionGuideCard(
                    title = "2. Live Sync & Cache-Busted Check Pipeline",
                    code = "• Real-time Firestore `snapshots()` listeners (strictly Auth-gated)\n• Cache-busted HTTPS manifest polling (`Cache-Control: no-cache`, `?t=timestamp`)\n• Non-destructive student progress & local media preservation"
                )

                SectionGuideCard(
                    title = "3. Native Android APK In-Place Update Delivery",
                    code = "• Framework: 100% Native Android Kotlin & Jetpack Compose\n• Package ID: com.aistudio.supplychain.scm (Fixed across releases)\n• OTA Dynamic Content: Curriculum, notices & schedules sync automatically\n• Native Binary Updates: Verified BuildConfig.VERSION_CODE comparison opens the official APK release link via Play-compliant Intent.ACTION_VIEW for in-place upgrade without uninstalling."
                )
            }
        },
        confirmButton = {
            Button(
                onClick = onDismiss,
                colors = ButtonDefaults.buttonColors(containerColor = NavyPrimary, contentColor = GoldMetallic)
            ) {
                Text("Close Guide")
            }
        }
    )
}

@Composable
private fun SectionGuideCard(title: String, code: String) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .background(Color(0xFFF1F5F9))
            .padding(10.dp)
    ) {
        Text(
            text = title,
            style = MaterialTheme.typography.labelSmall.copy(
                fontWeight = FontWeight.Bold,
                color = NavyPrimary,
                fontSize = 11.sp
            )
        )
        Spacer(modifier = Modifier.height(4.dp))
        Text(
            text = code,
            style = MaterialTheme.typography.bodySmall.copy(
                fontFamily = FontFamily.Monospace,
                fontSize = 10.sp,
                color = Color(0xFF1E293B),
                lineHeight = 14.sp
            )
        )
    }
}
