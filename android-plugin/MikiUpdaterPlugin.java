package com.mavxon.miki.updater;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.StatFs;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * MIKI AI — Native Capacitor Android APK Updater Plugin
 * ------------------------------------------------------
 * Enforces Android security rules:
 *  - HTTPS-only downloads
 *  - SHA-256 file integrity verification
 *  - Package ID & signing certificate SHA-256 verification
 *  - Checks REQUEST_INSTALL_PACKAGES permission
 *  - Uses FileProvider + official Android package installer UI (never silent install)
 */
@CapacitorPlugin(name = "MikiAndroidUpdater")
public class MikiUpdaterPlugin extends Plugin {
    private final AtomicBoolean cancelled = new AtomicBoolean(false);
    private final AtomicBoolean inProgress = new AtomicBoolean(false);

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageManager pm = ctx.getPackageManager();
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;
            PackageInfo info = pm.getPackageInfo(ctx.getPackageName(), flags);
            long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode()
                : info.versionCode;

            JSObject res = new JSObject();
            res.put("packageId", info.packageName);
            res.put("versionName", info.versionName != null ? info.versionName : "1.0.0");
            res.put("versionCode", versionCode);
            String cert = extractSigningCertSha256(info);
            if (cert != null) res.put("signingCertSha256", cert);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Unable to read installed app info: " + e.getMessage());
        }
    }

    @PluginMethod
    public void getAvailableStorageBytes(PluginCall call) {
        try {
            File cacheDir = getContext().getCacheDir();
            StatFs stat = new StatFs(cacheDir.getAbsolutePath());
            long bytes = stat.getAvailableBytes();
            JSObject res = new JSObject();
            res.put("bytes", bytes);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Unable to inspect storage: " + e.getMessage());
        }
    }

    @PluginMethod
    public void canRequestPackageInstalls(PluginCall call) {
        JSObject res = new JSObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            res.put("allowed", getContext().getPackageManager().canRequestPackageInstalls());
        } else {
            res.put("allowed", true);
        }
        call.resolve(res);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Unable to open permission settings: " + e.getMessage());
        }
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        cancelled.set(true);
        call.resolve();
    }

    @PluginMethod
    public void downloadAndVerifyApk(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String expectedSha = call.getString("expectedSha256", "").toLowerCase();
        String expectedPkg = call.getString("expectedPackageId", getContext().getPackageName());
        String expectedCert = call.getString("expectedSigningCertSha256", "");
        String rawFileName = call.getString("fileName", "miki-update.apk");

        if (rawUrl == null || !rawUrl.startsWith("https://")) {
            call.reject("APK URL must use HTTPS.");
            return;
        }
        if (expectedSha.length() != 64) {
            call.reject("Invalid SHA-256 checksum.");
            return;
        }

        // Strict filename confinement inside cacheDir/updates/
        String safeFileName = new File(rawFileName).getName().replaceAll("[^0-9A-Za-z._-]", "");
        if (!safeFileName.endsWith(".apk")) safeFileName = "miki-update.apk";

        if (!inProgress.compareAndSet(false, true)) {
            call.reject("Another APK download is already in progress.");
            return;
        }
        cancelled.set(false);
        String finalName = safeFileName;

        new Thread(() -> {
            HttpURLConnection conn = null;
            File updatesDir = new File(getContext().getCacheDir(), "updates");
            if (!updatesDir.exists()) updatesDir.mkdirs();
            File apkFile = new File(updatesDir, finalName);

            try {
                // Manually follow up to 5 redirects and require HTTPS on every hop
                URL currentUrl = new URL(rawUrl);
                int status = 0;
                for (int hop = 0; hop < 6; hop++) {
                    if (!"https".equalsIgnoreCase(currentUrl.getProtocol())) {
                        call.reject("Redirected to non-HTTPS URL; aborted.");
                        return;
                    }
                    conn = (HttpURLConnection) currentUrl.openConnection();
                    conn.setRequestMethod("GET");
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setInstanceFollowRedirects(false);
                    status = conn.getResponseCode();
                    if (status == HttpURLConnection.HTTP_MOVED_PERM
                        || status == HttpURLConnection.HTTP_MOVED_TEMP
                        || status == HttpURLConnection.HTTP_SEE_OTHER
                        || status == 307
                        || status == 308) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (location == null || location.isEmpty()) {
                            call.reject("Download redirect missing Location header.");
                            return;
                        }
                        currentUrl = new URL(currentUrl, location);
                        continue;
                    }
                    break;
                }

                if (conn == null || status != HttpURLConnection.HTTP_OK) {
                    call.reject("Download failed with HTTP " + status);
                    return;
                }

                long total = conn.getContentLengthLong();
                long transferred = 0;
                long startedAt = System.currentTimeMillis();
                long lastEmit = 0;

                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = new FileOutputStream(apkFile)) {
                    byte[] buffer = new byte[16384];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        if (cancelled.get()) {
                            apkFile.delete();
                            JSObject cancelRes = new JSObject();
                            cancelRes.put("ok", false);
                            cancelRes.put("cancelled", true);
                            call.resolve(cancelRes);
                            return;
                        }
                        out.write(buffer, 0, read);
                        transferred += read;
                        long now = System.currentTimeMillis();
                        if (now - lastEmit >= 120 || transferred == total) {
                            lastEmit = now;
                            double elapsedSec = Math.max(0.05, (now - startedAt) / 1000.0);
                            int percent = total > 0 ? (int) Math.min(99, Math.round((transferred * 100.0) / total)) : 0;
                            JSObject prog = new JSObject();
                            prog.put("percent", percent);
                            prog.put("transferredBytes", transferred);
                            prog.put("totalBytes", Math.max(total, transferred));
                            prog.put("bytesPerSecond", Math.round(transferred / elapsedSec));
                            notifyListeners("downloadProgress", prog);
                        }
                    }
                }

                // 1. Verify SHA-256 checksum
                String actualSha = sha256File(apkFile);
                if (!MessageDigest.isEqual(actualSha.getBytes(), expectedSha.getBytes())) {
                    apkFile.delete();
                    JSObject res = new JSObject();
                    res.put("ok", false);
                    res.put("error", "SHA-256 checksum mismatch; deleted corrupted APK.");
                    call.resolve(res);
                    return;
                }

                // 2. Verify APK package ID & signing certificate
                PackageManager pm = getContext().getPackageManager();
                int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? PackageManager.GET_SIGNING_CERTIFICATES
                    : PackageManager.GET_SIGNATURES;
                PackageInfo archive = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), flags);
                if (archive == null) {
                    apkFile.delete();
                    JSObject res = new JSObject();
                    res.put("ok", false);
                    res.put("error", "Downloaded file is not a valid Android APK archive.");
                    call.resolve(res);
                    return;
                }

                if (!expectedPkg.equals(archive.packageName)) {
                    apkFile.delete();
                    JSObject res = new JSObject();
                    res.put("ok", false);
                    res.put("error", "APK package ID mismatch (" + archive.packageName + ").");
                    call.resolve(res);
                    return;
                }

                String archiveCert = extractSigningCertSha256(archive);
                if (expectedCert != null && !expectedCert.isEmpty()) {
                    byte[] aBytes = archiveCert != null ? archiveCert.toLowerCase().getBytes("UTF-8") : new byte[0];
                    byte[] eBytes = expectedCert.toLowerCase().getBytes("UTF-8");
                    if (archiveCert == null || !MessageDigest.isEqual(aBytes, eBytes)) {
                        apkFile.delete();
                        JSObject res = new JSObject();
                        res.put("ok", false);
                        res.put("error", "APK signing certificate does not match installed app.");
                        call.resolve(res);
                        return;
                    }
                }

                long archiveVersionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? archive.getLongVersionCode()
                    : archive.versionCode;

                JSObject doneProg = new JSObject();
                doneProg.put("percent", 100);
                doneProg.put("transferredBytes", transferred);
                doneProg.put("totalBytes", transferred);
                doneProg.put("bytesPerSecond", 0);
                notifyListeners("downloadProgress", doneProg);

                JSObject ok = new JSObject();
                ok.put("ok", true);
                ok.put("filePath", apkFile.getAbsolutePath());
                ok.put("sha256", actualSha);
                ok.put("packageId", archive.packageName);
                ok.put("versionCode", archiveVersionCode);
                if (archiveCert != null) ok.put("signingCertSha256", archiveCert);
                call.resolve(ok);
            } catch (Exception e) {
                if (apkFile.exists()) apkFile.delete();
                call.reject("APK download error: " + e.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
                inProgress.set(false);
            }
        }).start();
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        String filePath = call.getString("filePath", "");
        try {
            File updatesRoot = new File(getContext().getCacheDir(), "updates").getCanonicalFile();
            File apkFile = new File(filePath).getCanonicalFile();
            if (!apkFile.getPath().startsWith(updatesRoot.getPath() + File.separator) || !apkFile.exists()) {
                call.reject("Refused: APK path is outside app update cache.");
                return;
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !getContext().getPackageManager().canRequestPackageInstalls()) {
                call.reject("Install unknown apps permission is not granted.");
                return;
            }

            PackageInfo verifyInfo = getContext().getPackageManager()
                .getPackageArchiveInfo(apkFile.getAbsolutePath(), 0);
            if (verifyInfo == null || !getContext().getPackageName().equals(verifyInfo.packageName)) {
                call.reject("Refused: APK archive package identity mismatch.");
                return;
            }

            String authority = getContext().getPackageName() + ".fileprovider";
            Uri contentUri = FileProvider.getUriForFile(getContext(), authority, apkFile);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(contentUri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);

            JSObject res = new JSObject();
            res.put("ok", true);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Failed to open Android package installer: " + e.getMessage());
        }
    }

    private String sha256File(File file) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (FileInputStream fis = new FileInputStream(file)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = fis.read(buf)) != -1) {
                md.update(buf, 0, n);
            }
        }
        return toHex(md.digest());
    }

    private String extractSigningCertSha256(PackageInfo info) {
        try {
            Signature[] sigs = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && info.signingInfo != null) {
                sigs = info.signingInfo.getApkContentsSigners();
            } else {
                sigs = info.signatures;
            }
            if (sigs == null || sigs.length == 0) return null;
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return toHex(md.digest(sigs[0].toByteArray()));
        } catch (Exception e) {
            return null;
        }
    }

    private String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format("%02x", b));
        return sb.toString();
    }
}
