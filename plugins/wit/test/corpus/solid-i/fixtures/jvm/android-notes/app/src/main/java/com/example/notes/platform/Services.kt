package com.example.notes.platform

import android.content.SharedPreferences
import android.util.Log
import com.example.notes.data.Analytics
import com.example.notes.data.Exporter
import com.example.notes.data.Note
import com.example.notes.data.Preferences
import com.google.firebase.analytics.FirebaseAnalytics
import androidx.core.os.bundleOf

class FirebaseAnalyticsTracker(private val fa: FirebaseAnalytics) : Analytics {
    override fun screen(name: String) {
        fa.logEvent(FirebaseAnalytics.Event.SCREEN_VIEW, bundleOf(FirebaseAnalytics.Param.SCREEN_NAME to name))
    }

    override fun event(name: String, props: Map<String, Any>) {
        fa.logEvent(name, bundleOf(*props.map { it.key to it.value }.toTypedArray()))
    }

    override fun identify(userId: String) {
        fa.setUserId(userId)
    }

    override fun flush() {
    }
}

class LogcatAnalytics : Analytics {
    override fun screen(name: String) {
        Log.d("analytics", "screen $name")
    }

    override fun event(name: String, props: Map<String, Any>) {
        Log.d("analytics", "event $name $props")
    }

    override fun identify(userId: String) {
        Log.d("analytics", "identify $userId")
    }

    override fun flush() {
        Log.d("analytics", "flush")
    }
}

object NoAnalytics : Analytics {
    override fun screen(name: String) {}
    override fun event(name: String, props: Map<String, Any>) {}
    override fun identify(userId: String) {}
    override fun flush() {}
}

class SharedPrefsPreferences(private val prefs: SharedPreferences) : Preferences {
    override var darkMode: Boolean
        get() = prefs.getBoolean("dark", false)
        set(value) = prefs.edit().putBoolean("dark", value).apply()

    override fun getString(key: String): String? = prefs.getString(key, null)

    override fun putString(key: String, value: String) {
        prefs.edit().putString(key, value).apply()
    }

    override fun clear() = TODO("Not yet implemented")
}

class MarkdownExporter : Exporter {
    override fun exportMarkdown(note: Note): String = "# ${note.title}\n\n${note.body}\n"

    override fun exportPdf(note: Note): ByteArray {
        TODO("Not yet implemented")
    }
}

class PlainExporter : Exporter {
    override fun exportMarkdown(note: Note): String = note.body

    override fun exportPdf(note: Note): ByteArray = note.body.toByteArray()

    override fun exportHtml(note: Note): String = "<p>${note.body}</p>"
}
