package com.example.ui.screens

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.example.model.LessonMedia
import com.example.model.MediaType
import com.example.model.NoticeCategory
import com.example.model.NoticeItem
import com.example.ui.components.IscebDateBadge
import com.example.ui.components.IscebPageHeroBanner
import com.example.ui.components.PageHeroIconType
import com.example.ui.components.ThinChevronRightCircle
import com.example.ui.icons.AttachFile
import com.example.ui.icons.Campaign
import com.example.ui.icons.CloudDone
import com.example.ui.icons.Description
import com.example.ui.icons.Download
import com.example.ui.icons.Image
import com.example.ui.icons.OpenInNew
import com.example.ui.theme.BgLight
import com.example.ui.theme.DangerRed
import com.example.ui.theme.GoldDark
import com.example.ui.theme.GoldLight
import com.example.ui.theme.GoldMetallic
import com.example.ui.theme.GoldSoft
import com.example.ui.theme.InfoBlue
import com.example.ui.theme.NavyDark
import com.example.ui.theme.NavyPrimary
import com.example.ui.theme.NavySecondary
import com.example.ui.theme.SuccessGreen
import com.example.ui.theme.TextPrimaryLight
import com.example.ui.theme.TextSecondaryLight
import com.example.ui.theme.WarningOrange
import com.example.util.MediaFileManager
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun NoticeBoardScreen(
    notices: List<NoticeItem>,
    canManageNotices: Boolean,
    isCloudSyncConnected: Boolean,
    uploadProgress: Float?,
    uploadByteStatus: String?,
    onBack: () -> Unit,
    onRequestAdminLogin: () -> Unit,
    onOpenCloudSync: () -> Unit,
    onSaveNotice: (
        existingId: String?,
        title: String,
        message: String,
        category: NoticeCategory,
        isPinned: Boolean,
        pickedAttachmentUri: Uri?,
        attachmentMediaType: MediaType?,
        remoteAttachmentUrl: String?,
        attachmentTitle: String?,
        removeExistingAttachment: Boolean,
        onComplete: (Boolean) -> Unit
    ) -> Unit,
    onDeleteNotice: (String) -> Unit,
    onTogglePinNotice: (String) -> Unit,
    onOpenAttachment: (LessonMedia) -> Unit,
    onDownloadAttachment: (LessonMedia) -> Unit,
    modifier: Modifier = Modifier
) {
    BackHandler { onBack() }

    var selectedCategoryFilter by remember { mutableStateOf<NoticeCategory?>(null) }
    var showComposerDialog by remember { mutableStateOf(false) }
    var editingNotice by remember { mutableStateOf<NoticeItem?>(null) }
    var showAdminAccessPrompt by remember { mutableStateOf(false) }
    var pendingDeleteNotice by remember { mutableStateOf<NoticeItem?>(null) }

    val filteredNotices = remember(notices, selectedCategoryFilter) {
        if (selectedCategoryFilter == null) {
            notices
        } else {
            notices.filter { it.category == selectedCategoryFilter }
        }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(BgLight)
    ) {
        // Compact Navy Back Bar + Hero Banner + Pill Category Filters
        Surface(
            modifier = Modifier.fillMaxWidth(),
            color = Color(0xFF061A36)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 8.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(
                        onClick = onBack,
                        modifier = Modifier
                            .size(48.dp)
                            .testTag("btn_notice_board_back")
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Back",
                            tint = Color.White
                        )
                    }
                    Text(
                        text = "ISCEB Official Notices",
                        color = Color(0xFFDCE8F8),
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 13.5.sp
                    )
                }
                Surface(
                    shape = RoundedCornerShape(999.dp),
                    color = Color.White.copy(alpha = 0.1f),
                    border = BorderStroke(1.dp, GoldMetallic.copy(alpha = 0.5f)),
                    modifier = Modifier.padding(end = 8.dp)
                ) {
                    Text(
                        text = "${notices.size} Notices",
                        color = Color(0xFFF3CF65),
                        fontWeight = FontWeight.Bold,
                        fontSize = 11.sp,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                    )
                }
            }
        }

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            IscebPageHeroBanner(
                title = "Notice Board",
                subtitle = "Latest Updates & Important Notices",
                iconType = PageHeroIconType.MEGAPHONE
            )

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Button(
                    onClick = {
                        if (canManageNotices) {
                            editingNotice = null
                            showComposerDialog = true
                        } else {
                            showAdminAccessPrompt = true
                        }
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = Color(0xFFF3CF65),
                        contentColor = Color(0xFF081E3B)
                    ),
                    shape = RoundedCornerShape(999.dp),
                    modifier = Modifier
                        .weight(1f)
                        .height(48.dp)
                        .testTag("btn_write_upload_notice")
                ) {
                    Icon(
                        imageVector = Icons.Filled.Add,
                        contentDescription = "Write or upload notice",
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "Write / Upload Notice",
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 13.sp
                    )
                }

                if (canManageNotices && !isCloudSyncConnected) {
                    OutlinedButton(
                        onClick = onOpenCloudSync,
                        shape = RoundedCornerShape(999.dp),
                        border = BorderStroke(1.dp, InfoBlue),
                        modifier = Modifier.height(48.dp)
                    ) {
                        Text(
                            text = "Cloud Sync",
                            color = InfoBlue,
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp
                        )
                    }
                }
            }

            // Gold-active / Ice-blue-inactive pill category filters
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                item {
                    val isSel = selectedCategoryFilter == null
                    FilterChip(
                        selected = isSel,
                        onClick = { selectedCategoryFilter = null },
                        shape = RoundedCornerShape(999.dp),
                        label = {
                            Text(
                                text = "All Notices (${notices.size})",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold
                            )
                        },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = Color(0xFFF3CF65),
                            selectedLabelColor = Color(0xFF081E3B),
                            containerColor = Color(0xFFF4F8FD),
                            labelColor = Color(0xFF0B2545)
                        ),
                        border = FilterChipDefaults.filterChipBorder(
                            enabled = true,
                            selected = isSel,
                            borderColor = Color(0xFFC9D8EC),
                            selectedBorderColor = Color(0xFFCFA226),
                            borderWidth = 1.dp,
                            selectedBorderWidth = 1.dp
                        )
                    )
                }
                items(NoticeCategory.entries) { category ->
                    val count = notices.count { it.category == category }
                    val isSel = selectedCategoryFilter == category
                    FilterChip(
                        selected = isSel,
                        onClick = {
                            selectedCategoryFilter = if (selectedCategoryFilter == category) null else category
                        },
                        shape = RoundedCornerShape(999.dp),
                        label = {
                            Text(
                                text = "${category.label} ($count)",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold
                            )
                        },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = Color(0xFFF3CF65),
                            selectedLabelColor = Color(0xFF081E3B),
                            containerColor = Color(0xFFF4F8FD),
                            labelColor = Color(0xFF0B2545)
                        ),
                        border = FilterChipDefaults.filterChipBorder(
                            enabled = true,
                            selected = isSel,
                            borderColor = Color(0xFFC9D8EC),
                            selectedBorderColor = Color(0xFFCFA226),
                            borderWidth = 1.dp,
                            selectedBorderWidth = 1.dp
                        )
                    )
                }
            }
        }

        // Notice list
        if (filteredNotices.isEmpty()) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(24.dp),
                contentAlignment = Alignment.Center
            ) {
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Campaign,
                            contentDescription = null,
                            tint = GoldDark,
                            modifier = Modifier.size(36.dp)
                        )
                        Text(
                            text = "No notices in this category",
                            fontWeight = FontWeight.Bold,
                            fontSize = 16.sp,
                            color = TextPrimaryLight
                        )
                        Text(
                            text = "Official announcements, schedules, and uploaded PDF/image notices will appear here automatically.",
                            color = TextSecondaryLight,
                            fontSize = 13.sp
                        )
                    }
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                items(filteredNotices, key = { it.id }) { notice ->
                    NoticeCard(
                        notice = notice,
                        canManage = canManageNotices,
                        onEdit = {
                            editingNotice = notice
                            showComposerDialog = true
                        },
                        onDelete = { pendingDeleteNotice = notice },
                        onTogglePin = { onTogglePinNotice(notice.id) },
                        onOpenAttachment = onOpenAttachment,
                        onDownloadAttachment = onDownloadAttachment
                    )
                }
            }
        }
    }

    if (showComposerDialog) {
        NoticeComposerDialog(
            existingNotice = editingNotice,
            uploadProgress = uploadProgress,
            uploadByteStatus = uploadByteStatus,
            onDismiss = {
                if (uploadProgress == null) {
                    showComposerDialog = false
                    editingNotice = null
                }
            },
            onSubmit = { title, msg, category, isPinned, pickedUri, mediaType, remoteUrl, attTitle, removeExisting ->
                onSaveNotice(
                    editingNotice?.id,
                    title,
                    msg,
                    category,
                    isPinned,
                    pickedUri,
                    mediaType,
                    remoteUrl,
                    attTitle,
                    removeExisting
                ) { success ->
                    if (success) {
                        showComposerDialog = false
                        editingNotice = null
                    }
                }
            }
        )
    }

    if (showAdminAccessPrompt) {
        AlertDialog(
            onDismissRequest = { showAdminAccessPrompt = false },
            containerColor = Color.White,
            icon = {
                Icon(
                    imageVector = Icons.Filled.Lock,
                    contentDescription = null,
                    tint = GoldDark
                )
            },
            title = {
                Text(
                    text = "Admin Access Required",
                    fontWeight = FontWeight.Bold,
                    color = NavyPrimary
                )
            },
            text = {
                Text(
                    text = "Only verified ISCEB Administrators or Instructors can write, upload, or remove institutional notices. Please sign in as Admin to publish a notice.",
                    color = TextSecondaryLight,
                    fontSize = 13.5.sp
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        showAdminAccessPrompt = false
                        onRequestAdminLogin()
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = NavyPrimary,
                        contentColor = GoldMetallic
                    )
                ) {
                    Text("Admin Login", fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showAdminAccessPrompt = false }) {
                    Text("Close")
                }
            }
        )
    }

    pendingDeleteNotice?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingDeleteNotice = null },
            containerColor = Color.White,
            title = {
                Text(
                    text = "Delete Notice?",
                    fontWeight = FontWeight.Bold,
                    color = DangerRed
                )
            },
            text = {
                Text(
                    text = "Are you sure you want to remove \"${target.title}\" from the Notice Board?",
                    color = TextSecondaryLight,
                    fontSize = 13.5.sp
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        onDeleteNotice(target.id)
                        pendingDeleteNotice = null
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = DangerRed,
                        contentColor = Color.White
                    )
                ) {
                    Text("Delete", fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteNotice = null }) {
                    Text("Cancel")
                }
            }
        )
    }
}

