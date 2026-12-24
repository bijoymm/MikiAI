package com.mavxon.miki;

import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.UUID;

/** WebView blob downloads use a bounded stream. Publish only completed exports. */
@CapacitorPlugin(name="MikiVideoDownload")
public class VideoDownloadPlugin extends Plugin {
    private OutputStream stream;
    private Uri pending;
    private File legacy;
    private String name;
    private String id;
    private long size;

    private void reset(boolean discard) {
        try { if (stream != null) stream.close(); } catch (Exception ignored) {}
        if (discard) {
            try { if (pending != null) getContext().getContentResolver().delete(pending, null, null); } catch (Exception ignored) {}
            if (legacy != null) legacy.delete();
        }
        pending = null;
        stream = null;
        legacy = null;
        id = null;
        size = 0;
    }

    @PluginMethod
    public synchronized void begin(PluginCall call) {
        if (stream != null) { call.reject("Video save in progress"); return; }
        boolean mp4 = "mp4".equals(call.getString("format"));
        String title = call.getString("title","MIKI").replaceAll("[^\\p{L}\\p{M}\\p{N} _-]", "").trim();
        if (title.isEmpty()) title = "MIKI";
        id = UUID.randomUUID().toString();
        name = title.substring(0, Math.min(40, title.length())) + "-" + id.substring(0,8) + (mp4 ? ".mp4" : ".webm");
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                cv.put(MediaStore.MediaColumns.MIME_TYPE, mp4 ? "video/mp4" : "video/webm");
                cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/MIKI");
                cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
                pending = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (pending == null) throw new java.io.IOException();
                stream = getContext().getContentResolver().openOutputStream(pending);
                if (stream == null) throw new java.io.IOException();
            } else {
                File dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) throw new java.io.IOException();
                legacy = new File(dir, name);
                stream = new FileOutputStream(legacy);
            }
            JSObject result = new JSObject();
            result.put("id",id);
            call.resolve(result);
        } catch (Exception error) { reset(true); call.reject("Cannot open video destination"); }
    }

    @PluginMethod
    public synchronized void append(PluginCall call) {
        if (id == null || !id.equals(call.getString("id"))) { call.reject("Invalid export"); return; }
        try {
            String data = call.getString("data","");
            if (data.length() > 1048576) throw new java.io.IOException();
            byte[] buffer = Base64.decode(data,Base64.NO_WRAP);
            stream.write(buffer);
            size += buffer.length;
            call.resolve();
        } catch (Exception error) { reset(true); call.reject("Cannot write video chunk"); }
    }

    @PluginMethod
    public synchronized void finish(PluginCall call) {
        if (id == null || !id.equals(call.getString("id"))) { call.reject("Invalid export"); return; }
        if (!call.getBoolean("publish", false)) { reset(true); call.resolve(); return; }
        try {
            if (size == 0) throw new java.io.IOException();
            stream.close();
            if (pending != null && Build.VERSION.SDK_INT >= 29) {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.MediaColumns.IS_PENDING, 0);
                if (getContext().getContentResolver().update(pending,cv,null,null) != 1) throw new java.io.IOException();
            }
            JSObject result = new JSObject();
            result.put("path",legacy != null ? legacy.getAbsolutePath() : "Downloads/MIKI/" + name);
            reset(false);
            call.resolve(result);
        } catch (Exception error) { reset(true); call.reject("Cannot finalize video"); }
    }

    @Override protected synchronized void handleOnDestroy() { reset(true); }
}
