package com.example.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.ui.theme.GoldMetallic
import com.example.ui.theme.GoldSoft

enum class PageHeroIconType {
    BOOK,
    CLIPBOARD,
    MEGAPHONE,
    CHAT
}

/**
 * Unified deep-navy hero banner with sweeping gold & ice-blue ribbon curves
 * and ultra-thin stroke outline icons for Courses, Exams, Notice Board, and Q&A.
 */
@Composable
fun IscebPageHeroBanner(
    title: String,
    subtitle: String,
    iconType: PageHeroIconType,
    modifier: Modifier = Modifier,
    trailingContent: (@Composable () -> Unit)? = null
) {
    val bannerShape = RoundedCornerShape(18.dp)
    Box(
        modifier = modifier
            .fillMaxWidth()
            .clip(bannerShape)
            .background(
                Brush.linearGradient(
                    colors = listOf(
                        Color(0xFF061A36),
                        Color(0xFF0E3160),
                        Color(0xFF16447D)
                    )
                )
            )
    ) {
        // Subtle sweeping gold & translucent royal-blue ribbon curve on the right
        Canvas(modifier = Modifier.matchParentSize()) {
            val w = size.width
            val h = size.height

            val blueRibbon = Path().apply {
                moveTo(w * 0.42f, h)
                cubicTo(w * 0.62f, h * 0.88f, w * 0.80f, h * 0.46f, w, h * 0.14f)
                lineTo(w, h * 0.48f)
                cubicTo(w * 0.82f, h * 0.72f, w * 0.66f, h * 0.96f, w * 0.50f, h)
                close()
            }
            drawPath(
                path = blueRibbon,
                color = Color(0xFF3E84DB).copy(alpha = 0.24f)
            )

            val goldRibbon = Path().apply {
                moveTo(w * 0.58f, h)
                cubicTo(w * 0.76f, h * 0.90f, w * 0.88f, h * 0.62f, w, h * 0.34f)
                lineTo(w, h * 0.54f)
                cubicTo(w * 0.90f, h * 0.74f, w * 0.80f, h * 0.94f, w * 0.66f, h)
                close()
            }
            drawPath(
                path = goldRibbon,
                brush = Brush.linearGradient(
                    colors = listOf(
                        GoldMetallic.copy(alpha = 0.25f),
                        Color(0xFFF3CF65).copy(alpha = 0.88f)
                    ),
                    start = Offset(w * 0.58f, h),
                    end = Offset(w, h * 0.34f)
                )
            )
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(46.dp)
                    .clip(RoundedCornerShape(13.dp))
                    .background(Color.White.copy(alpha = 0.08f))
                    .border(1.dp, GoldSoft.copy(alpha = 0.38f), RoundedCornerShape(13.dp)),
                contentAlignment = Alignment.Center
            ) {
                when (iconType) {
                    PageHeroIconType.BOOK -> ThinBookIcon(tint = Color(0xFFF3CF65), size = 24.dp)
                    PageHeroIconType.CLIPBOARD -> ThinClipboardIcon(tint = Color(0xFFF3CF65), size = 24.dp)
                    PageHeroIconType.MEGAPHONE -> ThinMegaphoneIcon(tint = Color(0xFFF3CF65), size = 24.dp)
                    PageHeroIconType.CHAT -> ThinChatIcon(tint = Color(0xFFF3CF65), size = 24.dp)
                }
            }

            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = title,
                    color = Color.White,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 18.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = subtitle,
                    color = Color(0xFFDCE8F8),
                    fontSize = 11.5.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }

            if (trailingContent != null) {
                trailingContent()
            }
        }
    }
}

@Composable
fun ThinBookIcon(tint: Color, size: Dp = 24.dp, strokeWidthDp: Dp = 1.6.dp) {
    Canvas(modifier = Modifier.size(size)) {
        val sw = strokeWidthDp.toPx()
        val stroke = Stroke(width = sw, cap = StrokeCap.Round, join = StrokeJoin.Round)
        val w = this.size.width
        val h = this.size.height

        val leftPage = Path().apply {
            moveTo(w * 0.50f, h * 0.25f)
            quadraticTo(w * 0.30f, h * 0.14f, w * 0.12f, h * 0.23f)
            lineTo(w * 0.12f, h * 0.78f)
            quadraticTo(w * 0.30f, h * 0.69f, w * 0.50f, h * 0.80f)
            close()
        }
        val rightPage = Path().apply {
            moveTo(w * 0.50f, h * 0.25f)
            quadraticTo(w * 0.70f, h * 0.14f, w * 0.88f, h * 0.23f)
            lineTo(w * 0.88f, h * 0.78f)
            quadraticTo(w * 0.70f, h * 0.69f, w * 0.50f, h * 0.80f)
            close()
        }
        drawPath(leftPage, color = tint, style = stroke)
        drawPath(rightPage, color = tint, style = stroke)
        drawLine(tint, Offset(w * 0.50f, h * 0.25f), Offset(w * 0.50f, h * 0.80f), sw, StrokeCap.Round)
    }
}