@Composable
private fun NoticeCard(
    notice: NoticeItem,
    canManage: Boolean,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
    onTogglePin: () -> Unit,
    onOpenAttachment: (LessonMedia) -> Unit,
    onDownloadAttachment: (LessonMedia) -> Unit
) {
    val categoryColor = when (notice.category) {
        NoticeCategory.URGENT -> DangerRed
        NoticeCategory.EXAM -> WarningOrange
        NoticeCategory.SCHEDULE -> InfoBlue
        NoticeCategory.GENERAL -> SuccessGreen
    }
    val monthShort = remember(notice.updatedAtMs) {
        SimpleDateFormat("MMM", Locale.US).format(Date(notice.updatedAtMs)).uppercase(Locale.US)
    }
    val dayNumber = remember(notice.updatedAtMs) {
        SimpleDateFormat("dd", Locale.US).format(Date(notice.updatedAtMs))
    }
    val dateLabel = remember(notice.updatedAtMs) {
        SimpleDateFormat("dd MMM yyyy • hh:mm a", Locale.getDefault()).format(Date(notice.updatedAtMs))
    }

    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(
            containerColor = if (notice.isPinned) Color(0xFFFFFDF5) else Color.White
        ),
        border = BorderStroke(
            width = if (notice.isPinned) 1.5.dp else 1.dp,
            color = if (notice.isPinned) Color(0xFFDFB846) else Color(0xFFD8E3F2)
        ),
        elevation = CardDefaults.cardElevation(defaultElevation = if (notice.isPinned) 3.dp else 1.5.dp),
        modifier = Modifier
            .fillMaxWidth()
            .testTag("notice_card_${notice.id}")
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.Top
            ) {
                IscebDateBadge(monthShort = monthShort, dayNumber = dayNumber)

                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.weight(1f)
                        ) {
                            Surface(
                                shape = RoundedCornerShape(999.dp),
                                color = categoryColor.copy(alpha = 0.12f),
                                border = BorderStroke(1.dp, categoryColor.copy(alpha = 0.38f))
                            ) {
                                Text(
                                    text = notice.category.label.uppercase(Locale.ROOT),
                                    color = categoryColor,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 9.5.sp,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                                )
                            }
                            if (notice.isPinned) {
                                Surface(
                                    shape = RoundedCornerShape(999.dp),
                                    color = NavyPrimary
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(3.dp)
                                    ) {
                                        Icon(
                                            imageVector = Icons.Filled.Star,
                                            contentDescription = "Pinned notice",
                                            tint = GoldMetallic,
                                            modifier = Modifier.size(10.dp)
                                        )
                                        Text(
                                            text = "PINNED",
                                            color = GoldMetallic,
                                            fontWeight = FontWeight.ExtraBold,
                                            fontSize = 9.sp
                                        )
                                    }
                                }
                            }
                        }
                        ThinChevronRightCircle(size = 28.dp)
                    }

                    Text(
                        text = notice.title,
                        color = Color(0xFF0B2545),
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 15.sp,
                        lineHeight = 20.sp
                    )

                    if (notice.message.isNotBlank()) {
                        Text(
                            text = notice.message,
                            color = Color(0xFF4A5F78),
                            fontSize = 13.sp,
                            lineHeight = 19.sp
                        )
                    }

                    Text(
                        text = dateLabel,
                        color = Color(0xFF64748B),
                        fontSize = 11.sp
                    )
                }
            }

            notice.attachment?.let { att ->
                val isCloudSynced = att.cloudFileId.isNotBlank() ||
                    att.url.startsWith("http://", ignoreCase = true) ||
                    att.url.startsWith("https://", ignoreCase = true)
                val attIcon = when (att.type) {
                    MediaType.IMAGE -> Icons.Filled.Image
                    MediaType.PDF -> Icons.Filled.Description
                    else -> Icons.Filled.AttachFile
                }

                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = Color.White,
                    border = BorderStroke(1.dp, NavyPrimary.copy(alpha = 0.2f)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onOpenAttachment(att) }
                        .testTag("btn_open_notice_attachment_${notice.id}")
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = NavyPrimary.copy(alpha = 0.08f)
                            ) {
                                Icon(
                                    imageVector = attIcon,
                                    contentDescription = att.type.displayLabel,
                                    tint = NavyPrimary,
                                    modifier = Modifier
                                        .padding(8.dp)
                                        .size(20.dp)
                                )
                            }
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = att.displayTitle,
                                    color = NavyPrimary,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = "${att.type.displayLabel} • ${att.fileSizeFormatted}",
                                        color = TextSecondaryLight,
                                        fontSize = 11.sp
                                    )
                                    if (isCloudSynced) {
                                        Icon(
                                            imageVector = Icons.Filled.CloudDone,
                                            contentDescription = "Cloud Synced",
                                            tint = SuccessGreen,
                                            modifier = Modifier.size(13.dp)
                                        )
                                    }
                                }
                            }
                        }

                        Row(verticalAlignment = Alignment.CenterVertically) {
                            IconButton(
                                onClick = { onDownloadAttachment(att) },
                                modifier = Modifier.size(40.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.Download,
                                    contentDescription = "Save Notice File",
                                    tint = NavySecondary,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                            IconButton(
                                onClick = { onOpenAttachment(att) },
                                modifier = Modifier.size(40.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.OpenInNew,
                                    contentDescription = "Open Notice File",
                                    tint = GoldDark,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                    }
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Posted by ${notice.createdByName}",
                    color = TextSecondaryLight,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Medium,
                    modifier = Modifier.weight(1f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                if (canManage) {
                    Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                        IconButton(onClick = onTogglePin) {
                            Icon(
                                imageVector = Icons.Filled.Star,
                                contentDescription = if (notice.isPinned) "Unpin notice" else "Pin notice",
                                tint = if (notice.isPinned) GoldDark else Color(0xFF94A3B8),
                                modifier = Modifier.size(18.dp)
                            )
                        }
                        IconButton(onClick = onEdit) {
                            Icon(
                                imageVector = Icons.Filled.Edit,
                                contentDescription = "Edit notice",
                                tint = NavyPrimary,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                        IconButton(onClick = onDelete) {
                            Icon(
                                imageVector = Icons.Filled.Delete,
                                contentDescription = "Delete notice",
                                tint = DangerRed,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun NoticeComposerDialog(
    existingNotice: NoticeItem?,
    uploadProgress: Float?,
    uploadByteStatus: String?,
    onDismiss: () -> Unit,
    onSubmit: (
        title: String,
        message: String,
        category: NoticeCategory,
        isPinned: Boolean,
        pickedUri: Uri?,
        mediaType: MediaType?,
        remoteUrl: String?,
        attachmentTitle: String?,
        removeExistingAttachment: Boolean
    ) -> Unit
) {
    val context = LocalContext.current
    var title by remember(existingNotice) { mutableStateOf(existingNotice?.title ?: "") }
    var message by remember(existingNotice) { mutableStateOf(existingNotice?.message ?: "") }
    var category by remember(existingNotice) { mutableStateOf(existingNotice?.category ?: NoticeCategory.GENERAL) }
    var isPinned by remember(existingNotice) { mutableStateOf(existingNotice?.isPinned ?: false) }
    var pickedUri by remember(existingNotice) { mutableStateOf<Uri?>(null) }
    var pickedType by remember(existingNotice) { mutableStateOf<MediaType?>(null) }
    var pickedLabel by remember(existingNotice) { mutableStateOf("") }
    var remoteUrl by remember(existingNotice) {
        mutableStateOf(
            existingNotice?.attachment?.url?.takeIf {
                it.startsWith("http://", ignoreCase = true) || it.startsWith("https://", ignoreCase = true)
            } ?: ""
        )
    }
    var attachmentTitle by remember(existingNotice) {
        mutableStateOf(existingNotice?.attachment?.title ?: "")
    }
    var removeExistingAttachment by remember(existingNotice) { mutableStateOf(false) }

    val docPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            val meta = MediaFileManager.getFileMetaFromUri(context, uri)
            pickedUri = uri
            pickedType = MediaFileManager.inferMediaType(meta.mimeType, meta.fileName)
            pickedLabel = "${meta.fileName} (${meta.sizeFormatted})"
            if (attachmentTitle.isBlank()) attachmentTitle = meta.fileName
            remoteUrl = ""
            removeExistingAttachment = false
        }
    }

    val imagePickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri != null) {
            val meta = MediaFileManager.getFileMetaFromUri(context, uri)
            pickedUri = uri
            pickedType = MediaType.IMAGE
            pickedLabel = "${meta.fileName} (${meta.sizeFormatted})"
            if (attachmentTitle.isBlank()) attachmentTitle = meta.fileName
            remoteUrl = ""
            removeExistingAttachment = false
        }
    }

    val isUploading = uploadProgress != null
    val textFieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = NavyPrimary,
        unfocusedBorderColor = Color(0xFFCBD5E1),
        focusedLabelColor = NavyPrimary
    )

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(
            usePlatformDefaultWidth = false,
            dismissOnBackPress = !isUploading,
            dismissOnClickOutside = !isUploading
        )
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = 0.55f))
                .clickable(enabled = !isUploading, onClick = onDismiss)
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding()
                .padding(horizontal = 16.dp, vertical = 16.dp),
            contentAlignment = Alignment.Center
        ) {
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = 540.dp)
                    .clickable(enabled = false, onClick = {}),
                shape = RoundedCornerShape(20.dp),
                color = Color.White,
                shadowElevation = 12.dp
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 18.dp, vertical = 16.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = if (existingNotice == null) "Write / Upload Notice" else "Edit Notice",
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 18.sp,
                            color = NavyPrimary
                        )
                        IconButton(
                            onClick = onDismiss,
                            enabled = !isUploading,
                            modifier = Modifier.size(36.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Filled.Close,
                                contentDescription = "Close",
                                tint = TextSecondaryLight
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(10.dp))

                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f, fill = false)
                            .verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("Notice Title / Headline *") },
                    singleLine = true,
                    colors = textFieldColors,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("input_notice_title")
                )

                Text(
                    text = "Notice Category",
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.sp,
                    color = NavyPrimary
                )
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    NoticeCategory.entries.forEach { cat ->
                        FilterChip(
                            selected = category == cat,
                            onClick = { category = cat },
                            label = { Text(cat.label, fontSize = 11.5.sp) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = NavyPrimary,
                                selectedLabelColor = GoldMetallic
                            )
                        )
                    }
                }

                OutlinedTextField(
                    value = message,
                    onValueChange = { message = it },
                    label = { Text("Write Full Notice / Announcement") },
                    minLines = 3,
                    maxLines = 6,
                    colors = textFieldColors,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("input_notice_message")
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "Pin Notice to Top",
                        fontWeight = FontWeight.SemiBold,
                        color = NavyPrimary,
                        fontSize = 13.sp
                    )
                    Switch(
                        checked = isPinned,
                        onCheckedChange = { isPinned = it },
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = NavyPrimary,
                            checkedTrackColor = GoldMetallic
                        )
                    )
                }

                Text(
                    text = "Upload Notice File (PDF, Image, Document — up to 18 MB Cloud Sync)",
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.sp,
                    color = NavyPrimary
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedButton(
                        onClick = {
                            docPickerLauncher.launch(
                                arrayOf(
                                    "application/pdf",
                                    "application/msword",
                                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                                    "text/plain",
                                    "*/*"
                                )
                            )
                        },
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier
                            .weight(1f)
                            .testTag("btn_notice_pick_doc")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Description,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("PDF / Doc", fontSize = 12.sp, maxLines = 1)
                    }

                    OutlinedButton(
                        onClick = {
                            imagePickerLauncher.launch(
                                PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                            )
                        },
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier
                            .weight(1f)
                            .testTag("btn_notice_pick_image")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Image,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("Image", fontSize = 12.sp, maxLines = 1)
                    }
                }

                val activeFilePreview = when {
                    pickedUri != null -> pickedLabel
                    !removeExistingAttachment && existingNotice?.attachment != null ->
                        "${existingNotice.attachment.displayTitle} (${existingNotice.attachment.fileSizeFormatted})"
                    else -> ""
                }
                if (activeFilePreview.isNotBlank()) {
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = GoldLight,
                        border = BorderStroke(1.dp, GoldMetallic)
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                text = activeFilePreview,
                                color = NavyPrimary,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 12.sp,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f)
                            )
                            IconButton(
                                onClick = {
                                    pickedUri = null
                                    pickedType = null
                                    pickedLabel = ""
                                    removeExistingAttachment = true
                                },
                                modifier = Modifier.size(32.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.Close,
                                    contentDescription = "Remove attachment",
                                    tint = DangerRed,
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                        }
                    }
                }

                OutlinedTextField(
                    value = attachmentTitle,
                    onValueChange = { attachmentTitle = it },
                    label = { Text("Attachment Display Label (Optional)") },
                    singleLine = true,
                    colors = textFieldColors,
                    modifier = Modifier.fillMaxWidth()
                )

                OutlinedTextField(
                    value = remoteUrl,
                    onValueChange = {
                        remoteUrl = it
                        if (it.isNotBlank()) {
                            pickedUri = null
                            pickedType = null
                            pickedLabel = ""
                        }
                    },
                    label = { Text("Or HTTPS File / Circular Link (Optional)") },
                    singleLine = true,
                    colors = textFieldColors,
                    modifier = Modifier.fillMaxWidth()
                )

                if (isUploading) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        LinearProgressIndicator(
                            progress = { (uploadProgress ?: 0f).coerceIn(0f, 1f) },
                            modifier = Modifier.fillMaxWidth(),
                            color = NavyPrimary,
                            trackColor = GoldSoft
                        )
                        uploadByteStatus?.let { status ->
                            Text(
                                text = status,
                                color = TextSecondaryLight,
                                fontSize = 11.5.sp
                            )
                        }
                    }
                }
                    }

                    Spacer(modifier = Modifier.height(12.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.End,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        TextButton(
                            onClick = onDismiss,
                            enabled = !isUploading
                        ) {
                            Text("Cancel")
                        }
                        Spacer(modifier = Modifier.width(8.dp))
                        Button(
                            onClick = {
                                onSubmit(
                                    title,
                                    message,
                                    category,
                                    isPinned,
                                    pickedUri,
                                    pickedType,
                                    remoteUrl.trim().takeIf { it.isNotBlank() },
                                    attachmentTitle.trim().takeIf { it.isNotBlank() },
                                    removeExistingAttachment
                                )
                            },
                            enabled = !isUploading && title.isNotBlank(),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = NavyPrimary,
                                contentColor = GoldMetallic
                            ),
                            modifier = Modifier.testTag("btn_publish_notice")
                        ) {
                            Text(
                                text = if (isUploading) "Uploading..." else if (existingNotice == null) "Publish Notice" else "Save Changes",
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }
            }
        }
    }
}
