package com.example.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Send
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.example.model.CourseModule
import com.example.model.DiscussionReply
import com.example.model.DiscussionThread
import com.example.model.UserProfile
import com.example.model.UserRole
import com.example.ui.icons.Forum
import com.example.ui.theme.BgLight
import com.example.ui.theme.GoldDark
import com.example.ui.theme.GoldMetallic
import com.example.ui.theme.NavyDark
import com.example.ui.theme.NavyPrimary
import com.example.ui.theme.SuccessGreen
import com.example.ui.theme.TextPrimaryLight
import com.example.ui.theme.TextSecondaryLight
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private enum class DiscussionFilter(val label: String) {
    ALL("All Topics"),
    OPEN("Needs Answer"),
    ANSWERED("Answered")
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DiscussionBoxScreen(
    discussions: List<DiscussionThread>,
    modules: List<CourseModule>,
    currentUser: UserProfile,
    cloudUserUid: String?,
    isAdmin: Boolean,
    isTeacher: Boolean,
    onBack: () -> Unit,
    onGoToProfileRegister: () -> Unit,
    onAskQuestion: (title: String, question: String, moduleTag: String, onDone: (Boolean) -> Unit) -> Unit,
    onPostReply: (threadId: String, body: String, onDone: (Boolean) -> Unit) -> Unit,
    onToggleResolved: (String) -> Unit,
    onDeleteThread: (String) -> Unit,
    onDeleteReply: (String, String) -> Unit,
    isApprovedUser: Boolean = isAdmin || isTeacher || currentUser.isApprovedStudent
) {
    BackHandler { onBack() }

    val isGuest = currentUser.id == "guest-unauthenticated" && cloudUserUid == null && !isAdmin
    val canPostInDiscussion = !isGuest && isApprovedUser
    val isPendingStudentLock = !isGuest && !isApprovedUser
    val effectiveUid = cloudUserUid ?: currentUser.id

    var searchQuery by remember { mutableStateOf("") }
    var selectedFilter by remember { mutableStateOf(DiscussionFilter.ALL) }
    var showAskDialog by remember { mutableStateOf(false) }

    val filteredThreads = remember(discussions, searchQuery, selectedFilter) {
        discussions.filter { thread ->
            val matchesFilter = when (selectedFilter) {
                DiscussionFilter.ALL -> true
                DiscussionFilter.OPEN -> !thread.isResolved
                DiscussionFilter.ANSWERED -> thread.isResolved || thread.replies.isNotEmpty()
            }
            val matchesSearch = searchQuery.isBlank() ||
                thread.title.contains(searchQuery, ignoreCase = true) ||
                thread.question.contains(searchQuery, ignoreCase = true) ||
                thread.moduleTag.contains(searchQuery, ignoreCase = true) ||
                thread.authorName.contains(searchQuery, ignoreCase = true) ||
                thread.replies.any {
                    it.body.contains(searchQuery, ignoreCase = true) ||
                        it.authorName.contains(searchQuery, ignoreCase = true)
                }
            matchesFilter && matchesSearch
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(
                            text = "Discussion Box",
                            fontWeight = FontWeight.Bold,
                            fontSize = 18.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            text = "Open Student Q&A & Peer Answers",
                            fontSize = 11.5.sp,
                            color = Color.White.copy(alpha = 0.8f),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                },
                navigationIcon = {
                    IconButton(
                        onClick = onBack,
                        modifier = Modifier.testTag("btn_discussion_back")
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Back",
                            tint = Color.White
                        )
                    }
                },
                actions = {
                    if (canPostInDiscussion) {
                        TextButton(
                            onClick = { showAskDialog = true },
                            modifier = Modifier.testTag("btn_discussion_ask_topbar")
                        ) {
                            Icon(
                                imageVector = Icons.Filled.Add,
                                contentDescription = null,
                                tint = GoldMetallic,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(4.dp))
                            Text(
                                text = "Ask",
                                color = GoldMetallic,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = NavyPrimary,
                    titleContentColor = Color.White
                )
            )
        },
        containerColor = BgLight
    ) { innerPadding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .testTag("discussion_box_list"),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // Header Banner
            item {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = NavyDark,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Surface(
                                shape = CircleShape,
                                color = GoldMetallic.copy(alpha = 0.18f),
                                modifier = Modifier.size(42.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = Icons.Filled.Forum,
                                        contentDescription = null,
                                        tint = GoldMetallic,
                                        modifier = Modifier.size(22.dp)
                                    )
                                }
                            }
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = "ISCEB Student Discussion Box",
                                    color = Color.White,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 15.5.sp
                                )
                                Text(
                                    text = "Open to every registered student — ask questions on any topic and answer classmates.",
                                    color = Color(0xFFCBD5E1),
                                    fontSize = 12.sp,
                                    lineHeight = 16.sp
                                )
                            }
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = Color.White.copy(alpha = 0.12f)
                            ) {
                                Text(
                                    text = "${discussions.size} Topics • ${discussions.sumOf { it.replies.size }} Replies",
                                    color = GoldMetallic,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                                )
                            }
                            Spacer(modifier = Modifier.weight(1f))
                            if (canPostInDiscussion) {
                                Button(
                                    onClick = { showAskDialog = true },
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = GoldMetallic,
                                        contentColor = NavyDark
                                    ),
                                    shape = RoundedCornerShape(10.dp),
                                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                                    modifier = Modifier
                                        .defaultMinSize(minHeight = 48.dp)
                                        .testTag("btn_ask_discussion_question")
                                ) {
                                    Icon(
                                        imageVector = Icons.Filled.Add,
                                        contentDescription = null,
                                        modifier = Modifier.size(16.dp)
                                    )
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text(
                                        text = "Ask Question",
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 13.sp
                                    )
                                }
                            } else {
                                OutlinedButton(
                                    onClick = onGoToProfileRegister,
                                    colors = ButtonDefaults.outlinedButtonColors(contentColor = GoldMetallic),
                                    shape = RoundedCornerShape(10.dp),
                                    modifier = Modifier
                                        .defaultMinSize(minHeight = 48.dp)
                                        .testTag("btn_discussion_register_prompt")
                                ) {
                                    Icon(
                                        imageVector = Icons.Filled.Lock,
                                        contentDescription = null,
                                        modifier = Modifier.size(15.dp)
                                    )
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text(
                                        text = if (isPendingStudentLock) "Pending Admin Approval" else "Register to Ask / Reply",
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 12.sp
                                    )
                                }
                            }
                        }
                    }
                }
            }

            if (isGuest || isPendingStudentLock) {
                item {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = Color(0xFFFEF3C7),
                        border = androidx.compose.foundation.BorderStroke(1.dp, GoldMetallic.copy(alpha = 0.5f)),
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag(if (isPendingStudentLock) "card_discussion_pending_approval" else "card_discussion_guest_notice")
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = if (isPendingStudentLock) {
                                        "Pending ISCEB Admin Approval (Read-Only)"
                                    } else {
                                        "Student Registration Required to Post"
                                    },
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.sp,
                                    color = NavyDark
                                )
                                Text(
                                    text = if (isPendingStudentLock) {
                                        "You can read all discussions now. Asking questions and posting replies unlock once an Administrator approves your registration."
                                    } else {
                                        "Create your student profile or sign in to ask questions and answer peers."
                                    },
                                    fontSize = 12.sp,
                                    color = TextSecondaryLight
                                )
                            }
                            if (isGuest) {
                                Button(
                                    onClick = onGoToProfileRegister,
                                    colors = ButtonDefaults.buttonColors(containerColor = NavyPrimary),
                                    shape = RoundedCornerShape(8.dp),
                                    modifier = Modifier.defaultMinSize(minHeight = 48.dp)
                                ) {
                                    Text("Sign In", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }
                }
            }

            // Search + Filter Bar
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = searchQuery,
                        onValueChange = { searchQuery = it },
                        placeholder = { Text("Search questions, replies, or module topics...") },
                        leadingIcon = {
                            Icon(imageVector = Icons.Filled.Search, contentDescription = null)
                        },
                        trailingIcon = {
                            if (searchQuery.isNotBlank()) {
                                IconButton(onClick = { searchQuery = "" }) {
                                    Icon(imageVector = Icons.Filled.Close, contentDescription = "Clear search")
                                }
                            }
                        },
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedContainerColor = Color.White,
                            unfocusedContainerColor = Color.White,
                            focusedBorderColor = NavyPrimary,
                            unfocusedBorderColor = Color(0xFFD0D7DE)
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("input_discussion_search")
                    )

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        DiscussionFilter.entries.forEach { filter ->
                            FilterChip(
                                selected = selectedFilter == filter,
                                onClick = { selectedFilter = filter },
                                label = {
                                    Text(
                                        text = filter.label,
                                        fontWeight = FontWeight.SemiBold,
                                        fontSize = 12.5.sp
                                    )
                                },
                                modifier = Modifier.testTag("chip_discussion_filter_${filter.name.lowercase()}")
                            )
                        }
                    }
                }
            }

            if (filteredThreads.isEmpty()) {
                item {
                    Card(
                        shape = RoundedCornerShape(14.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(28.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Filled.Forum,
                                contentDescription = null,
                                tint = TextSecondaryLight,
                                modifier = Modifier.size(38.dp)
                            )
                            Text(
                                text = "No discussions match your filter",
                                fontWeight = FontWeight.Bold,
                                fontSize = 15.sp,
                                color = TextPrimaryLight
                            )
                            Text(
                                text = "Start a new topic so fellow students and instructors can discuss it with you.",
                                fontSize = 12.5.sp,
                                color = TextSecondaryLight
                            )
                        }
                    }
                }
            } else {
                items(filteredThreads, key = { it.id }) { thread ->
                    DiscussionThreadCard(
                        thread = thread,
                        isGuest = isGuest,
                        isPendingApprovalLock = isPendingStudentLock,
                        currentUid = effectiveUid,
                        isAdmin = isAdmin,
                        isTeacher = isTeacher,
                        onPostReply = onPostReply,
                        onToggleResolved = { onToggleResolved(thread.id) },
                        onDeleteThread = { onDeleteThread(thread.id) },
                        onDeleteReply = { replyId -> onDeleteReply(thread.id, replyId) },
                        onGoToProfileRegister = onGoToProfileRegister
                    )
                }
            }
        }
    }

    if (showAskDialog) {
        AskDiscussionQuestionDialog(
            modules = modules,
            onDismiss = { showAskDialog = false },
            onSubmit = { title, question, moduleTag, onDone ->
                onAskQuestion(title, question, moduleTag) { ok ->
                    onDone(ok)
                    if (ok) showAskDialog = false
                }
            }
        )
    }
}

