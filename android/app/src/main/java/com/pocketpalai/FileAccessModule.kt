package com.pocketpal

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class FileAccessModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "FileAccess"

  @ReactMethod
  fun isExternalStorageManager(promise: Promise) {
    try {
      val granted =
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Environment.isExternalStorageManager()
          } else {
            true
          }
      promise.resolve(granted)
    } catch (e: Exception) {
      promise.reject("ERR_FILE_ACCESS_CHECK", e)
    }
  }

  @ReactMethod
  fun openAllFilesAccessSettings(promise: Promise) {
    try {
      val packageUri = Uri.parse("package:${reactApplicationContext.packageName}")
      val intent =
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, packageUri)
          } else {
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri)
          }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      reactApplicationContext.startActivity(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("ERR_FILE_ACCESS_SETTINGS", e)
    }
  }
}
