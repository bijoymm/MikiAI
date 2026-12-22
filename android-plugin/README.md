# MIKI AI — Android Native Updater Plugin Setup (Capacitor 8)

Run these steps once on your development PC (requires **Node 22+**, **JDK 21 / 17** per Android Studio Gradle plugin, and **Android SDK**) after installing dependencies:

1. Generate the Android project:
   ```bash
   npx cap add android
   ```
2. Copy `MikiUpdaterPlugin.java` into:
   `android/app/src/main/java/com/mavxon/miki/updater/MikiUpdaterPlugin.java`
3. Copy `file_paths.xml` into:
   `android/app/src/main/res/xml/file_paths.xml`
4. In `android/app/src/main/AndroidManifest.xml`, add:
   - Permissions:
     ```xml
     <uses-permission android:name="android.permission.INTERNET" />
     <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
     ```
   - Inside `<application>`:
     ```xml
     <provider
       android:name="androidx.core.content.FileProvider"
       android:authorities="${applicationId}.fileprovider"
       android:exported="false"
       android:grantUriPermissions="true">
       <meta-data
         android:name="android.support.FILE_PROVIDER_PATHS"
         android:resource="@xml/file_paths" />
     </provider>
     ```
5. Register `MikiUpdaterPlugin.class` in `MainActivity.java` before `super.onCreate(savedInstanceState)`:
   ```java
   import com.mavxon.miki.updater.MikiUpdaterPlugin;

   @Override
   public void onCreate(Bundle savedInstanceState) {
     registerPlugin(MikiUpdaterPlugin.class);
     super.onCreate(savedInstanceState);
   }
   ```
6. Configure release signing in `android/app/build.gradle` reading from environment variables (never commit keystore files or passwords):
   ```gradle
   signingConfigs {
     release {
       storeFile file("miki-release.keystore")
       storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
       keyAlias System.getenv("ANDROID_KEY_ALIAS")
       keyPassword System.getenv("ANDROID_KEY_PASSWORD")
     }
   }
   ```
7. Always increment `versionCode` for every release (including rollbacks — publish an older version with a higher `versionCode`), compute SHA-256 + signing cert SHA-256, and publish via the Admin Control tab or GitHub Releases.

