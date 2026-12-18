plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "pl.kamil787.domek"
    compileSdk = 35
    defaultConfig {
        applicationId = "pl.kamil787.domek"
        minSdk = 26
        targetSdk = 34
        // each CI build must have a higher code, or Android refuses to install it over the old one
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1.$versionCode"
    }
    signingConfigs {
        // shortcut: the key is in the public repo (no way to set Actions secrets from here); it only keeps updates installable over each other. Move it to a repo secret if the app is ever shared beyond the family.
        create("domek") {
            storeFile = file("domek.jks")
            storePassword = "domek-widget"
            keyAlias = "domek"
            keyPassword = "domek-widget"
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("domek")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.5.0")
    testImplementation("junit:junit:4.13.2")
}