@Composable
fun ThinClipboardIcon(tint: Color, size: Dp = 24.dp, strokeWidthDp: Dp = 1.6.dp) {
    Canvas(modifier = Modifier.size(size)) {
        val sw = strokeWidthDp.toPx()
        val stroke = Stroke(width = sw, cap = StrokeCap.Round, join = StrokeJoin.Round)
        val w = this.size.width
        val h = this.size.height

        drawRoundRect(
            color = tint,
            topLeft = Offset(w * 0.20f, h * 0.20f),
            size = Size(w * 0.60f, h * 0.68f),
            cornerRadius = CornerRadius(w * 0.10f, w * 0.10f),
            style = stroke
        )
        drawRoundRect(
            color = tint,
            topLeft = Offset(w * 0.36f, h * 0.10f),
            size = Size(w * 0.28f, h * 0.14f),
            cornerRadius = CornerRadius(w * 0.06f, w * 0.06f),
            style = stroke
        )
        val check = Path().apply {
            moveTo(w * 0.36f, h * 0.54f)
            lineTo(w * 0.46f, h * 0.64f)
            lineTo(w * 0.66f, h * 0.43f)
        }
        drawPath(check, color = tint, style = stroke)
    }
}

@Composable
fun ThinMegaphoneIcon(tint: Color, size: Dp = 24.dp, strokeWidthDp: Dp = 1.6.dp) {
    Canvas(modifier = Modifier.size(size)) {
        val sw = strokeWidthDp.toPx()
        val stroke = Stroke(width = sw, cap = StrokeCap.Round, join = StrokeJoin.Round)
        val w = this.size.width
        val h = this.size.height

        val body = Path().apply {
            moveTo(w * 0.16f, h * 0.42f)
            lineTo(w * 0.36f, h * 0.42f)
            lineTo(w * 0.78f, h * 0.20f)
            lineTo(w * 0.78f, h * 0.74f)
            lineTo(w * 0.36f, h * 0.56f)
            lineTo(w * 0.16f, h * 0.56f)
            close()
        }
        drawPath(body, color = tint, style = stroke)
        drawLine(tint, Offset(w * 0.28f, h * 0.56f), Offset(w * 0.33f, h * 0.80f), sw, StrokeCap.Round)
        drawLine(tint, Offset(w * 0.88f, h * 0.36f), Offset(w * 0.94f, h * 0.32f), sw, StrokeCap.Round)
        drawLine(tint, Offset(w * 0.88f, h * 0.52f), Offset(w * 0.94f, h * 0.56f), sw, StrokeCap.Round)
    }
}

@Composable
fun ThinChatIcon(tint: Color, size: Dp = 24.dp, strokeWidthDp: Dp = 1.6.dp) {
    Canvas(modifier = Modifier.size(size)) {
        val sw = strokeWidthDp.toPx()
        val stroke = Stroke(width = sw, cap = StrokeCap.Round, join = StrokeJoin.Round)
        val w = this.size.width
        val h = this.size.height

        val bubble = Path().apply {
            moveTo(w * 0.16f, h * 0.22f)
            lineTo(w * 0.84f, h * 0.22f)
            lineTo(w * 0.84f, h * 0.64f)
            lineTo(w * 0.46f, h * 0.64f)
            lineTo(w * 0.26f, h * 0.82f)
            lineTo(w * 0.26f, h * 0.64f)
            lineTo(w * 0.16f, h * 0.64f)
            close()
        }
        drawPath(bubble, color = tint, style = stroke)
        drawLine(tint, Offset(w * 0.30f, h * 0.38f), Offset(w * 0.70f, h * 0.38f), sw, StrokeCap.Round)
        drawLine(tint, Offset(w * 0.30f, h * 0.50f), Offset(w * 0.56f, h * 0.50f), sw, StrokeCap.Round)
    }
}

