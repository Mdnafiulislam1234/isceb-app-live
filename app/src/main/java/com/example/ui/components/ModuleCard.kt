package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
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
import com.example.model.CourseModule
import com.example.ui.icons.Schedule
import com.example.ui.theme.DangerRed
import com.example.ui.theme.GoldDark
import com.example.ui.theme.GoldMetallic
import com.example.ui.theme.NavyPrimary

@Composable
fun ModuleCard(
    module: CourseModule,
    totalClasses: Int,
    completedClasses: Int,
    isAdmin: Boolean,
    onClick: () -> Unit,
    onEditClick: () -> Unit,
    onDeleteClick: () -> Unit,
    isGuestLocked: Boolean = false,
    guestDemoCount: Int = 0,
    modifier: Modifier = Modifier
) {
    val effectiveLocked = isGuestLocked && !isAdmin
    val progressRatio = if (totalClasses > 0) completedClasses.toFloat() / totalClasses else 0f
    val isAllCompleted = totalClasses > 0 && completedClasses == totalClasses
    val completedTeal = Color(0xFF0F766E)
    val cardShape = RoundedCornerShape(16.dp)

    Card(
        modifier = modifier
            .fillMaxWidth()
            .clip(cardShape)
            .clickable { onClick() }
            .testTag("module_card_${module.id}"),
        shape = cardShape,
        colors = CardDefaults.cardColors(containerColor = if (effectiveLocked) Color(0xFFF8FAFC) else Color.White),
        border = BorderStroke(1.dp, if (effectiveLocked) Color(0xFFCBD5E1) else Color(0xFFD8E3F2)),
        elevation = CardDefaults.cardElevation(defaultElevation = if (effectiveLocked) 0.dp else 2.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                // Tall Deep Navy Badge: Module + Gold Numeral (muted with lock when locked for Guest)
                Box(
                    modifier = Modifier
                        .size(width = 60.dp, height = 58.dp)
                        .clip(RoundedCornerShape(13.dp))
                        .background(
                            if (effectiveLocked) {
                                Brush.verticalGradient(listOf(Color(0xFF64748B), Color(0xFF94A3B8)))
                            } else {
                                Brush.verticalGradient(listOf(Color(0xFF071D3C), Color(0xFF103261)))
                            }
                        ),
                    contentAlignment = Alignment.Center
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            text = "MODULE",
                            color = Color(0xFFE2E8F0),
                            fontWeight = FontWeight.Bold,
                            fontSize = 9.sp,
                            letterSpacing = 0.5.sp
                        )
                        Text(
                            text = String.format("%02d", module.number),
                            color = if (effectiveLocked) Color.White else Color(0xFFF2CB5D),
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 20.sp,
                            lineHeight = 22.sp
                        )
                    }
                }

                Column(modifier = Modifier.weight(1f)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(Color(0xFFF4F8FD))
                                .padding(horizontal = 8.dp, vertical = 2.dp)
                        ) {
                            Text(
                                text = module.category.uppercase(),
                                style = MaterialTheme.typography.labelSmall.copy(
                                    color = Color(0xFF0E3160),
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 9.sp
                                ),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                imageVector = Icons.Default.Schedule,
                                contentDescription = null,
                                tint = Color(0xFF64748B),
                                modifier = Modifier.size(12.dp)
                            )
                            Spacer(modifier = Modifier.width(3.dp))
                            Text(
                                text = "${module.estimatedHours}h",
                                style = MaterialTheme.typography.labelSmall.copy(
                                    color = Color(0xFF64748B),
                                    fontSize = 11.sp
                                )
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(4.dp))

                    Text(
                        text = module.title,
                        style = MaterialTheme.typography.titleMedium.copy(
                            fontWeight = FontWeight.ExtraBold,
                            color = Color(0xFF0B2545),
                            fontSize = 14.5.sp,
                            lineHeight = 19.sp
                        ),
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )

                    val lectureRange = getModuleLectureRange(module.number)
                    if (lectureRange.isNotEmpty()) {
                        Text(
                            text = lectureRange,
                            style = MaterialTheme.typography.labelSmall.copy(
                                color = GoldDark,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 10.5.sp
                            )
                        )
                    }
                }

                if (isAdmin) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        IconButton(
                            onClick = onEditClick,
                            modifier = Modifier.testTag("btn_edit_module_${module.id}")
                        ) {
                            Icon(
                                imageVector = Icons.Default.Edit,
                                contentDescription = "Edit Module",
                                tint = NavyPrimary,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                        IconButton(
                            onClick = onDeleteClick,
                            modifier = Modifier.testTag("btn_delete_module_${module.id}")
                        ) {
                            Icon(
                                imageVector = Icons.Default.Delete,
                                contentDescription = "Delete Module",
                                tint = DangerRed,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                } else {
                    ThinChevronRightCircle()
                }
            }

            if (module.description.isNotBlank()) {
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    text = module.description,
                    style = MaterialTheme.typography.bodySmall.copy(
                        color = Color(0xFF526780),
                        lineHeight = 16.sp
                    ),
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }

            Spacer(modifier = Modifier.height(10.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                when {
                    effectiveLocked -> {
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(Color(0xFFE2E8F0))
                                .padding(horizontal = 9.dp, vertical = 4.dp)
                                .testTag("badge_module_guest_locked_${module.id}"),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Default.Lock,
                                contentDescription = "Locked for Guest",
                                tint = Color(0xFF475569),
                                modifier = Modifier.size(12.dp)
                            )
                            Spacer(modifier = Modifier.width(4.dp))
                            Text(
                                text = "LOCKED • Sign in to unlock all $totalClasses classes",
                                color = Color(0xFF475569),
                                fontWeight = FontWeight.Bold,
                                fontSize = 10.5.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                    guestDemoCount > 0 && !isAdmin -> {
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(Color(0xFFFEF3C7))
                                .padding(horizontal = 9.dp, vertical = 4.dp)
                                .testTag("badge_module_guest_demo_${module.id}"),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "$guestDemoCount FREE DEMO • ${totalClasses - guestDemoCount} Locked",
                                color = GoldDark,
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 10.5.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                    else -> {
                        Text(
                            text = "$completedClasses / $totalClasses Done",
                            style = MaterialTheme.typography.labelSmall.copy(
                                color = if (isAllCompleted) completedTeal else Color(0xFF526780),
                                fontWeight = if (isAllCompleted) FontWeight.Bold else FontWeight.SemiBold,
                                fontSize = 11.sp
                            )
                        )

                        LinearProgressIndicator(
                            progress = { progressRatio },
                            modifier = Modifier
                                .weight(1f)
                                .height(6.dp)
                                .clip(RoundedCornerShape(999.dp)),
                            color = if (isAllCompleted) completedTeal else GoldMetallic,
                            trackColor = Color(0xFFE2EAF4)
                        )

                        Text(
                            text = "${(progressRatio * 100).toInt()}%",
                            style = MaterialTheme.typography.labelSmall.copy(
                                color = Color(0xFF0B2545),
                                fontWeight = FontWeight.Bold,
                                fontSize = 11.sp
                            )
                        )
                    }
                }
            }
        }
    }
}

fun getModuleLectureRange(moduleNumber: Int): String = when (moduleNumber) {
    1 -> "Classes 01–05"
    2 -> "Classes 06–10"
    3 -> "Classes 11–19"
    4 -> "Classes 20–24"
    5 -> "Classes 25–26"
    6 -> "Classes 27–28"
    7 -> "Classes 29–31"
    8 -> "Classes 32–34"
    9 -> "Classes 35–37"
    10 -> "Classes 38–43"
    11 -> "Classes 44–45"
    12 -> "Classes 46–48"
    else -> ""
}
