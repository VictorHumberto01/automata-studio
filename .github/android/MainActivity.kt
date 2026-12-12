// Replaces the MainActivity that `tauri android init` generates (see android.yml).
// Android draws apps under its status and navigation bars ("edge to edge"); this keeps the page clear of them.
package com.automatastudio.app

import android.os.Bundle
import android.system.Os
import android.view.View
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Tests opened by adb ("am start --es test input") tell the app through its environment
    intent?.getStringExtra("test")?.let { Os.setenv("AUTOMATA_TEST", it, true) }
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    val root = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }
}
