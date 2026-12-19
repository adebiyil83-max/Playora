package com.playora.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import org.json.JSONObject

/**
 * Reference home-screen music widget: artwork, title, artist and quick controls.
 * State arrives from the web app through updateWidget(payload).
 * Not compiled or tested in the Freebuff workspace.
 */
class PlayoraWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        for (id in ids) manager.updateAppWidget(id, buildViews(context, prefs.getString("state", null)))
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        // Forward widget button presses to the activity, which forwards them to the page.
        if (intent.action?.startsWith("com.playora.app.WIDGET_") == true) {
            val launch = Intent(context, MainActivity::class.java).apply {
                action = intent.action
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
            context.startActivity(launch)
        }
    }

    private fun buildViews(context: Context, payload: String?): RemoteViews {
        val views = RemoteViews(context.packageName, R.layout.widget_music)
        val state = try { JSONObject(payload ?: "{}") } catch (e: Exception) { JSONObject() }
        views.setTextViewText(R.id.widget_title, state.optString("title", "PLAYORA"))
        views.setTextViewText(R.id.widget_artist, state.optString("artist", "Music. Videos. Your World."))
        val playing = state.optBoolean("isPlaying", false)
        views.setImageViewResource(R.id.widget_toggle, if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play)
        views.setOnClickPendingIntent(R.id.widget_toggle, pending(context, if (playing) ACTION_PAUSE else ACTION_PLAY))
        views.setOnClickPendingIntent(R.id.widget_next, pending(context, ACTION_NEXT))
        views.setOnClickPendingIntent(R.id.widget_prev, pending(context, ACTION_PREV))
        // Artwork: decode the cover URI or data URL in an ImageView here, or use a bitmap helper.
        return views
    }

    private fun pending(context: Context, action: String): PendingIntent {
        val intent = Intent(context, PlayoraWidgetProvider::class.java).apply { this.action = action }
        return PendingIntent.getBroadcast(context, action.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    companion object {
        const val PREFS = "playora_widget"
        const val ACTION_PLAY = "com.playora.app.WIDGET_PLAY"
        const val ACTION_PAUSE = "com.playora.app.WIDGET_PAUSE"
        const val ACTION_NEXT = "com.playora.app.WIDGET_NEXT"
        const val ACTION_PREV = "com.playora.app.WIDGET_PREV"

        fun updateAll(context: Context, payload: String) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("state", payload).apply()
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, PlayoraWidgetProvider::class.java))
            if (ids.isEmpty()) return
            val provider = PlayoraWidgetProvider()
            for (id in ids) manager.updateAppWidget(id, provider.buildViews(context, payload))
        }
    }
}