@Composable
private fun DiscussionThreadCard(
    thread: DiscussionThread,
    isGuest: Boolean,
    isPendingApprovalLock: Boolean,
    currentUid: String,
    isAdmin: Boolean,
    isTeacher: Boolean,
    onPostReply: (threadId: String, body: String, onDone: (Boolean) -> Unit) -> Unit,
    onToggleResolved: () -> Unit,
    onDeleteThread: () -> Unit,
    onDeleteReply: (String) -> Unit,
    onGoToProfileRegister: () -> Unit
) {
    val dateFmt = remember { SimpleDateFormat("dd MMM yyyy • hh:mm a", Locale.US) }
    var replyDraft by remember(thread.id) { mutableStateOf("") }
    var isSubmittingReply by remember(thread.id) { mutableStateOf(false) }
    val canModerateThread = isAdmin || isTeacher || thread.authorUid == currentUid

    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
        modifier = Modifier
            .fillMaxWidth()
            .testTag("discussion_thread_card_${thread.id}")
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            // Badges row
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    shape = RoundedCornerShape(6.dp),
                    color = NavyPrimary.copy(alpha = 0.08f)
                ) {
                    Text(
                        text = thread.moduleTag,
                        color = NavyPrimary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                    )
                }

                RoleBadgePill(role = thread.authorRole)

                Surface(
                    shape = RoundedCornerShape(6.dp),
                    color = if (thread.isResolved) Color(0xFFDCFCE7) else Color(0xFFFEF3C7)
                ) {
                    Text(
                        text = if (thread.isResolved) "Answered" else "Open Question",
                        color = if (thread.isResolved) SuccessGreen else GoldDark,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                    )
                }

                Spacer(modifier = Modifier.weight(1f))

                if (canModerateThread && !thread.id.startsWith("thread-isceb-welcome")) {
                    IconButton(
                        onClick = onToggleResolved,
                        modifier = Modifier
                            .size(40.dp)
                            .testTag("btn_toggle_resolved_${thread.id}")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Check,
                            contentDescription = if (thread.isResolved) "Re-open discussion" else "Mark answered",
                            tint = if (thread.isResolved) SuccessGreen else TextSecondaryLight
                        )
                    }
                    IconButton(
                        onClick = onDeleteThread,
                        modifier = Modifier
                            .size(40.dp)
                            .testTag("btn_delete_thread_${thread.id}")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Delete,
                            contentDescription = "Delete question",
                            tint = Color(0xFFDC2626)
                        )
                    }
                }
            }

            // Title & Question
            Text(
                text = thread.title,
                fontWeight = FontWeight.Bold,
                fontSize = 16.sp,
                color = TextPrimaryLight,
                lineHeight = 22.sp
            )
            Text(
                text = thread.question,
                fontSize = 14.sp,
                color = TextSecondaryLight,
                lineHeight = 20.sp
            )
            Text(
                text = "Asked by ${thread.authorName} • ${dateFmt.format(Date(thread.timestampMs))}",
                fontSize = 11.5.sp,
                color = TextSecondaryLight
            )

            HorizontalDivider(color = Color(0xFFD0D7DE).copy(alpha = 0.6f))

            // Replies section
            Text(
                text = if (thread.replies.isEmpty()) "No answers yet — be the first student or mentor to answer!"
                else "Answers & Peer Discussion (${thread.replies.size})",
                fontSize = 12.5.sp,
                fontWeight = FontWeight.Bold,
                color = NavyPrimary
            )

            thread.replies.forEach { reply ->
                DiscussionReplyRow(
                    reply = reply,
                    dateFmt = dateFmt,
                    canDelete = (isAdmin || isTeacher || reply.authorUid == currentUid) &&
                        !reply.id.startsWith("reply-isceb-welcome"),
                    onDelete = { onDeleteReply(reply.id) }
                )
            }

            // Open Inline Reply Box for approved students, teachers, and admins
            if (isGuest || isPendingApprovalLock) {
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = BgLight,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = if (isPendingApprovalLock) {
                                "Posting & replies unlock after ISCEB Admin approval"
                            } else {
                                "Register / sign in as a student to answer"
                            },
                            fontSize = 12.sp,
                            color = TextSecondaryLight,
                            modifier = Modifier.weight(1f)
                        )
                        if (isGuest) {
                            TextButton(onClick = onGoToProfileRegister) {
                                Text("Sign In", fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            } else {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.Bottom
                ) {
                    OutlinedTextField(
                        value = replyDraft,
                        onValueChange = { replyDraft = it },
                        placeholder = { Text("Write your answer or explanation...", fontSize = 13.sp) },
                        maxLines = 4,
                        shape = RoundedCornerShape(12.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = NavyPrimary,
                            unfocusedBorderColor = Color(0xFFD0D7DE)
                        ),
                        modifier = Modifier
                            .weight(1f)
                            .testTag("input_reply_${thread.id}")
                    )
                    Button(
                        onClick = {
                            if (replyDraft.isNotBlank() && !isSubmittingReply) {
                                isSubmittingReply = true
                                val textToSend = replyDraft
                                onPostReply(thread.id, textToSend) { ok ->
                                    isSubmittingReply = false
                                    if (ok) replyDraft = ""
                                }
                            }
                        },
                        enabled = replyDraft.isNotBlank() && !isSubmittingReply,
                        colors = ButtonDefaults.buttonColors(containerColor = NavyPrimary),
                        shape = RoundedCornerShape(12.dp),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp),
                        modifier = Modifier
                            .defaultMinSize(minWidth = 48.dp, minHeight = 52.dp)
                            .testTag("btn_send_reply_${thread.id}")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Send,
                            contentDescription = "Send Answer",
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun DiscussionReplyRow(
    reply: DiscussionReply,
    dateFmt: SimpleDateFormat,
    canDelete: Boolean,
    onDelete: () -> Unit
) {
    Surface(
        shape = RoundedCornerShape(10.dp),
        color = BgLight,
        modifier = Modifier
            .fillMaxWidth()
            .testTag("discussion_reply_item_${reply.id}")
    ) {
        Column(
            modifier = Modifier.padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = reply.authorName,
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.5.sp,
                    color = TextPrimaryLight,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false)
                )
                RoleBadgePill(role = reply.authorRole)
                Spacer(modifier = Modifier.weight(1f))
                if (canDelete) {
                    IconButton(
                        onClick = onDelete,
                        modifier = Modifier.size(32.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Delete,
                            contentDescription = "Delete reply",
                            tint = Color(0xFFDC2626),
                            modifier = Modifier.size(16.dp)
                        )
                    }
                }
            }
            Text(
                text = reply.body,
                fontSize = 13.5.sp,
                color = TextSecondaryLight,
                lineHeight = 19.sp
            )
            Text(
                text = dateFmt.format(Date(reply.timestampMs)),
                fontSize = 10.5.sp,
                color = TextSecondaryLight
            )
        }
    }
}

