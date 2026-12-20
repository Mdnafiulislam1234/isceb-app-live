package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.example.model.AssignmentSubmission
import com.example.model.CourseModule
import com.example.model.ExamAttempt
import com.example.model.ModuleAssignment
import com.example.model.ModuleExam
import com.example.ui.theme.DangerRed
import com.example.ui.theme.GoldDark
import com.example.ui.theme.GoldMetallic
import com.example.ui.theme.NavyDark
import com.example.ui.theme.NavyPrimary

@Composable
fun ExamsAssignmentsHubDialog(
    modules: List<CourseModule>,
    exams: List<ModuleExam>,
    assignments: List<ModuleAssignment>,
    examAttempts: List<ExamAttempt>,
    assignmentSubmissions: List<AssignmentSubmission>,
    currentUserId: String,
    onTakeExam: (ModuleExam) -> Unit,
    onOpenAssignment: (ModuleAssignment) -> Unit,
    onDismiss: () -> Unit
) {
    val moduleTitleById = modules.associate { it.id to it.title }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth(0.95f)
                .heightIn(max = 650.dp)
                .testTag("dialog_exams_assignments_hub"),
            shape = RoundedCornerShape(20.dp),
            color = Color(0xFFF6F9FE),
            shadowElevation = 10.dp
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                Box(modifier = Modifier.padding(12.dp, 12.dp, 12.dp, 4.dp)) {
                    IscebPageHeroBanner(
                        title = "Assignments & Exams",
                        subtitle = "${exams.size} Assessments • ${assignments.size} Practical Assignments",
                        iconType = PageHeroIconType.CLIPBOARD,
                        trailingContent = {
                            IconButton(onClick = onDismiss) {
                                Icon(
                                    imageVector = Icons.Default.Close,
                                    contentDescription = "Close Exams and Assignments",
                                    tint = Color.White
                                )
                            }
                        }
                    )
                }

                LazyColumn(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f, fill = false)
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    item {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            ThinChecklistIcon(tint = Color(0xFF0E3160), size = 18.dp)
                            Text(
                                text = "MODULE & FINAL EXAMS (${exams.size})",
                                style = MaterialTheme.typography.labelMedium.copy(
                                    fontWeight = FontWeight.ExtraBold,
                                    color = Color(0xFF0B2545),
                                    letterSpacing = 0.4.sp
                                )
                            )
                        }
                    }

                    items(exams, key = { it.id }) { exam ->
                        val userAttempts = examAttempts.filter {
                            it.examId == exam.id && it.studentId == currentUserId
                        }
                        val best = userAttempts.maxByOrNull { it.scoreMarks }
                        val modTitle = moduleTitleById[exam.moduleId] ?: "PGD-SCM Curriculum"
                        val isFinal = exam.id == "exam-final"
                        val isExpiredNoAttempt = best == null && exam.openUntilMs != null && System.currentTimeMillis() > exam.openUntilMs
                        val (statusText, statusBg, statusFg, statusBorder) = when {
                            best != null && best.isPassed -> Quad("Passed ${best.percentage}%", Color(0xFFDCFCE7), Color(0xFF166534), Color(0xFFBBF7D0))
                            best != null -> Quad("Retry ${best.percentage}%", Color(0xFFFEF3C7), Color(0xFF92400E), Color(0xFFFDE68A))
                            isExpiredNoAttempt -> Quad("Closed", Color(0xFFFEE2E2), Color(0xFF991B1B), Color(0xFFFECACA))
                            else -> Quad("Upcoming", Color(0xFFE0F2FE), Color(0xFF075985), Color(0xFFBAE6FD))
                        }

                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = Color.White,
                            border = BorderStroke(1.dp, Color(0xFFD8E3F2)),
                            shadowElevation = 1.dp,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(46.dp)
                                        .clip(CircleShape)
                                        .background(
                                            Brush.linearGradient(
                                                listOf(Color(0xFF071D3C), Color(0xFF123768))
                                            )
                                        ),
                                    contentAlignment = Alignment.Center
                                ) {
                                    if (isFinal) {
                                        ThinTrophyIcon(tint = Color(0xFFF5CE62), size = 22.dp)
                                    } else {
                                        ThinChecklistIcon(tint = Color.White, size = 22.dp)
                                    }
                                }

                                Column(
                                    modifier = Modifier.weight(1f),
                                    verticalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(
                                            text = exam.title,
                                            fontWeight = FontWeight.ExtraBold,
                                            color = Color(0xFF0B2545),
                                            fontSize = 13.5.sp,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Spacer(modifier = Modifier.width(6.dp))
                                        Surface(
                                            shape = RoundedCornerShape(999.dp),
                                            color = statusBg,
                                            border = BorderStroke(1.dp, statusBorder)
                                        ) {
                                            Text(
                                                text = statusText,
                                                color = statusFg,
                                                fontWeight = FontWeight.Bold,
                                                fontSize = 10.sp,
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                            )
                                        }
                                    }
                                    Text(
                                        text = "$modTitle • ${exam.totalMarks} Marks • ${exam.durationMinutes} min",
                                        color = Color(0xFF526780),
                                        fontSize = 11.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        if (exam.openUntilMs != null) {
                                            val expired = System.currentTimeMillis() > exam.openUntilMs
                                            Text(
                                                text = if (expired) "Time Up • Closed" else "Closes: ${formatAssessmentDeadline(exam.openUntilMs)}",
                                                color = if (expired) DangerRed else GoldDark,
                                                fontWeight = FontWeight.SemiBold,
                                                fontSize = 10.5.sp,
                                                modifier = Modifier.weight(1f)
                                            )
                                        } else {
                                            Text(
                                                text = if (best != null) "Best: ${best.scoreMarks}/${best.totalMarks}" else "Open window",
                                                color = Color(0xFF64748B),
                                                fontSize = 10.5.sp,
                                                modifier = Modifier.weight(1f)
                                            )
                                        }
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Button(
                                            onClick = { onTakeExam(exam) },
                                            colors = ButtonDefaults.buttonColors(
                                                containerColor = Color(0xFF082040),
                                                contentColor = Color(0xFFF4CE62)
                                            ),
                                            shape = RoundedCornerShape(999.dp)
                                        ) {
                                            Text(
                                                text = when {
                                                    best != null -> "Retake"
                                                    isExpiredNoAttempt -> "Closed"
                                                    else -> "Start Exam"
                                                },
                                                fontWeight = FontWeight.Bold,
                                                fontSize = 11.sp
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }

                    item {
                        Spacer(modifier = Modifier.height(6.dp))
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            ThinDocEditIcon(tint = Color(0xFF0E3160), size = 18.dp)
                            Text(
                                text = "PRACTICAL ASSIGNMENTS (${assignments.size})",
                                style = MaterialTheme.typography.labelMedium.copy(
                                    fontWeight = FontWeight.ExtraBold,
                                    color = Color(0xFF0B2545),
                                    letterSpacing = 0.4.sp
                                )
                            )
                        }
                    }

                    items(assignments, key = { it.id }) { assignment ->
                        val sub = assignmentSubmissions.find {
                            it.assignmentId == assignment.id && it.studentId == currentUserId
                        }
                        val modTitle = moduleTitleById[assignment.moduleId] ?: "PGD-SCM Curriculum"
                        val dueMs = assignment.dueDateMs
                        val isExpired = dueMs != null && System.currentTimeMillis() > dueMs
                        val (statusText, statusBg, statusFg, statusBorder) = when {
                            sub?.isGraded == true -> Quad("Graded ${sub.marksAwarded}/${assignment.maxMarks}", Color(0xFFDCFCE7), Color(0xFF166534), Color(0xFFBBF7D0))
                            sub != null -> Quad("Submitted", Color(0xFFE0F2FE), Color(0xFF075985), Color(0xFFBAE6FD))
                            isExpired -> Quad("Closed", Color(0xFFFEE2E2), Color(0xFF991B1B), Color(0xFFFECACA))
                            else -> Quad("Not Submitted", Color(0xFFFEF3C7), Color(0xFF92400E), Color(0xFFFDE68A))
                        }

                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = Color.White,
                            border = BorderStroke(1.dp, Color(0xFFD8E3F2)),
                            shadowElevation = 1.dp,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(46.dp)
                                        .clip(CircleShape)
                                        .background(
                                            Brush.linearGradient(
                                                listOf(Color(0xFF071D3C), Color(0xFF123768))
                                            )
                                        ),
                                    contentAlignment = Alignment.Center
                                ) {
                                    ThinDocEditIcon(
                                        tint = if (assignment.isFinalProject) Color(0xFFF5CE62) else Color.White,
                                        size = 22.dp
                                    )
                                }

                                Column(
                                    modifier = Modifier.weight(1f),
                                    verticalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(
                                            text = assignment.title,
                                            fontWeight = FontWeight.ExtraBold,
                                            color = Color(0xFF0B2545),
                                            fontSize = 13.5.sp,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Spacer(modifier = Modifier.width(6.dp))
                                        Surface(
                                            shape = RoundedCornerShape(999.dp),
                                            color = statusBg,
                                            border = BorderStroke(1.dp, statusBorder)
                                        ) {
                                            Text(
                                                text = statusText,
                                                color = statusFg,
                                                fontWeight = FontWeight.Bold,
                                                fontSize = 10.sp,
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                            )
                                        }
                                    }
                                    Text(
                                        text = "$modTitle • ${assignment.maxMarks} Marks",
                                        color = Color(0xFF526780),
                                        fontSize = 11.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(
                                            text = when {
                                                dueMs != null && isExpired -> "Time Up • Closed"
                                                dueMs != null -> "Due: ${formatAssessmentDeadline(dueMs)}"
                                                else -> "Practical brief"
                                            },
                                            color = if (isExpired) DangerRed else Color(0xFF64748B),
                                            fontWeight = FontWeight.SemiBold,
                                            fontSize = 10.5.sp,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Button(
                                            onClick = { onOpenAssignment(assignment) },
                                            colors = ButtonDefaults.buttonColors(
                                                containerColor = if (sub != null) Color(0xFF082040) else GoldMetallic,
                                                contentColor = if (sub != null) Color.White else NavyDark
                                            ),
                                            shape = RoundedCornerShape(999.dp)
                                        ) {
                                            Text(
                                                text = if (sub != null) "View Details" else "Submit Now",
                                                fontWeight = FontWeight.Bold,
                                                fontSize = 11.sp
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.End
                ) {
                    TextButton(onClick = onDismiss) {
                        Text("Close", color = NavyPrimary, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

private data class Quad<A, B, C, D>(val first: A, val second: B, val third: C, val fourth: D)

