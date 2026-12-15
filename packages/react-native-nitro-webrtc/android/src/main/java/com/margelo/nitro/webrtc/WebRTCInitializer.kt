package com.margelo.nitro.webrtc

import android.app.Activity
import android.app.Application
import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.startup.AppInitializer
import androidx.startup.Initializer
import java.lang.ref.WeakReference
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Starts the WebRTC engine when the app process starts and tracks the foreground `Activity`.
 *
 * `androidx.startup`'s `InitializationProvider` runs this before `Application.onCreate()` finishes
 * (see the `<meta-data>` entry in this library's `AndroidManifest.xml`), so no host code is needed in a
 * React Native app (`ReactActivity`) or any other `ComponentActivity` host.
 *
 * Apps that disable `androidx.startup` auto-initialization can call [ensureInitialized] from
 * `Application.onCreate()`. It is idempotent and does the same work.
 */
class WebRTCInitializer : Initializer<Unit> {
  override fun create(context: Context) {
    ensureInitialized(context)
  }

  override fun dependencies(): List<Class<out Initializer<*>>> = emptyList()

  companion object {
    private val didInitialize = AtomicBoolean(false)

    @Volatile
    private var activityRef: WeakReference<Activity>? = null

    /**
     * The most recently created or resumed `Activity` that has not been destroyed yet, held weakly.
     * Exposed to plugins as `NitroWebRTCSPI.currentActivity`.
     */
    @JvmStatic
    val currentActivity: WeakReference<Activity>?
      get() = activityRef

    /** [currentActivity] when it is a `ComponentActivity` (`ReactActivity` is one), else `null`. */
    @JvmStatic
    val currentComponentActivity: ComponentActivity?
      get() = activityRef?.get() as? ComponentActivity

    /**
     * Initializes the engine once per process and registers the activity tracker.
     * Safe to call from any thread and more than once.
     */
    @JvmStatic
    fun ensureInitialized(context: Context) {
      if (!didInitialize.compareAndSet(false, true)) return
      val appContext = context.applicationContext ?: context
      WebRTCEngine.initialize(appContext)
      (appContext as? Application)?.registerActivityLifecycleCallbacks(ActivityTracker)
      WebRTCEngine.warmUpAsync()
    }

    /** Runs this initializer through `androidx.startup`, for apps that removed it from the manifest merge. */
    @JvmStatic
    fun initializeLazily(context: Context) {
      AppInitializer.getInstance(context).initializeComponent(WebRTCInitializer::class.java)
    }

    /**
     * Lets a host that only learns about its activity late (for example a brownfield app that
     * started this library after the activity was created) report it explicitly.
     */
    @JvmStatic
    fun reportActivity(activity: Activity?) {
      activityRef = activity?.let { WeakReference(it) }
    }
  }

  private object ActivityTracker : Application.ActivityLifecycleCallbacks {
    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {
      activityRef = WeakReference(activity)
    }

    override fun onActivityStarted(activity: Activity) = Unit

    override fun onActivityResumed(activity: Activity) {
      if (activityRef?.get() !== activity) {
        activityRef = WeakReference(activity)
      }
    }

    override fun onActivityPaused(activity: Activity) = Unit

    override fun onActivityStopped(activity: Activity) = Unit

    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit

    override fun onActivityDestroyed(activity: Activity) {
      if (activityRef?.get() === activity) {
        activityRef = null
      }
    }
  }
}