@Composable
private fun RoleBadgePill(role: UserRole) {
    val (label, bg, fg) = when (role) {
        UserRole.ADMIN -> Triple("Admin", Color(0xFFFEF3C7), GoldDark)
        UserRole.TEACHER -> Triple("Teacher", Color(0xFFDBEAFE), Color(0xFF1D4ED8))
        else -> Triple("Student", Color(0xFFE2E8F0), NavyDark)
    }
    Surface(
        shape = RoundedCornerShape(6.dp),
        color = bg
    ) {
        Text(
            text = label,
            color = fg,
            fontSize = 10.5.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp)
        )
    }
}

@Composable
private fun AskDiscussionQuestionDialog(
    modules: List<CourseModule>,
    onDismiss: () -> Unit,
    onSubmit: (title: String, question: String, moduleTag: String, onDone: (Boolean) -> Unit) -> Unit
) {
    var title by remember { mutableStateOf("") }
    var question by remember { mutableStateOf("") }
    val topicTags = remember(modules) {
        listOf("General SCM") + modules.take(8).map { "Module ${it.number}" } + listOf("Exam & Quiz", "Assignment")
    }
    var selectedTag by remember { mutableStateOf("General SCM") }
    var isSaving by remember { mutableStateOf(false) }

    Dialog(
        onDismissRequest = { if (!isSaving) onDismiss() },
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = Color.White,
            shadowElevation = 8.dp,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 24.dp)
                .widthIn(max = 520.dp)
                .imePadding()
                .testTag("dialog_ask_discussion_question")
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "Ask a Question",
                        fontWeight = FontWeight.Bold,
                        fontSize = 18.sp,
                        color = NavyDark
                    )
                    IconButton(
                        onClick = { if (!isSaving) onDismiss() },
                        modifier = Modifier.size(40.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Close,
                            contentDescription = "Close",
                            tint = TextSecondaryLight
                        )
                    }
                }

                Text(
                    text = "Topic / Module",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = TextSecondaryLight
                )

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    topicTags.forEach { tag ->
                        FilterChip(
                            selected = selectedTag == tag,
                            onClick = { selectedTag = tag },
                            label = { Text(tag, fontSize = 12.sp) }
                        )
                    }
                }

                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("Question Headline *") },
                    placeholder = { Text("e.g., How to calculate EOQ when holding cost changes?") },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("input_discussion_question_title")
                )

                OutlinedTextField(
                    value = question,
                    onValueChange = { question = it },
                    label = { Text("Question Details *") },
                    placeholder = { Text("Describe what you didn't understand so fellow students can answer...") },
                    minLines = 4,
                    maxLines = 8,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("input_discussion_question_body")
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.End,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    TextButton(
                        onClick = { if (!isSaving) onDismiss() },
                        modifier = Modifier.defaultMinSize(minHeight = 48.dp)
                    ) {
                        Text("Cancel")
                    }
                    Spacer(modifier = Modifier.width(8.dp))
                    Button(
                        onClick = {
                            if (title.isNotBlank() && question.isNotBlank() && !isSaving) {
                                isSaving = true
                                onSubmit(title, question, selectedTag) { ok ->
                                    isSaving = false
                                }
                            }
                        },
                        enabled = title.isNotBlank() && question.isNotBlank() && !isSaving,
                        colors = ButtonDefaults.buttonColors(containerColor = NavyPrimary),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier
                            .defaultMinSize(minHeight = 48.dp)
                            .testTag("btn_submit_discussion_question")
                    ) {
                        Text(
                            text = if (isSaving) "Posting..." else "Post Question",
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
        }
    }
}
