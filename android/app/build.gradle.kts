// Release signing and versioning come from the environment, so CI can sign with the real key
// without it ever entering the repo. With no key configured, release builds use the debug key.
val releaseStoreFile: String? = System.getenv("DAYBOOK_KEYSTORE_FILE")?.takeIf { it.isNotBlank() }
val appVersionCode = System.getenv("DAYBOOK_VERSION_CODE")?.toIntOrNull() ?: 1
val appVersionName = System.getenv("DAYBOOK_VERSION_NAME")?.takeIf { it.isNotBlank() } ?: "1.0"

plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
  id("com.margelo.nitroui")
}

android {
  namespace = "com.ajaymaurya.daybook"
  compileSdk = 36
  ndkVersion = "29.0.14206865"
  defaultConfig {
    applicationId = "com.ajaymaurya.daybook"
    minSdk = 26
    targetSdk = 36
    versionCode = appVersionCode
    versionName = appVersionName
  }
  signingConfigs {
    getByName("debug") {
      storeFile = file("debug.keystore")
      storePassword = "android"
      keyAlias = "androiddebugkey"
      keyPassword = "android"
    }
    if (releaseStoreFile != null) {
      create("release") {
        storeFile = file(releaseStoreFile)
        storePassword = System.getenv("DAYBOOK_KEYSTORE_PASSWORD")
        keyAlias = System.getenv("DAYBOOK_KEY_ALIAS")
        keyPassword = System.getenv("DAYBOOK_KEY_PASSWORD")
      }
    }
  }
  buildTypes {
    getByName("debug") {
      signingConfig = signingConfigs.getByName("debug")
    }
    getByName("release") {
      isMinifyEnabled = true
      isShrinkResources = true
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
      signingConfig = signingConfigs.getByName(if (releaseStoreFile != null) "release" else "debug")
    }
  }
}

dependencies {
  val runtime = project(":runtime")
  implementation(runtime)
}
