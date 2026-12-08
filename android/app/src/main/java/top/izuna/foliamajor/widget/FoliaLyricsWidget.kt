package top.izuna.foliamajor.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import top.izuna.foliamajor.R
import top.izuna.foliamajor.wallpaper.WallpaperLyricsState

// src/components/modal/settings/pages/integration 里说的「桌面小组件」。
//
// 只读 WallpaperLyricsState 那一份内存快照：歌词时间轴本来就是前台服务往那里推的，
// 不另开网络请求、不依赖 WebView。进程被回收后快照由 restore() 从盘上读回来，
// 所以小组件不会在重启后变成一片空白。
class FoliaLyricsWidget : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
    ) {
        for (id in appWidgetIds) {
            updateOne(context, appWidgetManager, id)
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == ACTION_REFRESH) {
            refresh(context)
        }
    }

    companion object {
        const val ACTION_REFRESH = "top.izuna.foliamajor.widget.REFRESH"

        /** 由前台服务的心跳调用：所有已添加的小组件一起刷新。 */
        @JvmStatic
        fun refresh(context: Context) {
            try {
                val manager = AppWidgetManager.getInstance(context)
                val ids = manager.getAppWidgetIds(
                    ComponentName(context, FoliaLyricsWidget::class.java)
                )
                for (id in ids) {
                    updateOne(context, manager, id)
                }
            } catch (error: Throwable) {
                // 桌面不支持小组件时直接忽略，别把心跳打断。
            }
        }

        private fun updateOne(context: Context, manager: AppWidgetManager, id: Int) {
            val views = RemoteViews(context.packageName, R.layout.folia_lyrics_widget)
            val snapshot = try {
                WallpaperLyricsState.get()
            } catch (error: Throwable) {
                null
            }
            val title = snapshot?.title ?: ""
            val artist = snapshot?.artist ?: ""
            var lyric = ""
            if (snapshot != null && !snapshot.placeholderOnly && snapshot.lines.isNotEmpty()) {
                val index = snapshot.indexAt(snapshot.positionMs())
                if (index in snapshot.lines.indices) {
                    lyric = snapshot.lines[index].text
                }
            }
            views.setTextViewText(R.id.widget_title, if (title.isEmpty()) "Folia" else title)
            views.setTextViewText(R.id.widget_artist, artist)
            views.setTextViewText(
                R.id.widget_lyric,
                if (lyric.isEmpty()) context.getString(R.string.widget_no_lyrics) else lyric
            )
            // 点小组件回到应用。
            val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
            if (launch != null) {
                val pending = PendingIntent.getActivity(
                    context, 0, launch,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                views.setOnClickPendingIntent(R.id.widget_root, pending)
            }
            manager.updateAppWidget(id, views)
        }
    }
}