@Composable
fun ThinChevronRightCircle(
    tint: Color = Color(0xFF0E3160),
    containerColor: Color = Color(0xFFF1F6FC),
    borderColor: Color = Color(0xFFD5E2F2),
    size: Dp = 32.dp
) {
    Box(
        modifier = Modifier
            .size(size)
            .clip(CircleShape)
            .background(containerColor)
            .border(1.dp, borderColor, CircleShape),
        contentAlignment = Alignment.Center
    ) {
        Canvas(modifier = Modifier.size(14.dp)) {
            val sw = 1.6.dp.toPx()
            val path = Path().apply {
                moveTo(this@Canvas.size.width * 0.36f, this@Canvas.size.height * 0.20f)
                lineTo(this@Canvas.size.width * 0.68f, this@Canvas.size.height * 0.50f)
                lineTo(this@Canvas.size.width * 0.36f, this@Canvas.size.height * 0.80f)
            }
            drawPath(path, color = tint, style = Stroke(width = sw, cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
    }
}

@Composable
fun ThinChecklistIcon(tint: Color, size: Dp = 22.dp, strokeWidthDp: Dp = 1.5.dp) {
    Canvas(modifier = Modifier.size(size)) {
        val sw = strokeWidthDp.toPx()
        val stroke = Stroke(width = sw, cap = StrokeCap.Round, join = StrokeJoin.Round)
        val w = this.size.width
        val h = this.size.height
        drawRoundRect(
            color = tint,
            topLeft = Offset(w * 0.18f, h * 0.14f),
            size = Size(w * 0.64f, h * 0.72f),
            cornerRadius = CornerRadius(w * 0.10f, w * 0.10f),
            style = stroke
        )
        drawLine(tint, Offset(w * 0.32f, h * 0.36f), Offset(w * 0.68f, h * 0.36f), sw, StrokeCap.Round)
        drawLine(tint, Offset(w * 0.32f, h * 0.52f), Offset(w * 0.68f, h * 0.52f), sw, StrokeCap.Round)
        drawLine(tint, Offset(w * 0.32f, h * 0.68f), Offset(w * 0.54f, h * 0.68f), sw, StrokeCap.Round)
    }
}

@Composable
fun ThinTrophyIcon(tint: Color, size: Dp = 22.dp, strokeWidthDp: Dp = 1.5.dp) {
    Canvas(modifier = Modifier.size(size)) {
        val sw = strokeWidthDp.toPx()
        val stroke = Stroke(width = sw, cap = StrokeCap.Round, join = StrokeJoin.Round)
        val w = this.size.width
        val h = this.size.height
        val cup = Path().apply {
            moveTo(w * 0.28f, h * 0.18f)
            lineTo(w * 0.72f, h * 0.18f)
            lineTo(w * 0.66f, h * 0.48f)
            quadraticTo(w * 0.50f, h * 0.66f, w * 0.34f, h * 0.48f)
            close()
        }
        drawPath(cup, tint, style = stroke)
        drawLine(tint, Offset(w * 0.50f, h * 0.58f), Offset(w * 0.50f, h * 0.78f), sw, StrokeCap.Round)
        drawLine(tint, Offset(w * 0.34f, h * 0.78f), Offset(w * 0.66f, h * 0.78f), sw, StrokeCap.Round)
        drawArc(tint, 90f, 180f, false, Offset(w * 0.14f, h * 0.22f), Size(w * 0.18f, h * 0.22f), style = stroke)
        drawArc(tint, -90f, 180f, false, Offset(w * 0.68f, h * 0.22f), Size(w * 0.18f, h * 0.22f), style = stroke)
    }
}

@Composable
fun ThinDocEditIcon(tint: Color, size: Dp = 22.dp, strokeWidthDp: Dp = 1.5.dp) {
    Canvas(modifier = Modifier.size(size)) {
        val sw = strokeWidthDp.toPx()
        val stroke = Stroke(width = sw, cap = StrokeCap.Round, join = StrokeJoin.Round)
        val w = this.size.width
        val h = this.size.height
        drawRoundRect(
            color = tint,
            topLeft = Offset(w * 0.18f, h * 0.14f),
            size = Size(w * 0.52f, h * 0.72f),
            cornerRadius = CornerRadius(w * 0.08f, w * 0.08f),
            style = stroke
        )
        drawLine(tint, Offset(w * 0.30f, h * 0.36f), Offset(w * 0.58f, h * 0.36f), sw, StrokeCap.Round)
        drawLine(tint, Offset(w * 0.30f, h * 0.52f), Offset(w * 0.52f, h * 0.52f), sw, StrokeCap.Round)
        drawLine(tint, Offset(w * 0.58f, h * 0.76f), Offset(w * 0.84f, h * 0.48f), sw * 1.15f, StrokeCap.Round)
    }
}

@Composable
fun IscebDateBadge(monthShort: String, dayNumber: String, modifier: Modifier = Modifier) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = Color(0xFF082040),
        modifier = modifier.size(width = 56.dp, height = 56.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        listOf(Color(0xFF071D3C), Color(0xFF103261))
                    )
                ),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Text(
                text = monthShort.uppercase(),
                color = Color(0xFFDCE8F8),
                fontWeight = FontWeight.Bold,
                fontSize = 9.5.sp,
                letterSpacing = 0.6.sp
            )
            Text(
                text = dayNumber,
                color = Color(0xFFF3CF65),
                fontWeight = FontWeight.ExtraBold,
                fontSize = 20.sp,
                lineHeight = 22.sp
            )
        }
    }
}
