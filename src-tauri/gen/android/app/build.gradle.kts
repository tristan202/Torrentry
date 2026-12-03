import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

android {
    compileSdk = 37
    namespace = "dk.torrentry.remote"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "dk.torrentry.remote"
        minSdk = 24
        targetSdk = 37
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    // Signing values come from -P properties or TORRENTRY_* environment variables (scripts/build-android.ps1); never stored here.
    fun sign(prop: String, env: String): String? = (findProperty(prop) as String?) ?: System.getenv(env)
    val ksPath = sign("torrentryKeystore", "TORRENTRY_KEYSTORE")
    if (ksPath != null) {
        signingConfigs.create("release") {
            storeFile = file(ksPath)
            storePassword = sign("torrentryStorePassword", "TORRENTRY_STORE_PASSWORD")
            keyAlias = sign("torrentryKeyAlias", "TORRENTRY_KEY_ALIAS")
            keyPassword = sign("torrentryKeyPassword", "TORRENTRY_KEY_PASSWORD")
        }
    }
    // No unsigned releases: a release build without a keystore fails (debug builds need no signing values).
    gradle.taskGraph.whenReady {
        if (ksPath == null && allTasks.any { Regex("^(assemble|bundle|package).*Release$").matches(it.name) }) {
            throw GradleException("Release build needs signing values: set TORRENTRY_KEYSTORE, TORRENTRY_STORE_PASSWORD, TORRENTRY_KEY_ALIAS and TORRENTRY_KEY_PASSWORD (or -PtorrentryKeystore etc.); use scripts/build-android.ps1")
        }
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            if (ksPath != null) signingConfig = signingConfigs.getByName("release")
            optimization {
               enable = true
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = file("tauri.build.gradle.kts"))
