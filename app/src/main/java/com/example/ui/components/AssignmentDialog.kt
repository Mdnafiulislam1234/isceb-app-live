package com.example.ui.components

import androidx.compose.foundation.background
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import com.example.ui.icons.AttachFile
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.example.model.AssignmentSubmission
import com.example.model.ModuleAssignment
import com.example.ui.theme.BgLight
import com.example.ui.theme.DangerRed
import com.example.ui.theme.GoldDark
import com.example.ui.theme.GoldMetallic
import com.example.ui.theme.GoldSoft
import com.example.ui.theme.NavyDark
import com.example.ui.theme.NavyPrimary
import com.example.ui.theme.NavySecondary
import com.example.ui.theme.NavySurface
import com.example.ui.theme.SuccessGreen
import kotlinx.coroutines.delay

@Composable
fun AssignmentDialog(
    assignment: ModuleAssignment,
    currentSubmission: AssignmentSubmission?,
    isAdmin: Boolean,
    onSubmit: (text: String, fileName: String?) -> Unit,
    onGrade: (submissionId: String, marks: Int, feedback: String) -> Unit,
    onDismiss: () -> Unit,
    canGrade: Boolean = isAdmin,
    submissionsForStaff: List<AssignmentSubmission> = emptyList(),
    isApprovedForSubmission: Boolean = true
) {
    var selectedStaffSubmissionId by remember(submissionsForStaff, currentSubmission) {
        mutableStateOf(
            currentSubmission?.submissionId
                ?: submissionsForStaff.firstOrNull()?.submissionId
        )
    }
    val activeGradingSubmission = if (canGrade && submissionsForStaff.isNotEmpty()) {
        submissionsForStaff.find { it.submissionId == selectedStaffSubmissionId } ?: submissionsForStaff.first()
    } else {
        currentSubmission
    }

    var responseText by remember(currentSubmission?.submissionId) { mutableStateOf(currentSubmission?.submissionText ?: "") }
    var attachedFile by remember(currentSubmission?.submissionId) { mutableStateOf(currentSubmission?.attachedFileName ?: "") }
    var gradeMarks by remember(activeGradingSubmission?.submissionId, activeGradingSubmission?.marksAwarded) {
        mutableStateOf(activeGradingSubmission?.marksAwarded?.toString() ?: "")
    }
    var gradeFeedback by remember(activeGradingSubmission?.submissionId, activeGradingSubmission?.feedback) {
        mutableStateOf(activeGradingSubmission?.feedback ?: "")
    }
    val isLockedAfterGrading = currentSubmission?.isGraded == true
    var nowMs by remember(assignment.id, assignment.dueDateMs) { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(assignment.id, assignment.dueDateMs) {
        if (assignment.dueDateMs != null) {
            while (true) {
                nowMs = System.currentTimeMillis()
                delay(1000)
            }
        }
    }
    val dueMs = assignment.dueDateMs
    val isExpired = dueMs != null && nowMs > dueMs
    val canEditSubmission = isApprovedForSubmission && !isLockedAfterGrading && !isExpired

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxSize()
                .padding(12.dp)
                .clip(RoundedCornerShape(24.dp)),
            color = BgLight
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .background(BgLight)
            ) {
                // Header
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = NavyPrimary),
                    shape = RoundedCornerShape(bottomStart = 20.dp, bottomEnd = 20.dp)
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(16.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = if (assignment.isFinalProject) "CAPSTONE FINAL PROJECT" else "PRACTICAL MODULE ASSIGNMENT",
                                    color = GoldMetallic,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    letterSpacing = 0.5.sp
                                )
                                Text(
                                    text = assignment.title,
                                    color = Color.White,
                                    fontSize = 16.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                            IconButton(
                                onClick = onDismiss,
                                modifier = Modifier
                                    .size(36.dp)
                                    .background(NavySecondary, CircleShape)
                                    .testTag("btn_close_assignment")
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Close,
                                    contentDescription = "Close",
                                    tint = Color.White,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(6.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(
                                modifier = Modifier
                                    .background(GoldMetallic.copy(alpha = 0.2f), RoundedCornerShape(4.dp))
                                    .padding(horizontal = 8.dp, vertical = 2.dp)
                            ) {
                                Text(
                                    text = "Max Marks: ${assignment.maxMarks}",
                                    color = GoldSoft,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                            if (dueMs != null) {
                                Spacer(modifier = Modifier.width(8.dp))
                                val remainingMs = (dueMs - nowMs).coerceAtLeast(0L)
                                val remHrs = remainingMs / 3_600_000L
                                val remMins = (remainingMs % 3_600_000L) / 60_000L
                                val deadlineBadgeText = if (isExpired) {
                                    "Time Up • Closed"
                                } else if (remHrs >= 24) {
                                    "Due in ${remHrs / 24}d ${remHrs % 24}h"
                                } else {
                                    "Due in ${remHrs}h ${remMins}m"
                                }
                                Box(
                                    modifier = Modifier
                                        .background(
                                            if (isExpired) DangerRed.copy(alpha = 0.25f) else GoldMetallic.copy(alpha = 0.2f),
                                            RoundedCornerShape(4.dp)
                                        )
                                        .padding(horizontal = 8.dp, vertical = 2.dp)
                                ) {
                                    Text(
                                        text = deadlineBadgeText,
                                        color = if (isExpired) Color(0xFFFCA5A5) else GoldSoft,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }
                            if (currentSubmission != null) {
                                Spacer(modifier = Modifier.width(8.dp))
                                Box(
                                    modifier = Modifier
                                        .background(SuccessGreen.copy(alpha = 0.2f), RoundedCornerShape(4.dp))
                                        .padding(horizontal = 8.dp, vertical = 2.dp)
                                ) {
                                    Text(
                                        text = if (currentSubmission.isGraded) {
                                            "Status: ${currentSubmission.status.displayLabel} (${currentSubmission.marksAwarded}/${assignment.maxMarks}M)"
                                        } else {
                                            "Status: ${currentSubmission.status.displayLabel}"
                                        },
                                        color = if (currentSubmission.isGraded) SuccessGreen else GoldSoft,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }
                        }
                    }
                }

                // Body Content
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .verticalScroll(rememberScrollState())
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp)
                ) {
                    // Problem Statement Card
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(14.dp)
                        ) {
                            Text(
                                text = "Topic Description",
                                fontWeight = FontWeight.Bold,
                                fontSize = 14.sp,
                                color = NavyPrimary
                            )
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = assignment.topicDescription,
                                fontSize = 13.sp,
                                color = Color.DarkGray,
                                lineHeight = 19.sp
                            )
                            Spacer(modifier = Modifier.height(10.dp))
                            Text(
                                text = "Submission Guidelines",
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp,
                                color = NavyPrimary
                            )
                            Spacer(modifier = Modifier.height(2.dp))
                            Text(
                                text = assignment.instructions,
                                fontSize = 12.sp,
                                color = Color.Gray,
                                lineHeight = 17.sp
                            )
                            if (dueMs != null) {
                                Spacer(modifier = Modifier.height(8.dp))
                                Text(
                                    text = if (isExpired) {
                                        "Deadline Passed (Time Up): ${formatAssessmentDeadline(dueMs)} — Submissions Closed."
                                    } else {
                                        "Submission Deadline: ${formatAssessmentDeadline(dueMs)}"
                                    },
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (isExpired) DangerRed else GoldDark
                                )
                            }
                        }
                    }

                    // Existing Grade & Feedback Card if graded
                    if (currentSubmission?.isGraded == true) {
                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            colors = CardDefaults.cardColors(containerColor = SuccessGreen.copy(alpha = 0.1f)),
                            border = androidx.compose.foundation.BorderStroke(1.dp, SuccessGreen),
                            shape = RoundedCornerShape(12.dp)
                        ) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(14.dp)
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(imageVector = Icons.Default.Star, contentDescription = null, tint = GoldMetallic, modifier = Modifier.size(20.dp))
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text(
                                        text = "Official Evaluation & Feedback",
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 14.sp,
                                        color = SuccessGreen
                                    )
                                }
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = "Marks: ${currentSubmission.marksAwarded} / ${assignment.maxMarks}",
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 15.sp,
                                    color = NavyPrimary
                                )
                                if (!currentSubmission.feedback.isNullOrBlank()) {
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text(
                                        text = "Faculty Remarks: ${currentSubmission.feedback}",
                                        fontSize = 13.sp,
                                        color = Color.DarkGray
                                    )
                                }
                                if (!currentSubmission.gradedByName.isNullOrBlank()) {
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text(
                                        text = "Evaluated by: ${currentSubmission.gradedByName} (${currentSubmission.status.displayLabel})",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = GoldDark
                                    )
                                }
                            }
                        }
                    }

                    // Student Submission Form
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(14.dp)
                        ) {
                            Text(
                                text = "Your Solution / Executive Report",
                                fontWeight = FontWeight.Bold,
                                fontSize = 14.sp,
                                color = NavyPrimary
                            )
                            Spacer(modifier = Modifier.height(8.dp))

                            OutlinedTextField(
                                value = responseText,
                                onValueChange = { if (canEditSubmission) responseText = it },
                                enabled = canEditSubmission,
                                placeholder = { Text("Write your analysis, methodology, calculations, or executive report summary here...") },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(140.dp)
                                    .testTag("input_assignment_text"),
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedBorderColor = GoldMetallic,
                                    unfocusedBorderColor = Color.LightGray
                                )
                            )

                            Spacer(modifier = Modifier.height(10.dp))

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                OutlinedTextField(
                                    value = attachedFile,
                                    onValueChange = { if (canEditSubmission) attachedFile = it },
                                    enabled = canEditSubmission,
                                    label = { Text("Attached Document (optional)") },
                                    placeholder = { Text("e.g. SCM_Analysis_Report.pdf") },
                                    leadingIcon = {
                                        Icon(imageVector = Icons.Default.AttachFile, contentDescription = null, tint = GoldMetallic)
                                    },
                                    modifier = Modifier
                                        .weight(1f)
                                        .testTag("input_assignment_attachment"),
                                    singleLine = true,
                                    colors = OutlinedTextFieldDefaults.colors(
                                        focusedBorderColor = GoldMetallic,
                                        unfocusedBorderColor = Color.LightGray
                                    )
                                )
                            }

                            Spacer(modifier = Modifier.height(12.dp))

                            if (!isApprovedForSubmission) {
                                Button(
                                    onClick = {},
                                    enabled = false,
                                    colors = ButtonDefaults.buttonColors(
                                        disabledContainerColor = GoldMetallic.copy(alpha = 0.22f),
                                        disabledContentColor = GoldDark
                                    ),
                                    shape = RoundedCornerShape(8.dp),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("btn_assignment_pending_approval")
                                ) {
                                    Text(
                                        text = "Pending ISCEB Admin Approval",
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            } else if (isLockedAfterGrading) {
                                Text(
                                    text = "This assignment has been officially graded and locked against further edits.",
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = SuccessGreen
                                )
                            } else if (isExpired) {
                                Button(
                                    onClick = {},
                                    enabled = false,
                                    colors = ButtonDefaults.buttonColors(
                                        disabledContainerColor = DangerRed.copy(alpha = 0.16f),
                                        disabledContentColor = DangerRed
                                    ),
                                    shape = RoundedCornerShape(8.dp),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("btn_assignment_closed_time_up")
                                ) {
                                    Text(
                                        text = "Submissions Closed (Time Up)",
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            } else {
                                Button(
                                    onClick = { onSubmit(responseText, attachedFile.ifBlank { null }) },
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = GoldMetallic,
                                        contentColor = NavyPrimary
                                    ),
                                    shape = RoundedCornerShape(8.dp),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("btn_submit_assignment_solution")
                                ) {
                                    Icon(imageVector = Icons.Default.Send, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text(
                                        text = if (currentSubmission != null) "Update Submission" else "Submit Assignment",
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }
                        }
                    }

                    // Faculty / Admin Grading Section
                    if (canGrade && activeGradingSubmission != null) {
                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            colors = CardDefaults.cardColors(containerColor = NavySurface.copy(alpha = 0.08f)),
                            border = androidx.compose.foundation.BorderStroke(1.dp, GoldMetallic),
                            shape = RoundedCornerShape(12.dp)
                        ) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(14.dp)
                            ) {
                                Text(
                                    text = "Faculty Grading Panel",
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 14.sp,
                                    color = NavyPrimary
                                )
                                if (submissionsForStaff.size > 1) {
                                    Spacer(modifier = Modifier.height(6.dp))
                                    Text("Select Student Submission (${submissionsForStaff.size}):", fontSize = 11.sp, color = Color.DarkGray)
                                    submissionsForStaff.forEach { item ->
                                        androidx.compose.material3.TextButton(
                                            onClick = { selectedStaffSubmissionId = item.submissionId }
                                        ) {
                                            val prefix = if (item.submissionId == activeGradingSubmission.submissionId) "● " else "○ "
                                            val statusStr = if (item.isGraded) "${item.marksAwarded}/${assignment.maxMarks}M" else "Pending"
                                            Text("$prefix${item.studentName} ($statusStr)", fontSize = 12.sp, color = NavyPrimary)
                                        }
                                    }
                                }
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(
                                    text = "Submission by ${activeGradingSubmission.studentName}: ${activeGradingSubmission.submissionText.take(240)}",
                                    fontSize = 12.sp,
                                    color = Color(0xFF334155)
                                )
                                Spacer(modifier = Modifier.height(8.dp))

                                OutlinedTextField(
                                    value = gradeMarks,
                                    onValueChange = { gradeMarks = it },
                                    label = { Text("Marks (out of ${assignment.maxMarks})") },
                                    modifier = Modifier.fillMaxWidth(),
                                    singleLine = true
                                )

                                Spacer(modifier = Modifier.height(8.dp))

                                OutlinedTextField(
                                    value = gradeFeedback,
                                    onValueChange = { gradeFeedback = it },
                                    label = { Text("Evaluation Remarks & Feedback") },
                                    modifier = Modifier.fillMaxWidth(),
                                    singleLine = false
                                )

                                Spacer(modifier = Modifier.height(10.dp))

                                Button(
                                    onClick = {
                                        val marks = gradeMarks.toIntOrNull() ?: 0
                                        onGrade(activeGradingSubmission.submissionId, marks, gradeFeedback)
                                    },
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = NavyPrimary,
                                        contentColor = GoldMetallic
                                    ),
                                    shape = RoundedCornerShape(8.dp),
                                    modifier = Modifier.fillMaxWidth().testTag("btn_record_assignment_grade")
                                ) {
                                    Text("Record Official Grade", fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
